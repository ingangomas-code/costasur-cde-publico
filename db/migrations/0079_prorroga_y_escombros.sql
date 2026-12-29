-- ==================================================================================
-- 0079 - Prórroga y cierre (pruebas manuales del 22/11/2026, sección C)
--
--   1. El cronograma que acompaña una prórroga quedaba como revisión huérfana en la cola de
--      Control de Obras. Lo decide el Directorio junto con la prórroga: sale de la cola y, al
--      decidir, queda publicado (aprobada) o devuelto (rechazada) con la nota del Directorio.
--   2. La inspección de retiro de escombros solo admitía «conforme». Ahora Control registra
--      también «no conforme» con lo que falta: la inspección queda en el historial, el cierre
--      sigue pendiente y el contratista recibe aviso.
-- ==================================================================================

-- ---------------------------------------------------------------- 1. Cronograma de la prórroga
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
      -- [0079] El cronograma de una prórroga lo decide el Directorio con la prórroga, no Control.
      and not exists (select 1 from public.license_extensions le where le.schedule_document_id = d.id)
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

create function internal.license_extension_schedule_decided()
returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_version uuid;
begin
  if new.schedule_document_id is null or old.status <> 'pendiente' or new.status = 'pendiente' then
    return new;
  end if;
  select current_version_id into v_version from public.documents where id = new.schedule_document_id;
  if new.status = 'aprobada' then
    update public.document_versions
       set cde_state = 'published', reviewed_at = now(), approved_at = now()
     where id = v_version and cde_state = 'shared';
    update public.documents set cde_state = 'published'
     where id = new.schedule_document_id and cde_state = 'shared';
  else
    update public.document_versions
       set cde_state = 'wip', reviewed_at = now(), rejected_at = now(),
           rejection_reason = coalesce(new.decision_note, 'Prórroga rechazada')
     where id = v_version and cde_state = 'shared';
    update public.documents set cde_state = 'wip'
     where id = new.schedule_document_id and cde_state = 'shared';
  end if;
  return new;
end;
$$;

create trigger license_extensions_schedule_decided after update of status on public.license_extensions
  for each row execute function internal.license_extension_schedule_decided();

-- ---------------------------------------------------------------- 2. Escombros no conforme
create function app.record_debris_result(p_project_id uuid, p_on date, p_result text, p_note text)
returns public.project_closures
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_closures;
  v_inspection uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_result = 'conforme' then
    return app.record_debris_inspection(p_project_id, p_on, p_note);
  end if;
  if p_result is distinct from 'no_conforme' then
    raise exception 'Resultado inválido' using errcode = '22023';
  end if;
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'La inspección de escombros la registra Control de Obras' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'cierre' then
    raise exception 'La inspección de cierre se registra con el expediente en cierre' using errcode = 'CDE01';
  end if;
  if p_on is null or p_on > current_date then
    raise exception 'Indique la fecha de la inspección (hoy o antes)' using errcode = 'CDE01';
  end if;
  if char_length(coalesce(v_note, '')) < 5 then
    raise exception 'Indique qué falta retirar' using errcode = 'CDE01';
  end if;

  insert into public.inspections (project_id, inspection_type, inspector_id, scheduled_at, completed_at,
                                  status, findings)
  values (p_project_id, 'control_obras', app.current_user_id(), (p_on + time '09:00')::timestamptz,
          (p_on + time '10:00')::timestamptz, 'completed', 'Retiro de escombros no conforme: ' || v_note)
  returning id into v_inspection;
  insert into public.project_closures (project_id, requested_by)
  values (p_project_id, app.current_user_id())
  on conflict (project_id) do nothing;
  select * into v_row from public.project_closures where project_id = p_project_id;
  perform internal.record_event(p_project_id, 'debris_not_conforming', null, null, 'inspection', v_inspection,
    v_note, jsonb_build_object('on', p_on), true);
  perform internal.notify_project(p_project_id, array['contratista', 'propietario'], 'closure',
    'Escombros: inspección no conforme',
    format('Control de Obras encontró pendiente el retiro: %s. Retírelo y pida otra inspección.', v_note));
  return v_row;
end;
$$;

revoke all on function app.record_debris_result(uuid, date, text, text) from public;
grant execute on function app.record_debris_result(uuid, date, text, text) to cde_app;

-- ---------------------------------------------------------------- Una sola cola de trabajo
-- La supervisión de Administración usa la misma lógica que la cola de cada departamento y la
-- supervisión agregada (internal.department_workload_all): antes era una copia aparte y no
-- recibía las correcciones (archivados, cronograma de la prórroga).
create or replace function app.department_workload()
returns table (
  kind text, department_slug text, department_name text, project_id uuid, project_code text,
  project_phase text, property_code text, sector text, title text, responsible_id uuid,
  responsible_name text, since timestamptz, business_days integer, limit_days integer, overdue boolean
)
language plpgsql stable security definer set search_path = public, app, internal
as $$
begin
  if not app.is_admin() then
    raise exception 'Solo Administración General supervisa el trabajo de los departamentos'
      using errcode = '42501';
  end if;
  return query select * from internal.department_workload_all();
end;
$$;
