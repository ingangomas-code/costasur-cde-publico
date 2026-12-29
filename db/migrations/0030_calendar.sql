-- =============================================================================
-- 0030 - Calendario nativo, supervisor por expediente y amonestaciones
--
-- Porta y rediseña la migración 034 del MVP anterior:
--   * Identidad siempre desde app.current_user_id(); errores con SQLSTATE del CDE
--     (42501 no autorizado, CDE04 no existe, CDE01 regla incumplida).
--   * cde_app solo lee (RLS); toda escritura pasa por funciones app.*.
--   * Sin solapes: el supervisor y el expediente no pueden tener dos actividades
--     vigentes (programada, en curso o reprogramada) que se crucen en el tiempo.
--   * Amonestaciones sin importes: el CDE no gestiona multas ni nada financiero.
--   * Nada se borra: las actividades se cancelan, las asignaciones se revocan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------

create table public.calendar_activities (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects (id) on delete restrict,
  department_id uuid references public.departments (id) on delete restrict,
  organizer_id uuid not null references public.profiles (id) on delete restrict,
  supervisor_id uuid references public.profiles (id) on delete restrict,
  contractor_request_id uuid references public.contractor_requests (id) on delete restrict,
  inspection_id uuid references public.inspections (id) on delete restrict,
  activity_type text not null check (activity_type in (
    'directorio', 'reunion', 'cita_propietario', 'cita_arquitecto', 'cita_contratista',
    'visita', 'inspeccion', 'revision', 'seguimiento', 'otra'
  )),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  location text,
  status text not null default 'scheduled' check (status in (
    'scheduled', 'in_progress', 'completed', 'cancelled', 'rescheduled'
  )),
  visibility text not null default 'project_members' check (visibility in (
    'department_internal', 'project_members', 'participants'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_activities_valid_range check (ends_at > starts_at),
  constraint calendar_activities_max_length check (ends_at - starts_at <= interval '14 days'),
  constraint calendar_activities_project_visibility check (
    visibility <> 'project_members' or project_id is not null
  )
);
create index calendar_activities_range_idx on public.calendar_activities (starts_at, ends_at);
create index calendar_activities_project_idx on public.calendar_activities (project_id, starts_at);
create index calendar_activities_department_idx on public.calendar_activities (department_id, starts_at);
create index calendar_activities_supervisor_idx on public.calendar_activities (supervisor_id, starts_at);
create index calendar_activities_organizer_idx on public.calendar_activities (organizer_id);
create index calendar_activities_request_idx on public.calendar_activities (contractor_request_id);
create index calendar_activities_inspection_idx on public.calendar_activities (inspection_id);

create table public.calendar_activity_participants (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.calendar_activities (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete restrict,
  participant_role text not null default 'attendee' check (participant_role in (
    'organizer', 'supervisor', 'attendee', 'observer'
  )),
  response_status text not null default 'pending' check (response_status in (
    'pending', 'accepted', 'declined', 'tentative'
  )),
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (activity_id, user_id)
);
create index calendar_participants_user_idx on public.calendar_activity_participants (user_id, activity_id);
create index calendar_participants_added_by_idx on public.calendar_activity_participants (added_by);

-- Supervisor principal de Control de Obras por expediente (una asignación activa a la vez).
create table public.project_supervisor_assignments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  supervisor_id uuid not null references public.profiles (id) on delete restrict,
  assigned_by uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'revoked')),
  notes text,
  assigned_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index project_supervisor_active_key
  on public.project_supervisor_assignments (project_id) where status = 'active';
create index project_supervisor_project_idx on public.project_supervisor_assignments (project_id, status);
create index project_supervisor_supervisor_idx on public.project_supervisor_assignments (supervisor_id);
create index project_supervisor_assigned_by_idx on public.project_supervisor_assignments (assigned_by);
create index project_supervisor_revoked_by_idx on public.project_supervisor_assignments (revoked_by);

-- Amonestaciones de Control de Obras a un actor del expediente. Sin importes.
create table public.project_enforcement_actions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  activity_id uuid references public.calendar_activities (id) on delete restrict,
  incident_id uuid references public.incidents (id) on delete restrict,
  action_type text not null check (action_type in ('amonestacion', 'sancion')),
  status text not null default 'draft' check (status in (
    'draft', 'issued', 'responded', 'resolved', 'cancelled'
  )),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  description text not null check (char_length(btrim(description)) > 0),
  recipient_id uuid not null references public.profiles (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz,
  due_at timestamptz,
  response text,
  responded_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index enforcement_project_idx on public.project_enforcement_actions (project_id, status, created_at desc);
create index enforcement_activity_idx on public.project_enforcement_actions (activity_id);
create index enforcement_incident_idx on public.project_enforcement_actions (incident_id);
create index enforcement_recipient_idx on public.project_enforcement_actions (recipient_id);
create index enforcement_created_by_idx on public.project_enforcement_actions (created_by);
create index enforcement_issued_by_idx on public.project_enforcement_actions (issued_by);
create index enforcement_resolved_by_idx on public.project_enforcement_actions (resolved_by);

create trigger calendar_activities_updated before update on public.calendar_activities
  for each row execute function internal.set_updated_at();
create trigger calendar_participants_updated before update on public.calendar_activity_participants
  for each row execute function internal.set_updated_at();
create trigger project_supervisor_assignments_updated before update on public.project_supervisor_assignments
  for each row execute function internal.set_updated_at();
create trigger project_enforcement_actions_updated before update on public.project_enforcement_actions
  for each row execute function internal.set_updated_at();

-- Auditoría por trigger (nunca desde la UI).
create trigger audit_project_supervisor_assignments after insert or update on public.project_supervisor_assignments
  for each row execute function internal.audit_governance();
create trigger audit_project_enforcement_actions after insert or update on public.project_enforcement_actions
  for each row execute function internal.audit_governance();

-- -----------------------------------------------------------------------------
-- Helpers de autorización
-- -----------------------------------------------------------------------------

-- Roles institucionales que gestionan agenda (departamentos y Control de Obras).
create function app.calendar_staff_roles() returns text[]
language sql immutable
as $$
  select array['revision_tecnica', 'control_obras', 'legal', 'electrica', 'hidrosanitaria',
               'paisajismo', 'mensura', 'seguridad']
$$;

create function app.is_calendar_staff() returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = app.current_user_id()
      and ur.is_active and p.status = 'active'
      and ur.role_key = any (app.calendar_staff_roles())
  )
$$;

create function app.in_calendar_department(p_department_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = app.current_user_id()
      and ur.is_active and p.status = 'active'
      and ur.department_id = p_department_id
      and ur.role_key = any (app.calendar_staff_roles())
  )
$$;

create function app.can_read_calendar_activity(p_activity_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.calendar_activities ca
    where ca.id = p_activity_id
      and (
        ca.organizer_id = app.current_user_id()
        or ca.supervisor_id = app.current_user_id()
        or (ca.department_id is not null and app.in_calendar_department(ca.department_id))
        or (ca.visibility = 'project_members' and app.can_access_project(ca.project_id))
        or exists (
          select 1 from public.calendar_activity_participants cap
          where cap.activity_id = ca.id and cap.user_id = app.current_user_id()
        )
      )
  )
$$;

-- Quien gestiona una actividad: administrador, organizador o personal de su departamento.
create function app.can_manage_calendar_activity(p_activity_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.calendar_activities ca
    where ca.id = p_activity_id
      and (
        ca.organizer_id = app.current_user_id()
        or (ca.department_id is not null and app.in_calendar_department(ca.department_id))
      )
  )
$$;

-- Actividad vigente que se cruza con el intervalo para el supervisor o el expediente.
-- En el esquema internal: cde_app no puede consultarla (revelaría actividades ajenas).
create function internal.calendar_conflict(
  p_exclude_id uuid,
  p_supervisor_id uuid,
  p_project_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz
) returns public.calendar_activities
language sql stable security definer set search_path = public, app, internal
as $$
  select ca.*
  from public.calendar_activities ca
  where ca.id is distinct from p_exclude_id
    and ca.status in ('scheduled', 'in_progress', 'rescheduled')
    and tstzrange(ca.starts_at, ca.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
    and (
      (p_supervisor_id is not null and ca.supervisor_id = p_supervisor_id)
      or (p_project_id is not null and ca.project_id = p_project_id)
    )
  order by ca.starts_at
  limit 1
$$;

-- Serializa las altas/reprogramaciones por supervisor y por expediente (siempre en ese orden).
create function internal.lock_calendar(p_supervisor_id uuid, p_project_id uuid) returns void
language plpgsql
as $$
begin
  if p_supervisor_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('cde.calendar.supervisor:' || p_supervisor_id::text, 0));
  end if;
  if p_project_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('cde.calendar.project:' || p_project_id::text, 0));
  end if;
