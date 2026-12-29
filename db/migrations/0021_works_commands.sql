-- =============================================================================
-- 0021 - Comandos de obra (Agente B): bitacora, incidencias, inspecciones y licencias
--
-- Hasta ahora estas tablas solo tenian politicas RLS de escritura. Estas funciones
-- concentran las reglas de dominio (fase, transiciones de estado, resolucion
-- obligatoria, pertenencia al expediente) y devuelven errores con SQLSTATE claros
-- (42501 / CDE01 / CDE04) en lugar de violaciones de RLS genericas.
--
-- Autorizacion: replican exactamente las politicas existentes de 0001
-- (logbook_insert, incidents_insert/update, inspections_*, licenses_*); no amplian
-- quien puede escribir. Cada cambio queda en workflow_events.
-- =============================================================================

-- Contratista autorizado o Control de Obras anotan la bitacora fisica durante la obra activa.
create function app.add_logbook_entry(
  p_project_id uuid,
  p_entry_date date,
  p_progress_percent numeric,
  p_title text,
  p_description text,
  p_weather text
) returns public.logbook_entries
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_entry public.logbook_entries;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_control(p_project_id)) then
    raise exception 'Solo el contratista autorizado o Control de Obras escriben en la bitácora' using errcode = '42501';
  end if;
  if v_project.phase <> 'obra_activa' then
    raise exception 'La bitácora solo admite entradas durante la obra activa' using errcode = 'CDE01';
  end if;
  if nullif(trim(p_title), '') is null or nullif(trim(p_description), '') is null then
    raise exception 'El título y la descripción son obligatorios' using errcode = 'CDE01';
  end if;
  if p_progress_percent is not null and (p_progress_percent < 0 or p_progress_percent > 100) then
    raise exception 'El avance físico debe estar entre 0 y 100' using errcode = 'CDE01';
  end if;
  if p_entry_date is not null and p_entry_date > current_date then
    raise exception 'La fecha de la entrada no puede ser futura' using errcode = 'CDE01';
  end if;

  insert into public.logbook_entries (project_id, author_id, entry_date, progress_percent, title, description, weather)
  values (p_project_id, v_uid, coalesce(p_entry_date, current_date), p_progress_percent, trim(p_title),
          trim(p_description), nullif(trim(p_weather), ''))
  returning * into v_entry;

  perform internal.record_event(p_project_id, 'logbook_entry_added', null, null, 'logbook_entry', v_entry.id,
    v_entry.title, jsonb_build_object('progress_percent', v_entry.progress_percent, 'entry_date', v_entry.entry_date),
    false);
  return v_entry;
end;
$$;

-- Cualquier miembro interno del expediente reporta una incidencia (no el propietario).
create function app.report_incident(
  p_project_id uuid,
  p_severity text,
  p_title text,
  p_description text
) returns public.incidents
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_incident public.incidents;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.can_see_internal(p_project_id) then
    raise exception 'No puedes reportar incidencias en este expediente' using errcode = '42501';
  end if;
  if v_project.phase = 'archivo' then
    raise exception 'El expediente está archivado' using errcode = 'CDE01';
  end if;
  if coalesce(p_severity, 'medium') not in ('low', 'medium', 'high', 'critical') then
    raise exception 'Severidad inválida' using errcode = 'CDE01';
  end if;
  if nullif(trim(p_title), '') is null or nullif(trim(p_description), '') is null then
    raise exception 'El título y la descripción son obligatorios' using errcode = 'CDE01';
  end if;

  insert into public.incidents (project_id, reporter_id, severity, status, title, description)
  values (p_project_id, v_uid, coalesce(p_severity, 'medium'), 'open', trim(p_title), trim(p_description))
  returning * into v_incident;

  perform internal.record_event(p_project_id, 'incident_reported', null, 'open', 'incident', v_incident.id,
    v_incident.title, jsonb_build_object('severity', v_incident.severity), false);
  return v_incident;
end;
$$;

