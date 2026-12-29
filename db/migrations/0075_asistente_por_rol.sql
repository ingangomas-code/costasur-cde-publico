-- ==================================================================================
-- 0075 - Asistente por rol (R5 ampliado; ADR 0013)
--
-- Cada persona tiene su asistente según su rol. Los perfiles externos (propietario, arquitecto,
-- contratista) solo usan herramientas externas; los internos de Costasur, además, su cola de
-- trabajo, la supervisión o la analítica según el rol. Esta migración aporta:
--   - app.my_workload(): la cola de trabajo del departamento de quien pregunta (la misma lógica
--     que supervisa Administración en app.department_workload, filtrada a su departamento).
--   - app.department_workload_summary(): cifras por departamento para Administración y Gobernanza.
--   - ai_usage: un solo tipo «asistente» con el perfil que respondió.
-- ==================================================================================

-- ---------------------------------------------------------------- Uso por perfil
alter table public.ai_usage drop constraint ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('revision_takeoff', 'asistente_propietario', 'asistente'));
alter table public.ai_usage add column profile text check (char_length(profile) <= 40);

drop function app.record_ai_usage(text, uuid, text, integer, integer, integer, integer, numeric, text);
create function app.record_ai_usage(
  p_feature text, p_project_id uuid, p_model text, p_input integer, p_output integer,
  p_cache_read integer, p_cache_write integer, p_cost numeric, p_stop_reason text, p_profile text default null
) returns void
language sql security definer set search_path = public, app
as $$
  insert into public.ai_usage (user_id, feature, project_id, model, input_tokens, output_tokens,
                               cache_read_tokens, cache_write_tokens, cost_usd, stop_reason, profile)
  select app.current_user_id(), p_feature, p_project_id, p_model, coalesce(p_input, 0), coalesce(p_output, 0),
         coalesce(p_cache_read, 0), coalesce(p_cache_write, 0), coalesce(p_cost, 0), p_stop_reason, p_profile
  where app.current_user_id() is not null
$$;
revoke all on function app.record_ai_usage(text, uuid, text, integer, integer, integer, integer, numeric, text, text) from public;
grant execute on function app.record_ai_usage(text, uuid, text, integer, integer, integer, integer, numeric, text, text) to cde_app;

-- ---------------------------------------------------------------- Cola de trabajo por departamento
create function internal.department_workload_all()
returns table (
  kind text,
  department_slug text,
  department_name text,
  project_id uuid,
  project_code text,
  project_phase text,
  property_code text,
  sector text,
  title text,
  responsible_id uuid,
  responsible_name text,
  since timestamptz,
  business_days integer,
  limit_days integer,
  overdue boolean
)
language plpgsql stable security definer set search_path = public, app, internal
as $$
begin
  return query
  with items as (
    -- Documentos sometidos esperando dictamen del departamento.
    select 'revision'::text as kind, internal.review_department(d.category) as dept,
           d.project_id, format('Revisar «%s»', d.title) as title,
           null::uuid as assignee, dv.submitted_at as since, internal.work_limit('revision_documental') as lim,
           internal.business_days(dv.submitted_at) > internal.work_limit('revision_documental') as late
    from public.documents d
    join public.document_versions dv on dv.id = d.current_version_id
    join public.projects pr on pr.id = d.project_id
    where dv.cde_state = 'shared' and pr.phase not in ('archivo', 'cierre')
      and dv.submitted_at is not null
    union all
    -- Inspecciones solicitadas o programadas sin completar.
    select 'inspeccion', internal.inspection_department(i.inspection_type), i.project_id,
           format('Inspección %s', replace(i.inspection_type, '_', ' ')),
           i.inspector_id, coalesce(i.scheduled_at, i.created_at), internal.work_limit('inspeccion'),
           -- Programada: atrasada si pasó la fecha sin hacerse. Solicitada: si pasan 10 días
           -- hábiles sin programarla (Manual 2026 §6).
           coalesce(case when i.status = 'requested' or i.scheduled_at is null
                then internal.business_days(i.created_at) > internal.work_limit('inspeccion')
                else i.scheduled_at < now() - interval '1 day' end, false)
    from public.inspections i
    where i.status in ('requested', 'scheduled', 'in_progress')
    union all
    -- Solicitudes del contratista esperando respuesta de Control de Obras.
    select 'solicitud', 'control_obras', cr.project_id,
           format('Responder solicitud de %s', replace(cr.request_type, '_', ' ')),
           null::uuid, cr.created_at, internal.work_limit('solicitud_contratista'),
           internal.business_days(cr.created_at) > internal.work_limit('solicitud_contratista')
    from public.contractor_requests cr
    where cr.status in ('submitted', 'in_review')
  )
  select i.kind, i.dept, dep.name, i.project_id, pr.project_code, pr.phase,
         prop.property_code, prop.sector, i.title,
         coalesce(i.assignee, rv.reviewer_id), p.display_name, i.since,
         internal.business_days(i.since), i.lim, i.late
  from items i
  join public.projects pr on pr.id = i.project_id
  join public.properties prop on prop.id = pr.property_id
  join public.departments dep on dep.slug = i.dept
  left join public.project_reviewers rv
    on rv.project_id = i.project_id and rv.department_id = dep.id and rv.status = 'active'
  left join public.profiles p on p.id = coalesce(i.assignee, rv.reviewer_id)
  order by i.late desc, internal.business_days(i.since) - i.lim desc, i.since;
end;
$$;

-- La cola del departamento (o departamentos) de quien pregunta. Sin departamento: vacía.
-- Solo cuentan los roles internos: los arquitectos externos también llevan el departamento
-- «arquitectura» en user_roles, y nunca deben ver el trabajo interno de Costasur.
create function app.my_workload()
returns table (
  kind text, department_slug text, department_name text, project_id uuid, project_code text,
  project_phase text, property_code text, sector text, title text, responsible_id uuid,
  responsible_name text, since timestamptz, business_days integer, limit_days integer, overdue boolean
)
language sql stable security definer set search_path = public, app, internal
as $$
  select w.* from internal.department_workload_all() w
  where w.department_slug in (
    select d.slug from public.user_roles ur join public.departments d on d.id = ur.department_id
    where ur.user_id = app.current_user_id() and ur.is_active
      and ur.role_key not in ('propietario', 'arquitecto', 'contratista'))
$$;

revoke all on function internal.department_workload_all() from public;
revoke all on function app.my_workload() from public;
grant execute on function app.my_workload() to cde_app;

-- Supervisión agregada por departamento para el asistente de Administración y de Gobernanza:
-- solo cifras (pendientes, atrasados, el más antiguo), sin expedientes ni responsables.
create function app.department_workload_summary()
returns table (department_name text, pending integer, overdue integer, oldest_days integer)
language plpgsql stable security definer set search_path = public, app, internal
as $$
begin
  if not app.can_govern() then
    raise exception 'La supervisión de departamentos es de Administración General y Gobernanza'
      using errcode = '42501';
  end if;
  return query
  select w.department_name, count(*)::int, count(*) filter (where w.overdue)::int,
         max(w.business_days)::int
    from internal.department_workload_all() w
   group by w.department_name
   order by 3 desc, 2 desc;
end;
$$;

revoke all on function app.department_workload_summary() from public;
grant execute on function app.department_workload_summary() to cde_app;
