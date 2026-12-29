-- ==================================================================================
-- 0072 - Correcciones de las pruebas manuales del 22/11/2026
--
--   A1  Mensura se puede pedir también con el expediente en cierre (el cierre exige sus puntos).
--   A2  Mensura reprograma una inspección ya programada; la respuesta de Mensura vence, como
--       tarde, el día pedido; «extraordinaria» = programada después de lo pedido y del plazo.
--   A3  Rechazar una modificación devuelve como vigente la última versión aprobada.
--   A5  Sin «obra menor» en los textos (G5).
--   A6  Avisos de cambio de expediente y de licencia en lenguaje llano, sin avance de obra.
--   A9  Con una alerta de alcance abierta (obra paralizada) no se pide cierre ni prórroga.
--   C   El Registro de Obra avisa a quien le toca aceptar y a Control de Obras cuando está aceptado.
-- ==================================================================================

-- ---------------------------------------------------------------- Etiquetas en lenguaje llano
create function internal.phase_label(p_phase text) returns text
language sql immutable parallel safe
as $$
  select case p_phase
    when 'autorizacion_inicial' then 'Autorización inicial'
    when 'anteproyecto' then 'Anteproyecto'
    when 'revision_tecnica' then 'Comité de Diseño'
    when 'directorio' then 'Directorio de Planificación'
    when 'planos_tecnicos' then 'Planos técnicos'
    when 'inicio_obra' then 'Inicio de obra'
    when 'obra_activa' then 'Obra activa'
    when 'cierre' then 'Cierre'
    when 'archivo' then 'Archivo'
    else p_phase end
$$;

create function internal.operational_label(p_status text) returns text
language sql immutable parallel safe
as $$
  select case p_status
    when 'en_revision' then 'en revisión'
    when 'aprobado' then 'aprobado'
    when 'pendiente_inspeccion' then 'pendiente de inspección'
    when 'obra_autorizada' then 'obra autorizada'
    when 'obra_activa' then 'obra en ejecución'
    when 'critica' then 'requiere atención'
    when 'paralizada' then 'obra paralizada'
    when 'finalizada' then 'obra terminada'
    when 'archivada' then 'archivado'
    else p_status end
$$;

create function internal.license_status_label(p_status text) returns text
language sql immutable parallel safe
as $$
  select case p_status
    when 'draft' then 'en borrador'
    when 'issued' then 'emitida'
    when 'suspended' then 'suspendida'
    when 'expired' then 'vencida'
    when 'revoked' then 'revocada'
    else p_status end
$$;

-- ---------------------------------------------------------------- A2. Reprogramar (Mensura)
create function app.reschedule_survey(p_request_id uuid, p_scheduled_on date, p_note text)
returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_at timestamptz := (p_scheduled_on + time '09:00')::timestamptz;
  v_before date;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'Solo Mensura reprograma las inspecciones topográficas' using errcode = '42501';
  end if;
  if v_row.status <> 'programada' then
    raise exception 'Solo se reprograma una inspección programada' using errcode = 'CDE01';
  end if;
  if p_scheduled_on is null or p_scheduled_on < current_date then
    raise exception 'La fecha de la inspección no puede estar en el pasado' using errcode = 'CDE01';
  end if;
  if p_scheduled_on = v_row.scheduled_on then
    raise exception 'Elija una fecha distinta de la programada' using errcode = 'CDE01';
  end if;
  v_before := v_row.scheduled_on;

  update public.inspections set scheduled_at = v_at where id = v_row.inspection_id;
  update public.calendar_activities set starts_at = v_at, ends_at = v_at + interval '2 hours'
   where id = v_row.activity_id;
  update public.survey_requests set scheduled_on = p_scheduled_on where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_rescheduled', v_before::text, p_scheduled_on::text,
    'survey_request', v_row.id, nullif(btrim(p_note), ''),
    jsonb_build_object('scheduled_on', p_scheduled_on, 'previous', v_before), false);
  perform internal.notify_project(v_row.project_id, array['contratista', 'control_obras'], 'survey',
    'Inspección de Mensura reprogramada',
    format('%s: nueva fecha %s.%s', (select project_code from public.projects where id = v_row.project_id),
      to_char(p_scheduled_on, 'DD/MM/YYYY'),
      coalesce(' ' || nullif(btrim(p_note), ''), '')));
  return v_row;
end;
$$;

revoke all on function app.reschedule_survey(uuid, date, text) from public;
grant execute on function app.reschedule_survey(uuid, date, text) to cde_app;