-- Control de Obras gestiona la incidencia: estado, severidad, asignacion y resolucion.
-- Parametros null = sin cambio. Resolver o cerrar exige resolucion; cerrar exige estar resuelta.
create function app.update_incident(
  p_incident_id uuid,
  p_status text,
  p_severity text,
  p_assigned_to uuid,
  p_resolution text
) returns public.incidents
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_incident public.incidents;
  v_before text;
  v_status text;
  v_resolution text;
begin
  select * into v_incident from public.incidents where id = p_incident_id for update;
  if v_incident.id is null then
    raise exception 'La incidencia no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_incident.project_id) then
    raise exception 'Solo Control de Obras gestiona incidencias' using errcode = '42501';
  end if;
  if v_incident.status = 'closed' then
    raise exception 'La incidencia está cerrada' using errcode = 'CDE01';
  end if;

  v_before := v_incident.status;
  v_status := coalesce(p_status, v_incident.status);
  v_resolution := coalesce(nullif(trim(p_resolution), ''), v_incident.resolution);

  if v_status not in ('open', 'in_progress', 'resolved', 'closed') then
    raise exception 'Estado de incidencia inválido' using errcode = 'CDE01';
  end if;
  if p_severity is not null and p_severity not in ('low', 'medium', 'high', 'critical') then
    raise exception 'Severidad inválida' using errcode = 'CDE01';
  end if;
  if v_status = 'closed' and v_before <> 'resolved' then
    raise exception 'Solo se puede cerrar una incidencia resuelta' using errcode = 'CDE01';
  end if;
  if v_status in ('resolved', 'closed') and v_resolution is null then
    raise exception 'Indica la resolución de la incidencia' using errcode = 'CDE01';
  end if;
  if p_assigned_to is not null and not exists (
       select 1 from public.project_members pm
       where pm.project_id = v_incident.project_id and pm.user_id = p_assigned_to and pm.status = 'active') then
    raise exception 'La persona asignada no es miembro activo del expediente' using errcode = 'CDE01';
  end if;

  update public.incidents
  set status = v_status,
      severity = coalesce(p_severity, severity),
      assigned_to = coalesce(p_assigned_to, assigned_to),
      resolution = v_resolution,
      resolved_at = case
        when v_status = 'resolved' and v_before <> 'resolved' then now()
        when v_status in ('open', 'in_progress') then null
        else resolved_at
      end
  where id = p_incident_id
  returning * into v_incident;

  perform internal.record_event(v_incident.project_id, 'incident_updated', v_before, v_incident.status, 'incident',
    v_incident.id, nullif(trim(p_resolution), ''),
    jsonb_build_object('severity', v_incident.severity, 'assigned_to', v_incident.assigned_to), false);
  return v_incident;
end;
$$;

-- Control de Obras programa una inspeccion (opcionalmente ligada a una solicitud del contratista).
create function app.schedule_inspection(
  p_project_id uuid,
  p_inspection_type text,
  p_scheduled_at timestamptz,
  p_inspector_id uuid,
  p_request_id uuid
) returns public.inspections
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_inspection public.inspections;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras programa inspecciones' using errcode = '42501';
  end if;
  if v_project.phase not in ('inicio_obra', 'obra_activa', 'cierre') then
    raise exception 'Las inspecciones se programan desde el inicio de obra' using errcode = 'CDE01';
  end if;
  if p_inspection_type is null or p_inspection_type not in (
       'topografica', 'tecnica', 'control_obras', 'electrica', 'hidrosanitaria', 'paisajismo', 'seguridad', 'otra') then
    raise exception 'Tipo de inspección inválido' using errcode = 'CDE01';
  end if;
  if p_inspector_id is not null and not exists (
       select 1 from public.project_members pm
       where pm.project_id = p_project_id and pm.user_id = p_inspector_id and pm.status = 'active') then
    raise exception 'El inspector no es miembro activo del expediente' using errcode = 'CDE01';
  end if;
  if p_request_id is not null and not exists (
       select 1 from public.contractor_requests r where r.id = p_request_id and r.project_id = p_project_id) then
    raise exception 'La solicitud no pertenece al expediente' using errcode = 'CDE01';
  end if;

  insert into public.inspections (project_id, request_id, inspection_type, inspector_id, scheduled_at, status)
  values (p_project_id, p_request_id, p_inspection_type, p_inspector_id, p_scheduled_at,
          case when p_scheduled_at is null then 'requested' else 'scheduled' end)
  returning * into v_inspection;

  perform internal.record_event(p_project_id, 'inspection_scheduled', null, v_inspection.status, 'inspection',
    v_inspection.id, null,
    jsonb_build_object('inspection_type', p_inspection_type, 'scheduled_at', p_scheduled_at), false);
  return v_inspection;
