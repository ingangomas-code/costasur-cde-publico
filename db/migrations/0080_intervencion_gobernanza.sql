-- ==================================================================================
-- 0080 - Solicitar la intervención de Gobernanza en un expediente
--
-- Las fichas de Arquitectura y de Control de Obras tenían «Solicitar intervención de
-- Gobernanza · Próximamente». Ahora es una solicitud de gobernanza más («intervention»):
-- la pide el personal de Costasur desde el expediente con el motivo; Gobernanza y
-- Administración reciben aviso con el código y la atienden o la rechazan con su nota.
-- No cambia nada del expediente por sí sola: deja constancia y la decisión.
-- ==================================================================================

alter table public.governance_requests drop constraint governance_requests_request_type_check;
alter table public.governance_requests add constraint governance_requests_request_type_check
  check (request_type in ('new_user', 'role_assignment', 'ownership_transfer', 'intervention'));
alter table public.governance_requests add constraint governance_requests_intervention_shape
  check (request_type <> 'intervention' or (project_id is not null and char_length(btrim(notes)) >= 10));

create or replace function internal.request_label(p_request_type text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_request_type
    when 'new_user' then 'alta de usuario'
    when 'role_assignment' then 'asignación de rol'
    when 'ownership_transfer' then 'transferencia de titularidad'
    when 'intervention' then 'intervención en un expediente'
    else p_request_type
  end
$function$;

create or replace function app.can_request_governance(p_request_type text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
  select case
    when app.can_govern() or app.has_role('legal') then true
    -- [0080] Cualquier departamento de Costasur puede pedir la intervención en un expediente.
    when p_request_type = 'intervention' then
      app.has_role('revision_tecnica') or app.has_role('control_obras') or app.has_role('electrica')
      or app.has_role('hidrosanitaria') or app.has_role('paisajismo') or app.has_role('mensura')
      or app.has_role('seguridad')
    when p_request_type in ('new_user', 'role_assignment') then
      app.has_role('control_obras') or app.has_role('revision_tecnica') or app.has_role('arquitecto')
    else false
  end
$function$;

create or replace function app.create_governance_request(p_request_type text, p_target_user_id uuid DEFAULT NULL::uuid, p_target_email text DEFAULT NULL::text, p_target_display_name text DEFAULT NULL::text, p_target_role text DEFAULT NULL::text, p_department_id uuid DEFAULT NULL::uuid, p_property_id uuid DEFAULT NULL::uuid, p_project_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS governance_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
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
  if p_request_type not in ('new_user', 'role_assignment', 'ownership_transfer', 'intervention') then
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

  elsif p_request_type = 'intervention' then
    -- [0080] Intervención de Gobernanza en un expediente: qué pasa y por qué.
    if p_project_id is null or not app.can_access_project(p_project_id) then
      raise exception 'El expediente no existe' using errcode = 'CDE04';
    end if;
    if char_length(coalesce(btrim(p_notes), '')) < 10 then
      raise exception 'Explique qué intervención necesita (al menos 10 caracteres)' using errcode = 'CDE01';
    end if;
    if exists (
      select 1 from public.governance_requests
      where request_type = 'intervention' and project_id = p_project_id and requested_by = v_uid
        and status in ('submitted', 'in_review')
    ) then
      raise exception 'Ya pidió una intervención en este expediente que sigue abierta' using errcode = 'CDE01';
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
    case when p_request_type = 'intervention' then
      format('%s: piden la intervención de Gobernanza. %s',
             (select project_code from public.projects where id = p_project_id), btrim(p_notes))
    else format('Solicitud de %s pendiente de resolución.', internal.request_label(p_request_type)) end);
  return v_request;
end;
$function$;

create or replace function app.resolve_governance_request(p_request_id uuid, p_status text, p_decision_note text DEFAULT NULL::text)
 RETURNS governance_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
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

    elsif v_request.request_type = 'intervention' then
      null; -- [0080] Atendida: la intervención la hace Gobernanza; aquí queda la decisión y su nota.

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
$function$;