-- ---------------------------------------------------------------- B. Privacidad de Administración General
-- Administración General supervisa el trabajo de los departamentos y nunca ve datos personales
-- de los propietarios (nombre, correo, teléfono): las cuentas de propietarios las gestiona
-- Gobernanza. Sí los ve quien participa en el expediente o gobierna.
create function app.hides_owner_data(p_user_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() and not app.is_governance()
     and p_user_id is distinct from app.current_user_id()
     and (exists (select 1 from public.user_roles ur
                  where ur.user_id = p_user_id and ur.role_key = 'propietario' and ur.is_active)
          or exists (select 1 from public.properties pr where pr.owner_user_id = p_user_id))
$$;

revoke all on function app.hides_owner_data(uuid) from public;
grant execute on function app.hides_owner_data(uuid) to cde_app;

-- ---------------------------------------------------------------- Avisos del expediente (copia de 0001)
create or replace function internal.projects_after_update() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if old.phase is distinct from new.phase then
    perform internal.sync_department_members(new.id);
  end if;

  if old.phase is not distinct from new.phase
     and old.cde_status is not distinct from new.cde_status
     and old.operational_status is not distinct from new.operational_status
     and old.progress_percent is not distinct from new.progress_percent then
    return new;
  end if;

  perform internal.record_event(
    new.id, 'project_update', old.operational_status, new.operational_status, 'project', new.id,
    null,
    jsonb_build_object(
      'phase_before', old.phase, 'phase_after', new.phase,
      'cde_status_before', old.cde_status, 'cde_status_after', new.cde_status,
      'progress_before', old.progress_percent, 'progress_after', new.progress_percent
    ),
    true
  );

  -- [0072] Solo avisa cambios de fase o de estado, en lenguaje llano y sin avance de obra (ADR 0010).
  if old.phase is distinct from new.phase or old.operational_status is distinct from new.operational_status then
    insert into public.notifications (user_id, project_id, notification_type, title, body)
    select distinct pm.user_id, new.id, 'project_status_update', 'Actualización del expediente',
           format('%s: %s · %s.', new.project_code, internal.phase_label(new.phase),
                  internal.operational_label(new.operational_status))
    from public.project_members pm
    where pm.project_id = new.id
      and pm.status = 'active'
      and pm.user_id is distinct from app.current_user_id();
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------- Avisos de licencia (copia de 0001)
create or replace function internal.licenses_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.project_id, 'license_update', 'Actualización de licencia',
         format('La licencia %s quedó %s.', new.license_number, internal.license_status_label(new.status))
  from public.project_members pm
  where pm.project_id = new.project_id
    and pm.status = 'active'
    and pm.membership_role in ('propietario', 'control_obras');
  return new;
end;
$$;

-- ---------------------------------------------------------------- Mensura (copias de 0065)
create or replace function app.request_survey(
  p_project_id uuid, p_checkpoint text, p_requested_for date, p_details text
) returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_last public.survey_requests;
  v_name text;
  v_days integer := internal.survey_notice_days();
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_control(p_project_id)) then
    raise exception 'Las inspecciones de mensura las solicita el contratista' using errcode = '42501';
  end if;
  -- [0072] También en cierre: el cierre exige los puntos de Mensura verificados.
  if app.project_phase(p_project_id) not in ('obra_activa', 'cierre') then
    raise exception 'Las inspecciones de mensura se solicitan con la obra activa o en cierre' using errcode = 'CDE01';
  end if;
  select name into v_name from internal.survey_points(p_project_id) where checkpoint_key = p_checkpoint;
  if v_name is null then
    raise exception 'Ese punto de control no aplica a este trámite' using errcode = '22023';
  end if;
  if nullif(btrim(p_details), '') is null or char_length(btrim(p_details)) < 5 then
    raise exception 'Describa el trabajo a verificar (detalles, fotos o planos)' using errcode = 'CDE01';
  end if;
  if p_requested_for is null or p_requested_for <= current_date then
    raise exception 'La fecha deseada debe ser futura' using errcode = 'CDE01';
  end if;
  select * into v_last from public.survey_requests
   where project_id = p_project_id and checkpoint_key = p_checkpoint
   order by created_at desc, id desc limit 1;
  if internal.survey_state(v_last) in ('solicitada', 'sin_confirmar', 'escalada', 'programada') then
    raise exception 'Ya hay una solicitud abierta para este punto' using errcode = 'CDE01';
  end if;
  if internal.survey_state(v_last) in ('verificada', 'autorizada') then
    raise exception 'Este punto ya está verificado' using errcode = 'CDE01';
  end if;

  insert into public.survey_requests (project_id, checkpoint_key, requested_by, requested_for, details,
                                      short_notice, response_due)
  values (p_project_id, p_checkpoint, app.current_user_id(), p_requested_for, btrim(p_details),
          p_requested_for < internal.add_business_days(current_date, v_days),
          -- [0072] Mensura responde, como tarde, el día pedido.
          least(internal.add_business_days(current_date, v_days), p_requested_for))
  returning * into v_row;
  perform internal.record_event(p_project_id, 'survey_requested', null, 'solicitada', 'survey_request',
    v_row.id, v_name, jsonb_build_object('checkpoint', p_checkpoint, 'requested_for', p_requested_for,
      'short_notice', v_row.short_notice), false);
  return v_row;
