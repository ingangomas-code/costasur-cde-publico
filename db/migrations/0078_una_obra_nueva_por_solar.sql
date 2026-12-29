-- ==================================================================================
-- 0078 - Una sola obra nueva abierta por solar (pruebas manuales del 22/11/2026, sección C)
--
-- Se podían abrir varias «obra nueva» a la vez sobre el mismo solar. El Activo es la entidad
-- permanente y una obra nueva lo construye: mientras haya una abierta (no archivada), no se
-- abre otra. Remodelaciones, anexos, paneles o mantenimiento conviven como hasta ahora.
--
-- Para corregir un trámite abierto por error, el propietario (o Administración) puede DESISTIR
-- de él antes del inicio de obra: queda archivado con su motivo (nada se borra) y sus
-- documentos en revisión salen de la cola de los departamentos.
-- ==================================================================================

create function internal.projects_one_new_build()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
begin
  if new.project_type <> 'obra_nueva' then
    return new;
  end if;
  select project_code into v_code
    from public.projects
   where property_id = new.property_id and project_type = 'obra_nueva'
     and phase <> 'archivo' and id <> new.id
   limit 1;
  if v_code is not null then
    raise exception 'Ya hay una obra nueva abierta en este solar (%). Continúe ese expediente o desista de él primero.', v_code
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger projects_one_new_build before insert or update of project_type on public.projects
  for each row execute function internal.projects_one_new_build();

-- ---------------------------------------------------------------- Desistir de un trámite
create function app.withdraw_project(p_project_id uuid, p_reason text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.projects;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.projects where id = p_project_id for update;
  if v_row.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or app.is_property_owner(v_row.property_id)) then
    raise exception 'Solo el propietario (o Administración) desiste del trámite' using errcode = '42501';
  end if;
  if v_row.phase not in ('autorizacion_inicial', 'anteproyecto', 'revision_tecnica', 'directorio', 'planos_tecnicos') then
    raise exception 'Con la obra iniciada no se desiste: se pide el cierre' using errcode = 'CDE01';
  end if;
  if char_length(coalesce(v_reason, '')) < 5 then
    raise exception 'Explique por qué desiste del trámite' using errcode = 'CDE01';
  end if;

  update public.documents set cde_state = 'archive'
   where project_id = p_project_id and cde_state in ('wip', 'shared');
  update public.projects
     set phase = 'archivo', cde_status = 'archive', operational_status = 'archivada'
   where id = p_project_id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'project_withdrawn', null, 'archivada', 'project',
    p_project_id, v_reason, '{}'::jsonb, true);
  return v_row;
end;
$$;

revoke all on function app.withdraw_project(uuid, text) from public;
grant execute on function app.withdraw_project(uuid, text) to cde_app;

-- ---------------------------------------------------------------- Cola sin archivados
create or replace function internal.department_workload_all()
 RETURNS TABLE(kind text, department_slug text, department_name text, project_id uuid, project_code text, project_phase text, property_code text, sector text, title text, responsible_id uuid, responsible_name text, since timestamp with time zone, business_days integer, limit_days integer, overdue boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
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
  -- [0078] Un expediente archivado (también por desistimiento) no deja trabajo pendiente.
  where pr.phase <> 'archivo'
  order by i.late desc, internal.business_days(i.since) - i.lim desc, i.since;
end;
$function$;