end;
$$;

-- Control de Obras actualiza la inspeccion. Completar exige hallazgos y cierra la solicitud ligada.
create function app.update_inspection(
  p_inspection_id uuid,
  p_status text,
  p_scheduled_at timestamptz,
  p_inspector_id uuid,
  p_findings text,
  p_report_document_id uuid
) returns public.inspections
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_inspection public.inspections;
  v_before text;
  v_status text;
  v_findings text;
  v_scheduled timestamptz;
begin
  select * into v_inspection from public.inspections where id = p_inspection_id for update;
  if v_inspection.id is null then
    raise exception 'La inspección no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_inspection.project_id) then
    raise exception 'Solo Control de Obras gestiona inspecciones' using errcode = '42501';
  end if;
  if v_inspection.status in ('completed', 'cancelled') then
    raise exception 'La inspección ya está cerrada' using errcode = 'CDE01';
  end if;

  v_before := v_inspection.status;
  v_status := coalesce(p_status, v_inspection.status);
  v_findings := coalesce(nullif(trim(p_findings), ''), v_inspection.findings);
  v_scheduled := coalesce(p_scheduled_at, v_inspection.scheduled_at);

  if v_status not in ('requested', 'scheduled', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Estado de inspección inválido' using errcode = 'CDE01';
  end if;
  if v_status = 'requested' and v_before <> 'requested' then
    raise exception 'Una inspección programada no vuelve a solicitada' using errcode = 'CDE01';
  end if;
  if v_status in ('scheduled', 'in_progress') and v_scheduled is null then
    raise exception 'Indica la fecha programada de la inspección' using errcode = 'CDE01';
  end if;
  if v_status = 'completed' and v_findings is null then
    raise exception 'Registra los hallazgos para completar la inspección' using errcode = 'CDE01';
  end if;
  if p_inspector_id is not null and not exists (
       select 1 from public.project_members pm
       where pm.project_id = v_inspection.project_id and pm.user_id = p_inspector_id and pm.status = 'active') then
    raise exception 'El inspector no es miembro activo del expediente' using errcode = 'CDE01';
  end if;
  if p_report_document_id is not null and not exists (
       select 1 from public.documents d where d.id = p_report_document_id and d.project_id = v_inspection.project_id) then
    raise exception 'El informe no pertenece al expediente' using errcode = 'CDE01';
  end if;

  -- Programar una inspeccion solicitada sin cambiar el estado explicitamente.
  if p_status is null and v_before = 'requested' and p_scheduled_at is not null then
    v_status := 'scheduled';
  end if;

  update public.inspections
  set status = v_status,
      scheduled_at = v_scheduled,
      inspector_id = coalesce(p_inspector_id, inspector_id),
      findings = v_findings,
      report_document_id = coalesce(p_report_document_id, report_document_id),
      completed_at = case when v_status = 'completed' then now() else completed_at end
  where id = p_inspection_id
  returning * into v_inspection;

  if v_status = 'completed' and v_inspection.request_id is not null then
    update public.contractor_requests
    set status = 'completed'
    where id = v_inspection.request_id and status in ('submitted', 'in_review', 'scheduled', 'approved');
  end if;

  perform internal.record_event(v_inspection.project_id, 'inspection_updated', v_before, v_inspection.status,
    'inspection', v_inspection.id, nullif(trim(p_findings), ''),
    jsonb_build_object('inspection_type', v_inspection.inspection_type), false);
  return v_inspection;
end;
$$;

-- Control de Obras emite licencias de obra (borrador o emitida).
create function app.create_license(
  p_project_id uuid,
  p_license_type text,
  p_license_number text,
  p_status text,
  p_expires_at date,
  p_document_id uuid
) returns public.licenses
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_license public.licenses;
  v_status text := coalesce(p_status, 'draft');
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras emite licencias' using errcode = '42501';
  end if;
  if v_project.phase not in ('inicio_obra', 'obra_activa', 'cierre') then
    raise exception 'Las licencias se emiten desde el inicio de obra' using errcode = 'CDE01';
  end if;
  if p_license_type is null or p_license_type not in ('inicio_obra', 'construccion', 'ocupacion', 'cierre', 'otra') then
    raise exception 'Tipo de licencia inválido' using errcode = 'CDE01';
  end if;
  if v_status not in ('draft', 'issued') then
    raise exception 'Una licencia nueva solo puede crearse en borrador o emitida' using errcode = 'CDE01';
  end if;
  if nullif(trim(p_license_number), '') is null then
    raise exception 'El número de licencia es obligatorio' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.licenses l where lower(l.license_number) = lower(trim(p_license_number))) then
    raise exception 'Ya existe una licencia con ese número' using errcode = 'CDE01';
  end if;
  if p_expires_at is not null and p_expires_at < current_date then
    raise exception 'La fecha de vencimiento no puede estar en el pasado' using errcode = 'CDE01';
  end if;
  if p_document_id is not null and not exists (
       select 1 from public.documents d where d.id = p_document_id and d.project_id = p_project_id) then
    raise exception 'El documento no pertenece al expediente' using errcode = 'CDE01';
  end if;

  insert into public.licenses (project_id, license_type, license_number, status, issued_by, issued_at, expires_at, document_id)
  values (p_project_id, p_license_type, trim(p_license_number), v_status,
          case when v_status = 'issued' then v_uid end,
          case when v_status = 'issued' then now() end,
          p_expires_at, p_document_id)
  returning * into v_license;

  perform internal.record_event(p_project_id, 'license_created', null, v_license.status, 'license', v_license.id,
    v_license.license_number, jsonb_build_object('license_type', p_license_type), true);
  return v_license;