end;
$$;

create or replace function app.schedule_survey(p_request_id uuid, p_scheduled_on date)
returns public.survey_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.survey_requests;
  v_name text;
  v_inspection uuid;
  v_activity uuid;
  v_at timestamptz := (p_scheduled_on + time '09:00')::timestamptz;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.survey_requests where id = p_request_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'Solo Mensura programa las inspecciones topográficas' using errcode = '42501';
  end if;
  if v_row.status <> 'solicitada' then
    raise exception 'La solicitud ya no está pendiente de fecha' using errcode = 'CDE01';
  end if;
  if p_scheduled_on is null or p_scheduled_on < current_date then
    raise exception 'La fecha de la inspección no puede estar en el pasado' using errcode = 'CDE01';
  end if;
  select name into v_name from internal.survey_points(v_row.project_id) where checkpoint_key = v_row.checkpoint_key;

  insert into public.inspections (project_id, inspection_type, inspector_id, scheduled_at, status, findings)
  values (v_row.project_id, 'topografica', app.current_user_id(), v_at, 'scheduled', null)
  returning id into v_inspection;
  insert into public.calendar_activities (project_id, department_id, organizer_id, inspection_id,
    activity_type, title, description, starts_at, ends_at, location, visibility)
  values (v_row.project_id, (select id from public.departments where slug = 'mensura'),
    app.current_user_id(), v_inspection, 'inspeccion',
    left(format('Mensura · %s · %s', v_name,
      (select project_code from public.projects where id = v_row.project_id)), 160),
    v_row.details, v_at, v_at + interval '2 hours', 'En la obra', 'participants')
  returning id into v_activity;
  insert into public.calendar_activity_participants (activity_id, user_id, participant_role, added_by)
  select v_activity, u, case when u = app.current_user_id() then 'organizer' else 'attendee' end,
         app.current_user_id()
  from (select distinct unnest(array[app.current_user_id(), v_row.requested_by]) u) x
  where u is not null
  on conflict (activity_id, user_id) do nothing;

  update public.survey_requests
     set status = 'programada', scheduled_on = p_scheduled_on, scheduled_by = app.current_user_id(),
         inspection_id = v_inspection, activity_id = v_activity
   where id = p_request_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'survey_scheduled', 'solicitada', 'programada',
    'survey_request', v_row.id, v_name,
    jsonb_build_object('scheduled_on', p_scheduled_on, 'extraordinary', p_scheduled_on > greatest(v_row.response_due, v_row.requested_for)), false);
  return v_row;
end;
$$;

create or replace function app.survey_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_days integer := internal.survey_notice_days();
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  return jsonb_build_object(
    'notice_days', v_days,
    'earliest_date', internal.add_business_days(current_date, v_days),
    'points', coalesce((
      select jsonb_agg(jsonb_build_object(
        'checkpoint_key', pt.checkpoint_key,
        'name', pt.name,
        'source', pt.source,
        'separate', pt.separate,
        'state', internal.survey_state(l.last),
        'request', case when (l.last).id is null then null else jsonb_build_object(
          'id', (l.last).id, 'status', (l.last).status, 'requested_at', (l.last).requested_at,
          'requested_for', (l.last).requested_for, 'details', (l.last).details,
          'short_notice', (l.last).short_notice, 'response_due', (l.last).response_due,
          'business_days_left', case when (l.last).status = 'solicitada'
            then internal.business_days(now(), ((l.last).response_due)::timestamptz)
                 - case when current_date > (l.last).response_due
                        then internal.business_days(((l.last).response_due)::timestamptz, now()) else 0 end
            end,
          'scheduled_on', (l.last).scheduled_on,
          -- [0072] Extraordinaria: después de lo pedido y del plazo de respuesta.
          'extraordinary', (l.last).scheduled_on > greatest((l.last).response_due, (l.last).requested_for),
          'result', (l.last).result, 'result_at', (l.last).result_at, 'findings', (l.last).findings,
          'escalated_at', (l.last).escalated_at, 'escalation_note', (l.last).escalation_note,
          'proceed_at', (l.last).proceed_at, 'proceed_note', (l.last).proceed_note) end
      ) order by pt.sort)
      from internal.survey_points(p_project_id) pt
      left join lateral (
        select r from public.survey_requests r
        where r.project_id = p_project_id and r.checkpoint_key = pt.checkpoint_key
        order by r.created_at desc, r.id desc limit 1
      ) l(last) on true
    ), '[]'::jsonb),
    'missing', to_jsonb(internal.survey_missing(p_project_id))
  );
