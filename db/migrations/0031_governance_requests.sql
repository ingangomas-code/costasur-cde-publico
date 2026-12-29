-- =============================================================================
-- 0031 - Solicitudes de gobernanza: alta de usuario, asignación de rol y
--        transferencia de titularidad de un activo.
--
-- Porta y rediseña la migración 036 del MVP anterior:
--   * Las crea el personal autorizado y las resuelve Gobernanza/Administración,
--     nunca quien las pidió (separación de funciones).
--   * Conceder admin_general o gobernanza solo lo aprueba el Administrador General.
--   * Transferir la titularidad cambia properties.owner_user_id (el trigger del activo
--     lo deja en su historial) y pasa la membresía «propietario» de los expedientes
--     abiertos del activo al nuevo titular; los expedientes archivados conservan su historia.
--   * cde_app solo lee (RLS); todo cambio pasa por funciones app.*. Nada se borra.
-- =============================================================================

create table public.governance_requests (
  id uuid primary key default gen_random_uuid(),
  request_type text not null check (request_type in ('new_user', 'role_assignment', 'ownership_transfer')),
  status text not null default 'submitted' check (status in (
    'submitted', 'in_review', 'approved', 'rejected', 'cancelled'
  )),
  requested_by uuid not null references public.profiles (id) on delete restrict,
  target_user_id uuid references public.profiles (id) on delete restrict,
  target_email text,
  target_display_name text,
  target_role text check (target_role is null or target_role in (
    'admin_general', 'gobernanza', 'propietario', 'arquitecto', 'contratista',
    'revision_tecnica', 'control_obras', 'legal', 'electrica', 'hidrosanitaria',
    'paisajismo', 'mensura', 'seguridad'
  )),
  department_id uuid references public.departments (id) on delete restrict,
  project_id uuid references public.projects (id) on delete restrict,
  property_id uuid references public.properties (id) on delete restrict,
  previous_owner_id uuid references public.profiles (id) on delete restrict,
  notes text,
  decision_note text,
  reviewed_by uuid references public.profiles (id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint governance_requests_new_user_shape check (
    request_type <> 'new_user' or (target_email is not null and target_display_name is not null)
  ),
  constraint governance_requests_role_shape check (
    request_type <> 'role_assignment' or (target_user_id is not null and target_role is not null)
  ),
  constraint governance_requests_transfer_shape check (
    request_type <> 'ownership_transfer' or (target_user_id is not null and property_id is not null)
  )
);
create index governance_requests_status_idx on public.governance_requests (status, created_at desc);
create index governance_requests_requested_by_idx on public.governance_requests (requested_by);
create index governance_requests_target_idx on public.governance_requests (target_user_id);
create index governance_requests_department_idx on public.governance_requests (department_id);
create index governance_requests_project_idx on public.governance_requests (project_id);
create index governance_requests_property_idx on public.governance_requests (property_id);
create index governance_requests_previous_owner_idx on public.governance_requests (previous_owner_id);
create index governance_requests_reviewed_by_idx on public.governance_requests (reviewed_by);
-- Una sola solicitud abierta por activo (transferencia) y por correo (alta).
create unique index governance_requests_open_transfer_key on public.governance_requests (property_id)
  where request_type = 'ownership_transfer' and status in ('submitted', 'in_review');
create unique index governance_requests_open_new_user_key on public.governance_requests (lower(target_email))
  where request_type = 'new_user' and status in ('submitted', 'in_review');

create trigger governance_requests_updated before update on public.governance_requests
  for each row execute function internal.set_updated_at();
create trigger audit_governance_requests after insert or update on public.governance_requests
  for each row execute function internal.audit_governance();

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- Quién puede pedir cada tipo de solicitud.
create function app.can_request_governance(p_request_type text) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select case
    when app.can_govern() or app.has_role('legal') then true
    when p_request_type in ('new_user', 'role_assignment') then
      app.has_role('control_obras') or app.has_role('revision_tecnica') or app.has_role('arquitecto')
    else false
  end
$$;

create function internal.notify_governors(p_title text, p_body text) returns void
language sql security definer set search_path = public, app, internal
as $$
  insert into public.notifications (user_id, notification_type, title, body)
  select distinct ur.user_id, 'governance_request', p_title, p_body
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where ur.is_active and ur.role_key in ('admin_general', 'gobernanza')
    and ur.user_id is distinct from app.current_user_id()
$$;

create function internal.request_label(p_request_type text) returns text
language sql immutable
as $$
  select case p_request_type
    when 'new_user' then 'alta de usuario'
    when 'role_assignment' then 'asignación de rol'
    when 'ownership_transfer' then 'transferencia de titularidad'
    else p_request_type
  end
$$;

-- -----------------------------------------------------------------------------
-- Comandos
-- -----------------------------------------------------------------------------

create function app.create_governance_request(
  p_request_type text,
  p_target_user_id uuid default null,
  p_target_email text default null,
  p_target_display_name text default null,
  p_target_role text default null,
  p_department_id uuid default null,
  p_property_id uuid default null,
  p_project_id uuid default null,
  p_notes text default null
) returns public.governance_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_email text := lower(nullif(btrim(p_target_email), ''));
  v_name text := nullif(btrim(p_target_display_name), '');
  v_property public.properties;
  v_request public.governance_requests;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_request_type not in ('new_user', 'role_assignment', 'ownership_transfer') then
    raise exception 'Tipo de solicitud inválido' using errcode = 'CDE01';
  end if;
  if not app.can_request_governance(p_request_type) then
    raise exception 'No puedes crear solicitudes de %', internal.request_label(p_request_type) using errcode = '42501';
  end if;
  if p_department_id is not null and not exists (select 1 from public.departments where id = p_department_id) then
    raise exception 'El departamento no existe' using errcode = 'CDE04';
  end if;
  if p_project_id is not null and not exists (select 1 from public.projects where id = p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;

  if p_request_type = 'new_user' then
    if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'El correo del nuevo usuario no es válido' using errcode = 'CDE01';
    end if;
    if v_name is null then
      raise exception 'El nombre del nuevo usuario es obligatorio' using errcode = 'CDE01';
    end if;
    if exists (select 1 from public.profiles where lower(email) = v_email) then
      raise exception 'Ya existe un usuario con ese correo' using errcode = 'CDE01';
    end if;
    if exists (
      select 1 from public.governance_requests
      where request_type = 'new_user' and lower(target_email) = v_email and status in ('submitted', 'in_review')
    ) then
      raise exception 'Ya hay una solicitud de alta abierta para ese correo' using errcode = 'CDE01';
    end if;

  elsif p_request_type = 'role_assignment' then
    if p_target_user_id is null or not exists (select 1 from public.profiles where id = p_target_user_id) then
      raise exception 'El usuario no existe' using errcode = 'CDE04';
    end if;
    if p_target_role is null then
      raise exception 'El rol solicitado es obligatorio' using errcode = 'CDE01';
    end if;
    if exists (
      select 1 from public.user_roles
      where user_id = p_target_user_id and role_key = p_target_role and is_active
        and department_id is not distinct from p_department_id
    ) then
      raise exception 'El usuario ya tiene ese rol activo' using errcode = 'CDE01';
    end if;

  else -- ownership_transfer
    select * into v_property from public.properties where id = p_property_id;
    if v_property.id is null then
      raise exception 'El activo no existe' using errcode = 'CDE04';
    end if;
    if v_property.status = 'archived' then
      raise exception 'El activo está archivado' using errcode = 'CDE01';
    end if;
    if not exists (
      select 1 from public.user_roles ur
      join public.profiles p on p.id = ur.user_id
      where ur.user_id = p_target_user_id and ur.role_key = 'propietario' and ur.is_active and p.status = 'active'
    ) then
      raise exception 'El nuevo titular debe ser un usuario activo con rol propietario' using errcode = 'CDE01';
    end if;
    if v_property.owner_user_id = p_target_user_id then
      raise exception 'Ese usuario ya es el titular del activo' using errcode = 'CDE01';
    end if;
    if exists (
      select 1 from public.governance_requests
      where request_type = 'ownership_transfer' and property_id = p_property_id and status in ('submitted', 'in_review')
    ) then
      raise exception 'Ya hay una transferencia abierta para este activo' using errcode = 'CDE01';
    end if;
  end if;

  insert into public.governance_requests (
    request_type, requested_by, target_user_id, target_email, target_display_name, target_role,
    department_id, project_id, property_id, notes
  ) values (
    p_request_type, v_uid,
    case when p_request_type = 'new_user' then null else p_target_user_id end,
    case when p_request_type = 'new_user' then v_email end,
    case when p_request_type = 'new_user' then v_name end,
    case when p_request_type = 'ownership_transfer' then null else p_target_role end,
    p_department_id, p_project_id,
    case when p_request_type = 'ownership_transfer' then p_property_id end,
    nullif(btrim(p_notes), '')
  ) returning * into v_request;

  perform internal.notify_governors('Nueva solicitud de gobernanza',
    format('Solicitud de %s pendiente de resolución.', internal.request_label(p_request_type)));
  return v_request;
end;
$$;

-- Transferencia de titularidad: activo, historial y membresías de los expedientes abiertos.
create function internal.apply_ownership_transfer(p_request public.governance_requests) returns uuid
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_property public.properties;
  v_project record;
begin
  select * into v_property from public.properties where id = p_request.property_id for update;
  if v_property.id is null then
    raise exception 'El activo no existe' using errcode = 'CDE04';
  end if;
  if v_property.status = 'archived' then
    raise exception 'El activo está archivado' using errcode = 'CDE01';
  end if;
  if not exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = p_request.target_user_id and ur.role_key = 'propietario' and ur.is_active and p.status = 'active'
  ) then
    raise exception 'El nuevo titular ya no es un propietario activo' using errcode = 'CDE01';
  end if;
  if v_property.owner_user_id = p_request.target_user_id then
    raise exception 'Ese usuario ya es el titular del activo' using errcode = 'CDE01';
  end if;

  -- El trigger properties_history registra el cambio como 'ownership_change' (valor anterior/nuevo).
  update public.properties set owner_user_id = p_request.target_user_id where id = v_property.id;

  insert into public.property_events (property_id, actor_id, event_type, changes, comment)
  values (
    v_property.id, v_uid, 'ownership_transfer_approved',
    jsonb_build_object('governance_request_id', p_request.id,
                       'previous_owner_id', v_property.owner_user_id,
                       'new_owner_id', p_request.target_user_id),
    p_request.decision_note
  );

  -- Expedientes abiertos del activo: el titular anterior deja de ser «propietario» y entra el nuevo.
  for v_project in
    select pr.id from public.projects pr
    where pr.property_id = v_property.id and pr.phase <> 'archivo' and pr.cde_status <> 'archive'
  loop
    if v_property.owner_user_id is not null then
      update public.project_members
      set status = 'revoked'
      where project_id = v_project.id and user_id = v_property.owner_user_id
        and membership_role = 'propietario' and status <> 'revoked';
    end if;
    insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
    values (v_project.id, p_request.target_user_id, 'propietario', 'active', v_uid, v_uid)
    on conflict (project_id, user_id, membership_role, department_id)
    do update set status = 'active', approved_by = excluded.approved_by;

    perform internal.record_event(v_project.id, 'ownership_transferred', null, null, 'property', v_property.id,
      p_request.decision_note,
      jsonb_build_object('governance_request_id', p_request.id,
                         'previous_owner_id', v_property.owner_user_id,
                         'new_owner_id', p_request.target_user_id),
      true);
  end loop;
  return v_property.owner_user_id;
end;
$$;

create function app.resolve_governance_request(
  p_request_id uuid,
  p_status text,
  p_decision_note text default null
) returns public.governance_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_note text := nullif(btrim(p_decision_note), '');
  v_request public.governance_requests;
  v_target uuid;
  v_previous_owner uuid;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_request from public.governance_requests where id = p_request_id for update;
  if v_request.id is null
     or not (app.can_govern() or v_request.requested_by = v_uid or v_request.target_user_id = v_uid) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not app.can_govern() then
    raise exception 'Solo Gobernanza o Administración resuelven solicitudes' using errcode = '42501';
  end if;
  if p_status not in ('in_review', 'approved', 'rejected') then
    raise exception 'Estado de resolución inválido' using errcode = 'CDE01';
  end if;
  if v_request.status not in ('submitted', 'in_review') then
    raise exception 'La solicitud ya está cerrada' using errcode = 'CDE01';
  end if;
  if p_status = 'in_review' and v_request.status = 'in_review' then
    raise exception 'La solicitud ya está en revisión' using errcode = 'CDE01';
  end if;
  if p_status in ('approved', 'rejected') and v_request.requested_by = v_uid then
    raise exception 'No puedes resolver una solicitud creada por ti' using errcode = 'CDE01';
  end if;
  if p_status = 'rejected' and v_note is null then
    raise exception 'Indica el motivo del rechazo' using errcode = 'CDE01';
  end if;
  if p_status = 'approved' and v_request.target_role in ('admin_general', 'gobernanza') and not app.is_admin() then
    raise exception 'Solo el Administrador General concede roles de administración o gobernanza' using errcode = '42501';
  end if;

  v_target := v_request.target_user_id;
  v_request.decision_note := v_note;

  if p_status = 'approved' then
    if v_request.request_type = 'new_user' then
      if exists (select 1 from public.profiles where lower(email) = lower(v_request.target_email)) then
        raise exception 'Ya existe un usuario con ese correo' using errcode = 'CDE01';
      end if;
      insert into public.profiles (email, display_name, status, is_demo)
      values (lower(v_request.target_email), v_request.target_display_name, 'active', false)
      returning id into v_target;
      if v_request.target_role is not null then
        insert into public.user_roles (user_id, role_key, department_id, is_active, granted_by)
        values (v_target, v_request.target_role, v_request.department_id, true, v_uid);
      end if;

    elsif v_request.request_type = 'role_assignment' then
      insert into public.user_roles (user_id, role_key, department_id, is_active, granted_by)
      values (v_target, v_request.target_role, v_request.department_id, true, v_uid)
      on conflict (user_id, role_key, department_id)
      do update set is_active = true, granted_by = excluded.granted_by, granted_at = now();

    else
      v_previous_owner := internal.apply_ownership_transfer(v_request);
    end if;
  end if;

  update public.governance_requests
  set status = p_status,
      decision_note = coalesce(v_note, decision_note),
      reviewed_by = v_uid,
      reviewed_at = now(),
      target_user_id = v_target,
      previous_owner_id = coalesce(v_previous_owner, previous_owner_id)
  where id = p_request_id
  returning * into v_request;

  if p_status in ('approved', 'rejected') then
    insert into public.notifications (user_id, notification_type, title, body)
    select distinct r.user_id, 'governance_request',
           case when p_status = 'approved' then 'Solicitud aprobada' else 'Solicitud rechazada' end,
           format('La solicitud de %s fue %s.', internal.request_label(v_request.request_type),
                  case when p_status = 'approved' then 'aprobada' else 'rechazada' end)
    from (select v_request.requested_by as user_id union select v_target) r
    where r.user_id is not null and r.user_id <> v_uid;
  end if;
  return v_request;
end;
$$;

-- Quien la pidió puede retirarla mientras siga abierta.
create function app.cancel_governance_request(p_request_id uuid, p_note text default null)
returns public.governance_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_request public.governance_requests;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_request from public.governance_requests where id = p_request_id for update;
  if v_request.id is null
     or not (app.can_govern() or v_request.requested_by = v_uid or v_request.target_user_id = v_uid) then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if v_request.requested_by <> v_uid then
    raise exception 'Solo quien creó la solicitud puede retirarla' using errcode = '42501';
  end if;
  if v_request.status not in ('submitted', 'in_review') then
    raise exception 'La solicitud ya está cerrada' using errcode = 'CDE01';
  end if;
  update public.governance_requests
  set status = 'cancelled', decision_note = coalesce(nullif(btrim(p_note), ''), decision_note)
  where id = p_request_id
  returning * into v_request;
  return v_request;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------

alter table public.governance_requests enable row level security;

create policy governance_requests_read on public.governance_requests for select to cde_app
  using (
    app.can_govern()
    or requested_by = (select app.current_user_id())
    or target_user_id = (select app.current_user_id())
  );

revoke all on public.governance_requests from cde_app;
grant select on public.governance_requests to cde_app;