end;
$$;

create function internal.assert_no_calendar_conflict(
  p_exclude_id uuid,
  p_supervisor_id uuid,
  p_project_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz
) returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_conflict public.calendar_activities;
begin
  perform internal.lock_calendar(p_supervisor_id, p_project_id);
  v_conflict := internal.calendar_conflict(p_exclude_id, p_supervisor_id, p_project_id, p_starts_at, p_ends_at);
  if v_conflict.id is not null then
    -- Solo se revelan las horas ocupadas, no el contenido de la otra actividad.
    raise exception 'Conflicto de calendario: el supervisor o el expediente ya tienen una actividad entre % y %',
      to_char(v_conflict.starts_at at time zone 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI'),
      to_char(v_conflict.ends_at at time zone 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI')
      using errcode = 'CDE01';
  end if;
end;
$$;

create function internal.notify_calendar_participants(
  p_activity public.calendar_activities,
  p_type text,
  p_title text
) returns void
language sql security definer set search_path = public, app, internal
as $$
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct cap.user_id, p_activity.project_id, p_type, p_title,
         format('%s · %s', p_activity.title,
                to_char(p_activity.starts_at at time zone 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI'))
  from public.calendar_activity_participants cap
  where cap.activity_id = p_activity.id
    and cap.user_id is distinct from app.current_user_id()
$$;

-- -----------------------------------------------------------------------------
-- Comandos de calendario
-- -----------------------------------------------------------------------------

create function app.create_calendar_activity(
  p_project_id uuid,
  p_department_id uuid,
  p_supervisor_id uuid,
  p_activity_type text,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_description text default null,
  p_all_day boolean default false,
  p_location text default null,
  p_visibility text default null,
  p_contractor_request_id uuid default null,
  p_inspection_id uuid default null
) returns public.calendar_activities
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_visibility text := coalesce(p_visibility, case when p_project_id is null then 'participants' else 'project_members' end);
  v_activity public.calendar_activities;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.is_calendar_staff() then
    raise exception 'Solo el personal de los departamentos puede programar actividades' using errcode = '42501';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'La actividad debe terminar después de empezar' using errcode = 'CDE01';
  end if;
  if nullif(btrim(p_title), '') is null then
    raise exception 'El título de la actividad es obligatorio' using errcode = 'CDE01';
  end if;
  if v_visibility = 'project_members' and p_project_id is null then
    raise exception 'La visibilidad «miembros del expediente» requiere un expediente' using errcode = 'CDE01';
  end if;

  if p_project_id is not null then
    select * into v_project from public.projects where id = p_project_id;
    if v_project.id is null or not (app.is_admin() or app.can_see_internal(p_project_id)) then
      raise exception 'El expediente no existe' using errcode = 'CDE04';
    end if;
    if v_project.cde_status = 'archive' then
      raise exception 'El expediente está archivado' using errcode = 'CDE01';
    end if;
  end if;

  if p_department_id is not null then
    if not exists (select 1 from public.departments where id = p_department_id) then
      raise exception 'El departamento no existe' using errcode = 'CDE04';
    end if;
    if not app.in_calendar_department(p_department_id) then
      raise exception 'No perteneces a ese departamento' using errcode = '42501';
    end if;
  end if;

  if p_supervisor_id is not null and not exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = p_supervisor_id and ur.is_active and p.status = 'active'
      and (ur.role_key = 'admin_general' or (
        ur.role_key = any (app.calendar_staff_roles())
        and (p_department_id is null or ur.department_id = p_department_id)
      ))
  ) then
    raise exception 'El supervisor indicado no es personal activo del departamento' using errcode = 'CDE01';
  end if;

  if p_contractor_request_id is not null and not exists (
    select 1 from public.contractor_requests r where r.id = p_contractor_request_id and r.project_id = p_project_id
  ) then
    raise exception 'La solicitud no pertenece al expediente' using errcode = 'CDE01';
  end if;
  if p_inspection_id is not null and not exists (
    select 1 from public.inspections i where i.id = p_inspection_id and i.project_id = p_project_id
  ) then
    raise exception 'La inspección no pertenece al expediente' using errcode = 'CDE01';
  end if;

  perform internal.assert_no_calendar_conflict(null, p_supervisor_id, p_project_id, p_starts_at, p_ends_at);

  insert into public.calendar_activities (
    project_id, department_id, organizer_id, supervisor_id, contractor_request_id, inspection_id,
    activity_type, title, description, starts_at, ends_at, all_day, location, status, visibility
  ) values (
    p_project_id, p_department_id, v_uid, p_supervisor_id, p_contractor_request_id, p_inspection_id,
    p_activity_type, btrim(p_title), nullif(btrim(p_description), ''), p_starts_at, p_ends_at,
    coalesce(p_all_day, false), nullif(btrim(p_location), ''), 'scheduled', v_visibility
  ) returning * into v_activity;

  insert into public.calendar_activity_participants (activity_id, user_id, participant_role, response_status, added_by)
  values (v_activity.id, v_uid, 'organizer', 'accepted', v_uid);

  if p_supervisor_id is not null and p_supervisor_id <> v_uid then
    insert into public.calendar_activity_participants (activity_id, user_id, participant_role, response_status, added_by)
    values (v_activity.id, p_supervisor_id, 'supervisor', 'pending', v_uid);
  end if;

  perform internal.notify_calendar_participants(v_activity, 'calendar_activity', 'Nueva actividad programada');

  if p_project_id is not null then
    perform internal.record_event(p_project_id, 'calendar_activity_created', null, 'scheduled', 'calendar_activity',
      v_activity.id, v_activity.title,
      jsonb_build_object('activity_type', v_activity.activity_type, 'starts_at', v_activity.starts_at,
                         'ends_at', v_activity.ends_at),
      v_visibility = 'project_members');
  end if;
  return v_activity;
end;
$$;

create function app.reschedule_calendar_activity(
  p_activity_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz
) returns public.calendar_activities
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_activity public.calendar_activities;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_activity from public.calendar_activities where id = p_activity_id for update;
  if v_activity.id is null or not app.can_read_calendar_activity(p_activity_id) then
    raise exception 'La actividad no existe' using errcode = 'CDE04';
  end if;
  if not app.can_manage_calendar_activity(p_activity_id) then
    raise exception 'Solo el organizador o su departamento pueden reprogramar la actividad' using errcode = '42501';
  end if;
  if v_activity.status in ('completed', 'cancelled') then
    raise exception 'Una actividad completada o cancelada no se reprograma' using errcode = 'CDE01';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'La actividad debe terminar después de empezar' using errcode = 'CDE01';
  end if;

  perform internal.assert_no_calendar_conflict(
    v_activity.id, v_activity.supervisor_id, v_activity.project_id, p_starts_at, p_ends_at);

  update public.calendar_activities
  set starts_at = p_starts_at, ends_at = p_ends_at, status = 'rescheduled'
  where id = p_activity_id
  returning * into v_activity;

  perform internal.notify_calendar_participants(v_activity, 'calendar_activity', 'Actividad reprogramada');
  if v_activity.project_id is not null then
    perform internal.record_event(v_activity.project_id, 'calendar_activity_rescheduled', null, 'rescheduled',
      'calendar_activity', v_activity.id, v_activity.title,
      jsonb_build_object('starts_at', v_activity.starts_at, 'ends_at', v_activity.ends_at),
      v_activity.visibility = 'project_members');
  end if;
  return v_activity;
end;
$$;

create function app.set_calendar_activity_status(p_activity_id uuid, p_status text)
returns public.calendar_activities
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_activity public.calendar_activities;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_status not in ('scheduled', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Estado de actividad inválido' using errcode = 'CDE01';
  end if;
  select * into v_activity from public.calendar_activities where id = p_activity_id for update;
  if v_activity.id is null or not app.can_read_calendar_activity(p_activity_id) then
    raise exception 'La actividad no existe' using errcode = 'CDE04';
  end if;
  if not (app.can_manage_calendar_activity(p_activity_id) or v_activity.supervisor_id = v_uid) then
    raise exception 'No puedes cambiar el estado de esta actividad' using errcode = '42501';
  end if;
  if v_activity.status in ('completed', 'cancelled') then
    raise exception 'La actividad ya está cerrada' using errcode = 'CDE01';
  end if;

  update public.calendar_activities set status = p_status
  where id = p_activity_id returning * into v_activity;

  if p_status = 'cancelled' then
    perform internal.notify_calendar_participants(v_activity, 'calendar_activity', 'Actividad cancelada');
  end if;
  if v_activity.project_id is not null then
    perform internal.record_event(v_activity.project_id, 'calendar_activity_status', null, p_status,
      'calendar_activity', v_activity.id, v_activity.title, '{}'::jsonb,
      v_activity.visibility = 'project_members');
  end if;
  return v_activity;
end;
$$;

create function app.add_calendar_participant(
  p_activity_id uuid,
  p_user_id uuid,
  p_participant_role text default 'attendee'
) returns public.calendar_activity_participants
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_activity public.calendar_activities;
  v_participant public.calendar_activity_participants;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_participant_role not in ('attendee', 'observer') then
    raise exception 'Rol de participante inválido' using errcode = 'CDE01';
  end if;
  select * into v_activity from public.calendar_activities where id = p_activity_id;
  if v_activity.id is null or not app.can_read_calendar_activity(p_activity_id) then
    raise exception 'La actividad no existe' using errcode = 'CDE04';
  end if;
  if not app.can_manage_calendar_activity(p_activity_id) then
    raise exception 'Solo el organizador o su departamento pueden invitar participantes' using errcode = '42501';
  end if;
  if v_activity.status in ('completed', 'cancelled') then
    raise exception 'La actividad ya está cerrada' using errcode = 'CDE01';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id and status = 'active') then
    raise exception 'El participante no es un usuario activo' using errcode = 'CDE01';
  end if;
  if v_activity.project_id is not null
     and not exists (
       select 1 from public.project_members pm
       where pm.project_id = v_activity.project_id and pm.user_id = p_user_id and pm.status = 'active')
     and not exists (
       select 1 from public.user_roles ur
       where ur.user_id = p_user_id and ur.role_key = 'admin_general' and ur.is_active) then
    raise exception 'El participante no es miembro activo del expediente' using errcode = 'CDE01';
  end if;
  if exists (
    select 1 from public.calendar_activity_participants
    where activity_id = p_activity_id and user_id = p_user_id
  ) then
    raise exception 'El usuario ya participa en la actividad' using errcode = 'CDE01';
  end if;

  insert into public.calendar_activity_participants (activity_id, user_id, participant_role, response_status, added_by)
  values (p_activity_id, p_user_id, p_participant_role, 'pending', v_uid)
  returning * into v_participant;

  insert into public.notifications (user_id, project_id, notification_type, title, body)
  values (p_user_id, v_activity.project_id, 'calendar_invitation', 'Invitación de calendario',
          format('%s · %s', v_activity.title,
                 to_char(v_activity.starts_at at time zone 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI')));
  return v_participant;
end;
$$;

-- Cada participante responde por sí mismo a la invitación.
create function app.respond_calendar_activity(p_activity_id uuid, p_response text)
returns public.calendar_activity_participants
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_participant public.calendar_activity_participants;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_response not in ('accepted', 'declined', 'tentative') then
    raise exception 'Respuesta inválida' using errcode = 'CDE01';
  end if;
  if not app.can_read_calendar_activity(p_activity_id) then
    raise exception 'La actividad no existe' using errcode = 'CDE04';
  end if;
  update public.calendar_activity_participants
  set response_status = p_response
  where activity_id = p_activity_id and user_id = v_uid
  returning * into v_participant;
  if v_participant.id is null then
    raise exception 'No figuras como participante de esta actividad' using errcode = '42501';
  end if;
  return v_participant;
end;
$$;

-- Huecos libres en días laborables (hora de Santo Domingo) para el supervisor/expediente/departamento.
create function app.find_calendar_slots(
  p_duration_minutes integer,
  p_start_date date,
  p_project_id uuid default null,
  p_supervisor_id uuid default null,
  p_department_id uuid default null,
  p_limit integer default 5,
  p_day_start time default '08:00',
  p_day_end time default '17:00',
  p_days integer default 14
) returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = public, app, internal
as $$
#variable_conflict use_column
begin
  if app.current_user_id() is null or not app.is_calendar_staff() then
    raise exception 'Solo el personal de los departamentos puede buscar huecos' using errcode = '42501';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 15 and 600 then
    raise exception 'La duración debe estar entre 15 y 600 minutos' using errcode = 'CDE01';
  end if;
  if p_start_date is null or p_day_end <= p_day_start
     or p_day_end - p_day_start < make_interval(mins => p_duration_minutes) then
    raise exception 'La franja horaria no admite esa duración' using errcode = 'CDE01';
  end if;
  if p_project_id is not null and not (app.is_admin() or app.can_see_internal(p_project_id)) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if p_department_id is not null and not app.in_calendar_department(p_department_id) then
    raise exception 'No perteneces a ese departamento' using errcode = '42501';
  end if;

  return query
  with candidate_days as (
    select day::date as work_day
    from generate_series(p_start_date::timestamp,
                         (p_start_date + greatest(1, least(coalesce(p_days, 14), 60)) - 1)::timestamp,
                         interval '1 day') day
    where extract(isodow from day) between 1 and 5
  ), candidates as (
    select (slot at time zone 'America/Santo_Domingo') as candidate_start
    from candidate_days
    cross join lateral generate_series(
      candidate_days.work_day + p_day_start,
      candidate_days.work_day + p_day_end - make_interval(mins => p_duration_minutes),
      interval '30 minutes'
    ) slot
  )
  select c.candidate_start, c.candidate_start + make_interval(mins => p_duration_minutes)
  from candidates c
  where not exists (
    select 1 from public.calendar_activities ca
    where ca.status in ('scheduled', 'in_progress', 'rescheduled')
      and tstzrange(ca.starts_at, ca.ends_at, '[)')
          && tstzrange(c.candidate_start, c.candidate_start + make_interval(mins => p_duration_minutes), '[)')
      and (
        (p_supervisor_id is not null and ca.supervisor_id = p_supervisor_id)
        or (p_project_id is not null and ca.project_id = p_project_id)
        or (p_department_id is not null and ca.department_id = p_department_id and ca.activity_type = 'directorio')
      )
  )
  order by c.candidate_start
  limit greatest(1, least(coalesce(p_limit, 5), 20));
end;
$$;

-- Personal que puede supervisar actividades (para el selector de la UI).
create function app.list_calendar_supervisors(p_department_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, app
as $$
begin
  if app.current_user_id() is null or not app.is_calendar_staff() then
    raise exception 'Solo el personal de los departamentos puede ver la agenda de supervisores' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(s) order by s.display_name, s.role_key)
    from (
      select distinct p.id, p.display_name, p.email, ur.department_id, d.name as department_name, ur.role_key
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.id and ur.is_active
      left join public.departments d on d.id = ur.department_id
      where p.status = 'active'
        and (ur.role_key = 'admin_general' or ur.role_key = any (app.calendar_staff_roles()))
        and (p_department_id is null or ur.department_id = p_department_id)
    ) s
  ), '[]'::jsonb);
end;
$$;

-- Control de Obras del expediente designa al supervisor principal (revoca el anterior).
create function app.assign_project_supervisor(p_project_id uuid, p_supervisor_id uuid, p_notes text default null)
returns public.project_supervisor_assignments
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_current public.project_supervisor_assignments;
  v_assignment public.project_supervisor_assignments;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id)
     or not (app.can_access_project(p_project_id) or app.can_read_inventory()) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras del expediente puede asignar supervisor' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = p_supervisor_id and ur.role_key = 'control_obras' and ur.is_active and p.status = 'active'
  ) or not exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_supervisor_id
      and pm.membership_role = 'control_obras' and pm.status = 'active'
  ) then
    raise exception 'El supervisor debe ser Control de Obras activo y miembro del expediente' using errcode = 'CDE01';
  end if;

  select * into v_current from public.project_supervisor_assignments
  where project_id = p_project_id and status = 'active' for update;
  if v_current.supervisor_id = p_supervisor_id then
    raise exception 'Ese usuario ya es el supervisor del expediente' using errcode = 'CDE01';
  end if;
  if v_current.id is not null then
    update public.project_supervisor_assignments
    set status = 'revoked', revoked_at = now(), revoked_by = v_uid
    where id = v_current.id;
  end if;

  insert into public.project_supervisor_assignments (project_id, supervisor_id, assigned_by, status, notes)
  values (p_project_id, p_supervisor_id, v_uid, 'active', nullif(btrim(p_notes), ''))
  returning * into v_assignment;

  if p_supervisor_id <> v_uid then
    insert into public.notifications (user_id, project_id, notification_type, title, body)
    values (p_supervisor_id, p_project_id, 'supervisor_assignment', 'Expediente asignado para supervisión',
            'Has sido designado supervisor principal del expediente.');
  end if;
  perform internal.record_event(p_project_id, 'supervisor_assigned', null, null, 'project_supervisor_assignment',
    v_assignment.id, nullif(btrim(p_notes), ''),
    jsonb_build_object('supervisor_id', p_supervisor_id, 'previous_supervisor_id', v_current.supervisor_id), false);
  return v_assignment;
end;
$$;

-- -----------------------------------------------------------------------------
-- Amonestaciones
-- -----------------------------------------------------------------------------

create function app.can_read_enforcement_action(p_action public.project_enforcement_actions) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_control(p_action.project_id)
      or app.can_govern()
      or (p_action.recipient_id = app.current_user_id() and p_action.status <> 'draft')
$$;

create function app.create_enforcement_action(
  p_project_id uuid,
  p_action_type text,
  p_title text,
  p_description text,
  p_recipient_id uuid,
  p_activity_id uuid default null,
  p_incident_id uuid default null,
  p_due_at timestamptz default null
) returns public.project_enforcement_actions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_action public.project_enforcement_actions;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id)
     or not (app.can_access_project(p_project_id) or app.can_read_inventory()) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras del expediente puede emitir amonestaciones' using errcode = '42501';
  end if;
  if p_action_type not in ('amonestacion', 'sancion') then
    raise exception 'Tipo de amonestación inválido' using errcode = 'CDE01';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) < 3 or nullif(btrim(p_description), '') is null then
    raise exception 'Título y descripción son obligatorios' using errcode = 'CDE01';
  end if;
  if p_recipient_id = v_uid or not exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_recipient_id and pm.status = 'active'
      and pm.membership_role in ('arquitecto', 'contratista')
  ) then
    raise exception 'El destinatario debe ser el arquitecto o el contratista activo del expediente' using errcode = 'CDE01';
  end if;
  if p_activity_id is not null and not exists (
    select 1 from public.calendar_activities ca where ca.id = p_activity_id and ca.project_id = p_project_id
  ) then
    raise exception 'La actividad no pertenece al expediente' using errcode = 'CDE01';
  end if;
  if p_incident_id is not null and not exists (
    select 1 from public.incidents i where i.id = p_incident_id and i.project_id = p_project_id
  ) then
    raise exception 'La incidencia no pertenece al expediente' using errcode = 'CDE01';
  end if;

  insert into public.project_enforcement_actions (
    project_id, activity_id, incident_id, action_type, status, title, description,
    recipient_id, created_by, due_at
  ) values (
    p_project_id, p_activity_id, p_incident_id, p_action_type, 'draft', btrim(p_title), btrim(p_description),
    p_recipient_id, v_uid, p_due_at
  ) returning * into v_action;
  return v_action;