end;
$$;

-- ---------------------------------------------------------------- Modificaciones (copia de 0067)
create or replace function app.reject_modification(p_modification_id uuid, p_note text)
returns public.project_modifications
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_modifications;
begin
  select * into v_row from public.project_modifications where id = p_modification_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La modificación no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or (app.has_role('revision_tecnica') and app.has_project_role(v_row.project_id, 'revisor'))) then
    raise exception 'La modificación la rechaza Arquitectura' using errcode = '42501';
  end if;
  if v_row.status <> 'abierta' then
    raise exception 'La modificación ya está cerrada' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_note), '') is null then
    raise exception 'Indique el motivo del rechazo' using errcode = 'CDE01';
  end if;

  update public.document_versions v
     set cde_state = 'wip', reviewed_at = now(), rejected_at = now(), rejection_reason = btrim(p_note)
    from internal.modification_documents(v_row) md
    join public.documents d on d.id = md.document_id
   where v.id = d.current_version_id and v.cde_state = 'shared';
  update public.documents d set cde_state = 'wip'
    from internal.modification_documents(v_row) md
   where d.id = md.document_id and d.cde_state = 'shared';
  -- [0072] En obra sigue vigente el juego aprobado: la versión devuelta queda en el historial.
  update public.documents d
     set current_version_id = ok.id, cde_state = 'published'
    from internal.modification_documents(v_row) md
    cross join lateral (
      select v.id from public.document_versions v
      where v.document_id = md.document_id and v.approved_at is not null
      order by v.version_number desc limit 1
    ) ok
   where d.id = md.document_id and d.current_version_id is distinct from ok.id;
  update public.project_modifications
     set status = 'rechazada', decided_by = app.current_user_id(), decided_at = now(), decision_note = btrim(p_note)
   where id = p_modification_id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'modification_rejected', 'abierta', 'rechazada',
    'project_modification', v_row.id, btrim(p_note), '{}'::jsonb, true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
    'modification', 'Modificación rechazada', btrim(p_note));
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- Registro de Obra (copias de 0071, 0070 y 0064)
create or replace function internal.registration_missing(p_project_id uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_missing text[] := '{}';
  v_contractor uuid := internal.project_contractor(p_project_id);
  v_track text := (select procedure_track from public.projects where id = p_project_id);
begin
  select * into v_row from public.works_registrations where project_id = p_project_id;
  if v_contractor is null then
    v_missing := v_missing || 'El propietario no ha autorizado al contratista'::text;
  end if;
  if v_row.id is null or v_row.estimated_end_date is null then
    v_missing := v_missing || 'Datos de la obra: tipo y fecha estimada de conclusión'::text;
  end if;
  if v_row.id is null or nullif(trim(v_row.contractor_tax_id), '') is null
     or nullif(trim(v_row.contractor_representative), '') is null then
    v_missing := v_missing || 'Datos del contratista: RNC o cédula y representante'::text;
  end if;
  if v_row.id is null or nullif(trim(v_row.platform_code), '') is null then
    v_missing := v_missing || 'Código de la plataforma de contratistas'::text;
  end if;
  if not exists (select 1 from public.documents d where d.project_id = p_project_id
                  and d.category = 'cronograma' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Cronograma de construcción'::text;
  end if;
  if not exists (select 1 from public.documents d where d.project_id = p_project_id
                  and d.category = 'comprobante_tasa' and d.cde_state <> 'archive') then
    v_missing := v_missing || 'Comprobante de la tasa de licencia'::text;
  end if;
  if v_row.owner_accepted_at is null then
    v_missing := v_missing || 'Aceptación del propietario'::text;
  end if;
  if v_row.contractor_accepted_at is null then
    v_missing := v_missing || 'Aceptación del contratista'::text;
  end if;
  if v_row.no_objection_at is null then
    v_missing := v_missing || 'No objeción interna (Control de Obras)'::text;
  end if;
  -- [0070] Mantenimiento (vía registro): descripción de los trabajos y alcance validado por
  -- Control de Obras en lugar de la reunión en sitio (Manual §2.4).
  if v_track = 'registro' then
    if v_row.id is null or nullif(trim(v_row.scope_description), '') is null then
      v_missing := v_missing || 'Descripción detallada de los trabajos'::text;
    end if;
    if v_row.scope_validated_at is null then
      v_missing := v_missing || 'Alcance de mantenimiento validado (Control de Obras)'::text;
    end if;
  elsif v_row.site_meeting_on is null then
    v_missing := v_missing || 'Reunión de inicio en sitio'::text;
  end if;
  if coalesce(v_row.induction_required, false) and v_row.induction_on is null then
    v_missing := v_missing || 'Inducción del contratista nuevo'::text;
  end if;
  -- [0071] Nada fuera del límite sin la confirmación escrita (Manual §2.4 paso 4).
  v_missing := v_missing || internal.boundary_missing(p_project_id, 'inicio_obra');
  return v_missing;
end;
$$;

create or replace function app.record_registration_check(
  p_project_id uuid, p_check text, p_on date, p_note text
) returns public.works_registrations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_row public.works_registrations;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras registra la no objeción, la reunión y la inducción' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'inicio_obra' then
    raise exception 'El Registro de Obra se completa en inicio de obra' using errcode = 'CDE01';
  end if;
  if p_check not in ('no_objecion', 'reunion_sitio', 'induccion', 'alcance') then
    raise exception 'Comprobación inválida' using errcode = '22023';
  end if;
  -- [0070] «alcance»: Control valida que el trabajo es mantenimiento (solo en la vía registro).
  if p_check = 'alcance' and (select procedure_track from public.projects where id = p_project_id) <> 'registro' then
    raise exception 'La validación de alcance es de los trámites de registro directo (mantenimiento, demolición, paisajismo)' using errcode = 'CDE01';
  end if;
  if p_check not in ('no_objecion', 'alcance') and (p_on is null or p_on > current_date) then
    raise exception 'Indique la fecha en que se hizo (hoy o antes)' using errcode = 'CDE01';
  end if;

  v_row := internal.ensure_registration(p_project_id);
  if p_check = 'induccion' and not v_row.induction_required then
    raise exception 'El contratista ya trabajó en Casa de Campo: no necesita inducción' using errcode = 'CDE01';
  end if;
  update public.works_registrations
     set no_objection_by = case when p_check = 'no_objecion' then v_uid else no_objection_by end,
         no_objection_at = case when p_check = 'no_objecion' then now() else no_objection_at end,
         no_objection_note = case when p_check = 'no_objecion' then nullif(trim(p_note), '') else no_objection_note end,
         site_meeting_on = case when p_check = 'reunion_sitio' then p_on else site_meeting_on end,
         site_meeting_by = case when p_check = 'reunion_sitio' then v_uid else site_meeting_by end,
         induction_on = case when p_check = 'induccion' then p_on else induction_on end,
         induction_by = case when p_check = 'induccion' then v_uid else induction_by end,
         scope_validated_at = case when p_check = 'alcance' then now() else scope_validated_at end,
         scope_validated_by = case when p_check = 'alcance' then v_uid else scope_validated_by end,
         updated_by = v_uid
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'works_registration_check', null, p_check,
    'works_registration', v_row.id, nullif(trim(p_note), ''), jsonb_build_object('check', p_check, 'on', p_on), false);
  return v_row;
end;
$$;

create or replace function app.accept_works_registration(p_project_id uuid) returns public.works_registrations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_row public.works_registrations;
  v_as text;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if app.project_phase(p_project_id) <> 'inicio_obra' then
    raise exception 'El Registro de Obra se acepta en inicio de obra' using errcode = 'CDE01';
  end if;
  v_as := case
    when app.has_project_role(p_project_id, 'propietario')
      or app.is_property_owner((select property_id from public.projects where id = p_project_id))
      then 'propietario'
    when app.has_project_role(p_project_id, 'contratista') then 'contratista'
  end;
  if v_as is null then
    raise exception 'Solo el propietario y el contratista aceptan el Registro de Obra' using errcode = '42501';
  end if;

  v_row := internal.ensure_registration(p_project_id);
  if v_row.estimated_end_date is null or nullif(trim(v_row.contractor_tax_id), '') is null
     or nullif(trim(v_row.contractor_representative), '') is null then
    raise exception 'Complete los datos de la obra y del contratista antes de aceptar' using errcode = 'CDE01';
  end if;

  if v_as = 'propietario' then
    update public.works_registrations set owner_accepted_by = v_uid, owner_accepted_at = now()
     where id = v_row.id returning * into v_row;
  else
    update public.works_registrations set contractor_accepted_by = v_uid, contractor_accepted_at = now()
     where id = v_row.id returning * into v_row;
  end if;
  perform internal.record_event(p_project_id, 'works_registration_accepted', null, v_as,
    'works_registration', v_row.id, null, jsonb_build_object('by', v_as), true);
  -- [0072] Avisa a quien le toca: la otra parte o, con las dos aceptaciones, Control de Obras.
  if v_row.owner_accepted_at is not null and v_row.contractor_accepted_at is not null then
    perform internal.notify_project(p_project_id, array['control_obras'], 'works_registration',
      'Registro de Obra aceptado',
      format('%s: el propietario y el contratista aceptaron. Registre sus comprobaciones.',
        (select project_code from public.projects where id = p_project_id)));
  else
    perform internal.notify_project(p_project_id,
      array[case v_as when 'contratista' then 'propietario' else 'contratista' end], 'works_registration',
      'Acepte el Registro de Obra',
      format('%s: falta su aceptación del Registro de Obra 01.05.',
        (select project_code from public.projects where id = p_project_id)));
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- Obra paralizada (copias de 0069 y 0066)
create or replace function app.request_closure(p_project_id uuid) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.is_project_submitter(p_project_id)
          or app.is_control(p_project_id)) then
    raise exception 'El cierre lo pide el contratista o quien tramita' using errcode = '42501';
  end if;
  if v_project.phase <> 'obra_activa' then
    raise exception 'El cierre se pide con la obra activa' using errcode = 'CDE01';
  end if;
  if (internal.open_modification(p_project_id)).id is not null then
    raise exception 'Hay una modificación abierta: ciérrela antes de pedir el cierre de obra' using errcode = 'CDE01';
  end if;
  -- [0072] Obra paralizada por exceso de alcance.
  if exists (select 1 from public.scope_alerts a where a.project_id = p_project_id and a.resolved_at is null) then
    raise exception 'La obra está paralizada: el alcance excede el mantenimiento. Cambie el trámite a mayor'
      using errcode = 'CDE01';
  end if;

  insert into public.project_closures (project_id, requested_by)
  values (p_project_id, app.current_user_id())
  on conflict (project_id) do update set requested_by = excluded.requested_by, requested_at = now();
  update public.projects set phase = 'cierre', operational_status = 'finalizada'
   where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'closure_requested', 'obra_activa', 'cierre', 'project',
    p_project_id, null, '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['control_obras', 'propietario'], 'closure',
    'Cierre de obra solicitado',
    format('%s terminó la obra: falta el acta, los as built y la inspección de escombros.', v_project.project_code));
  return v_project;