end;
$$;

-- Ciclo de vida de la licencia: draft -> issued -> suspended/expired/revoked; suspended -> issued.
create function app.update_license(
  p_license_id uuid,
  p_status text,
  p_expires_at date,
  p_document_id uuid
) returns public.licenses
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_license public.licenses;
  v_before text;
  v_status text;
begin
  select * into v_license from public.licenses where id = p_license_id for update;
  if v_license.id is null then
    raise exception 'La licencia no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_license.project_id) then
    raise exception 'Solo Control de Obras gestiona licencias' using errcode = '42501';
  end if;
  if v_license.status in ('expired', 'revoked') then
    raise exception 'La licencia está vencida o revocada' using errcode = 'CDE01';
  end if;

  v_before := v_license.status;
  v_status := coalesce(p_status, v_license.status);

  if v_status <> v_before and not (
       (v_before = 'draft' and v_status in ('issued', 'revoked'))
    or (v_before = 'issued' and v_status in ('suspended', 'expired', 'revoked'))
    or (v_before = 'suspended' and v_status in ('issued', 'expired', 'revoked'))) then
    raise exception 'Transición de licencia no permitida: % -> %', v_before, v_status using errcode = 'CDE01';
  end if;
  if p_document_id is not null and not exists (
       select 1 from public.documents d where d.id = p_document_id and d.project_id = v_license.project_id) then
    raise exception 'El documento no pertenece al expediente' using errcode = 'CDE01';
  end if;

  update public.licenses
  set status = v_status,
      expires_at = coalesce(p_expires_at, expires_at),
      document_id = coalesce(p_document_id, document_id),
      issued_by = case when v_before = 'draft' and v_status = 'issued' then v_uid else issued_by end,
      issued_at = case when v_before = 'draft' and v_status = 'issued' then now() else issued_at end
  where id = p_license_id
  returning * into v_license;

  perform internal.record_event(v_license.project_id, 'license_updated', v_before, v_license.status, 'license',
    v_license.id, v_license.license_number, '{}'::jsonb, true);
  return v_license;
end;
$$;