end;
$$;

-- Ciclo: draft -> issued -> responded -> resolved; cancelable mientras no esté resuelta.
create function app.set_enforcement_status(p_action_id uuid, p_status text, p_note text default null)
returns public.project_enforcement_actions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_action public.project_enforcement_actions;
  v_note text := nullif(btrim(p_note), '');
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_action from public.project_enforcement_actions where id = p_action_id for update;
  if v_action.id is null or not app.can_read_enforcement_action(v_action) then
    raise exception 'La amonestación no existe' using errcode = 'CDE04';
  end if;

  if p_status = 'responded' then
    if v_action.recipient_id <> v_uid then
      raise exception 'Solo el destinatario puede responder' using errcode = '42501';
    end if;
    if v_action.status <> 'issued' then
      raise exception 'Solo se responde una amonestación emitida' using errcode = 'CDE01';
    end if;
    if v_note is null then
      raise exception 'La respuesta es obligatoria' using errcode = 'CDE01';
    end if;
    update public.project_enforcement_actions
    set status = 'responded', response = v_note, responded_at = now()
    where id = p_action_id returning * into v_action;

    insert into public.notifications (user_id, project_id, notification_type, title, body)
    select distinct pm.user_id, v_action.project_id, 'enforcement_action', 'Respuesta a amonestación', v_action.title
    from public.project_members pm
    where pm.project_id = v_action.project_id and pm.status = 'active' and pm.membership_role = 'control_obras';
  elsif p_status in ('issued', 'resolved', 'cancelled') then
    if not app.is_control(v_action.project_id) then
      raise exception 'Solo Control de Obras del expediente gestiona amonestaciones' using errcode = '42501';
    end if;
    if (p_status = 'issued' and v_action.status <> 'draft')
       or (p_status = 'resolved' and v_action.status not in ('issued', 'responded'))
       or (p_status = 'cancelled' and v_action.status not in ('draft', 'issued', 'responded')) then
      raise exception 'Transición de estado no permitida (% -> %)', v_action.status, p_status using errcode = 'CDE01';
    end if;
    if p_status = 'resolved' and v_note is null then
      raise exception 'La resolución es obligatoria' using errcode = 'CDE01';
    end if;
    update public.project_enforcement_actions
    set status = p_status,
        issued_by = case when p_status = 'issued' then v_uid else issued_by end,
        issued_at = case when p_status = 'issued' then now() else issued_at end,
        resolved_by = case when p_status in ('resolved', 'cancelled') then v_uid else resolved_by end,
        resolved_at = case when p_status in ('resolved', 'cancelled') then now() else resolved_at end,
        resolution = case when p_status in ('resolved', 'cancelled') then coalesce(v_note, resolution) else resolution end
    where id = p_action_id returning * into v_action;

    if p_status in ('issued', 'resolved') then
      insert into public.notifications (user_id, project_id, notification_type, title, body)
      values (v_action.recipient_id, v_action.project_id, 'enforcement_action',
              case when p_status = 'issued' then 'Amonestación emitida' else 'Amonestación resuelta' end,
              v_action.title);
    end if;
  else
    raise exception 'Estado de amonestación inválido' using errcode = 'CDE01';
  end if;

  perform internal.record_event(v_action.project_id, 'enforcement_action_' || p_status, null, p_status,
    'project_enforcement_action', v_action.id, v_action.title,
    jsonb_build_object('action_type', v_action.action_type, 'recipient_id', v_action.recipient_id), false);
  return v_action;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS: lectura filtrada; ninguna escritura directa (todo por funciones app.*)
-- -----------------------------------------------------------------------------

alter table public.calendar_activities enable row level security;
alter table public.calendar_activity_participants enable row level security;
alter table public.project_supervisor_assignments enable row level security;
alter table public.project_enforcement_actions enable row level security;

create policy calendar_activities_read on public.calendar_activities for select to cde_app
  using (app.can_read_calendar_activity(id));

create policy calendar_participants_read on public.calendar_activity_participants for select to cde_app
  using (app.can_read_calendar_activity(activity_id));

create policy project_supervisors_read on public.project_supervisor_assignments for select to cde_app
  using (app.can_access_project(project_id) or app.can_read_inventory());

create policy enforcement_read on public.project_enforcement_actions for select to cde_app
  using (app.can_read_enforcement_action(project_enforcement_actions));

revoke all on public.calendar_activities, public.calendar_activity_participants,
  public.project_supervisor_assignments, public.project_enforcement_actions from cde_app;
grant select on public.calendar_activities, public.calendar_activity_participants,
  public.project_supervisor_assignments, public.project_enforcement_actions to cde_app;