end;
$$;

create or replace function app.request_license_extension(
  p_project_id uuid, p_until date, p_reason text, p_schedule_document_id uuid
) returns public.license_extensions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_license public.licenses;
  v_row public.license_extensions;
  v_max integer := coalesce(internal.registration_setting(array['prorroga_max_meses'])::integer, 12);
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'contratista') or app.has_project_role(p_project_id, 'propietario')
          or app.is_property_owner((select property_id from public.projects where id = p_project_id))) then
    raise exception 'La prórroga la piden el contratista o el propietario' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'obra_activa' then
    raise exception 'La prórroga se pide con la obra activa' using errcode = 'CDE01';
  end if;
  -- [0072] Obra paralizada por exceso de alcance.
  if exists (select 1 from public.scope_alerts a where a.project_id = p_project_id and a.resolved_at is null) then
    raise exception 'La obra está paralizada: el alcance excede el mantenimiento. Cambie el trámite a mayor'
      using errcode = 'CDE01';
  end if;
  v_license := internal.current_license(p_project_id);
  if v_license.id is null or v_license.status <> 'issued' or v_license.expires_at is null
     or v_license.expires_at < current_date then
    raise exception 'La prórroga se pide antes del vencimiento de una licencia vigente' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.license_extensions e where e.license_id = v_license.id and e.status = 'pendiente') then
    raise exception 'Ya hay una prórroga pendiente de decisión' using errcode = 'CDE01';
  end if;
  if p_until is null or p_until <= v_license.expires_at then
    raise exception 'La nueva fecha debe ser posterior al vencimiento actual' using errcode = 'CDE01';
  end if;
  if p_until > (v_license.expires_at + make_interval(months => v_max))::date then
    raise exception 'La prórroga no puede superar % meses', v_max using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(btrim(p_reason)) < 10 then
    raise exception 'Justifique la prórroga' using errcode = 'CDE01';
  end if;
  if p_schedule_document_id is null or not exists (
       select 1 from public.documents d
       where d.id = p_schedule_document_id and d.project_id = p_project_id
         and d.category = 'cronograma' and d.cde_state <> 'archive'
         and d.updated_at >= v_license.issued_at) then
    raise exception 'Suba el cronograma nuevo de la obra antes de pedir la prórroga' using errcode = 'CDE01';
  end if;

  insert into public.license_extensions (license_id, project_id, requested_by, previous_until,
                                         requested_until, reason, schedule_document_id)
  values (v_license.id, p_project_id, app.current_user_id(), v_license.expires_at, p_until,
          btrim(p_reason), p_schedule_document_id)
  returning * into v_row;
  perform internal.record_event(p_project_id, 'license_extension_requested', null, 'pendiente',
    'license_extension', v_row.id, btrim(p_reason),
    jsonb_build_object('until', p_until, 'license', v_license.license_number), true);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------- Avisos legibles (copias de 0070 y 0071)
create or replace function app.flag_scope_growth(p_project_id uuid, p_note text) returns public.scope_alerts
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.scope_alerts;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'La alerta de alcance la emite Control de Obras' using errcode = '42501';
  end if;
  if v_project.project_type <> 'mantenimiento' or v_project.phase not in ('inicio_obra', 'obra_activa') then
    raise exception 'La alerta de alcance es para un mantenimiento en inicio de obra o en obra' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(btrim(p_note)) < 5 then
    raise exception 'Describa qué excede el mantenimiento' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.scope_alerts a where a.project_id = p_project_id and a.resolved_at is null) then
    raise exception 'Ya hay una alerta de alcance abierta' using errcode = 'CDE01';
  end if;

  insert into public.scope_alerts (project_id, flagged_by, note)
  values (p_project_id, app.current_user_id(), btrim(p_note))
  returning * into v_row;
  update public.projects set operational_status = 'paralizada' where id = p_project_id;
  perform internal.record_event(p_project_id, 'scope_growth_flagged', v_project.operational_status, 'paralizada',
    'scope_alert', v_row.id, btrim(p_note), '{}'::jsonb, true);
  perform internal.notify_project(p_project_id, array['propietario', 'contratista', 'arquitecto'], 'scope_alert',
    'El alcance excede el mantenimiento',
    format('%s: %s. Detenga los trabajos y cambie el trámite a mayor.', v_project.project_code, rtrim(btrim(p_note), '.')));
  return v_row;
end;
$$;

create or replace function app.confirm_boundary_limit(p_validation_id uuid, p_kind text, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_villa boolean;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_survey_team(v_row.project_id) then
    raise exception 'El límite lo confirma Mensura' using errcode = '42501';
  end if;
  if v_row.status <> 'solicitada' then
    raise exception 'El límite ya está confirmado' using errcode = 'CDE01';
  end if;
  select pr.property_type = 'punto_de_villa' into v_villa
  from public.projects p join public.properties pr on pr.id = p.property_id where p.id = v_row.project_id;
  if p_kind is null or (v_villa and p_kind not in ('huella', 'recuadro'))
     or (not v_villa and p_kind <> 'linderos') then
    raise exception 'Límite inválido: huella o recuadro en un punto de villa, linderos en un solar'
      using errcode = '22023';
  end if;
  if not internal.boundary_plan_since(v_row.project_id, '-infinity', false) then
    raise exception 'Falta el levantamiento de límites en el expediente' using errcode = 'CDE01';
  end if;

  update public.boundary_validations
     set status = 'limite_confirmado', limit_kind = p_kind, limit_note = nullif(btrim(p_note), ''),
         limit_confirmed_by = app.current_user_id(), limit_confirmed_at = now()
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_limit_confirmed', 'solicitada', 'limite_confirmado',
    'boundary_validation', v_row.id, v_row.limit_note, jsonb_build_object('kind', p_kind), true);
  perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
    'boundary_limit_confirmed', 'Mensura confirmó el límite del título',
    format('%s: suba el plano con lo existente y lo propuesto, marcando el límite, y sométalo.', (select project_code from public.projects where id = v_row.project_id)));
  return v_row;
end;
$$;

create or replace function app.evaluate_boundary_proposal(p_validation_id uuid, p_decision text, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_note text := nullif(btrim(p_note), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not internal.is_design_reviewer(v_row.project_id) then
    raise exception 'La propuesta la evalúa Arquitectura' using errcode = '42501';
  end if;
  if v_row.status <> 'propuesta_sometida' then
    raise exception 'No hay una propuesta sometida' using errcode = 'CDE01';
  end if;
  if p_decision not in ('procede', 'ajustes', 'area_anexa') then
    raise exception 'Decisión inválida' using errcode = '22023';
  end if;
  if p_decision = 'procede' and v_row.proposal_outside then
    raise exception 'Hay intervención fuera del límite: pida ajustes o evalúe un área anexa' using errcode = 'CDE01';
  end if;
  if p_decision = 'area_anexa' and not v_row.proposal_outside then
    raise exception 'El área anexa se evalúa cuando algo queda fuera del límite' using errcode = 'CDE01';
  end if;
  if p_decision <> 'procede' and char_length(coalesce(v_note, '')) < 5 then
    raise exception 'Explique la decisión' using errcode = 'CDE01';
  end if;

  update public.boundary_validations
     set evaluation_decision = p_decision, evaluation_note = v_note,
         evaluated_by = app.current_user_id(), evaluated_at = now(),
         status = case p_decision when 'ajustes' then 'limite_confirmado'
                                  when 'area_anexa' then 'evaluacion_anexa' else status end
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_evaluated', 'propuesta_sometida', v_row.status,
    'boundary_validation', v_row.id, v_note, jsonb_build_object('decision', p_decision), true);
  if p_decision = 'procede' then
    v_row := internal.boundary_confirm(v_row,
      coalesce(v_note, 'La propuesta queda dentro del límite del título.'));
  elsif p_decision = 'ajustes' then
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
      'boundary_adjust', 'Ajuste la propuesta al límite del título', format('%s: %s', (select project_code from public.projects where id = v_row.project_id), v_note));
  else
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto'],
      'boundary_annex', 'Evaluación de área anexa',
      'Arquitectura pasó la propuesta al Directorio para evaluar el área anexa. No ejecute nada fuera del límite.');
  end if;
  return v_row;
end;
$$;

create or replace function app.decide_annex_area(p_validation_id uuid, p_decision text, p_area_m2 numeric, p_note text)
returns public.boundary_validations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.boundary_validations;
  v_note text := nullif(btrim(p_note), '');
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not app.is_admin() then
    raise exception 'El área anexa la decide el Directorio de Planificación' using errcode = '42501';
  end if;
  if v_row.status <> 'evaluacion_anexa' then
    raise exception 'No hay un área anexa en evaluación' using errcode = 'CDE01';
  end if;
  if p_decision not in ('aprobada', 'no_posible') then
    raise exception 'Decisión inválida' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) < 5 then
    raise exception 'Explique la decisión' using errcode = 'CDE01';
  end if;
  if p_decision = 'aprobada' and (p_area_m2 is null or p_area_m2 <= 0) then
    raise exception 'Indique el área anexa en m²' using errcode = '22023';
  end if;

  update public.boundary_validations
     set annex_decision = p_decision, annex_note = v_note,
         annex_area_m2 = case when p_decision = 'aprobada' then p_area_m2 end,
         annex_decided_by = app.current_user_id(), annex_decided_at = now(),
         status = case p_decision when 'no_posible' then 'limite_confirmado' else status end
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'annex_area_decided', 'evaluacion_anexa',
    case p_decision when 'aprobada' then 'confirmada' else 'limite_confirmado' end,
    'boundary_validation', v_row.id, v_note, jsonb_build_object('decision', p_decision, 'area_m2', p_area_m2), true);
  if p_decision = 'aprobada' then
    v_row := internal.boundary_confirm(v_row, format('Área anexa aprobada (%s m²): %s', p_area_m2, v_note));
  else
    perform internal.notify_project(v_row.project_id, array['propietario', 'arquitecto', 'contratista'],
      'boundary_adjust', 'El área anexa no es posible',
      format('%s: ajuste la propuesta para quedar dentro del límite del título. %s', (select project_code from public.projects where id = v_row.project_id), v_note));
  end if;
  return v_row;
end;
$$;
