-- =============================================================================
-- Costasur CDE - correcciones de permisos (0010)            *** SENSIBLE ***
--
-- Fallos destapados por la matriz de acceso (db/tests/access.*) y las pruebas de
-- borde de funciones (db/tests/functions.test.mjs). No se edita 0001: todo se
-- corrige aqui, de forma aditiva.
--
--   1. Una persona suspendida o pendiente seguia operando: has_role() miraba el
--      estado del perfil, pero las membresias de proyecto no. Ahora la identidad
--      solo cuenta si el perfil esta activo: app.current_user_id() devuelve null
--      para perfiles suspendidos, pendientes o inexistentes.
--   2. La columna profiles.password_hash era legible por cualquiera que viera el
--      perfil (y la devolvia app.me()). Se elimina: las credenciales de la
--      autenticacion real iran en una tabla sin acceso para cde_app.
--   3. Gobernanza podia concederse a si misma (o a cualquiera) el rol
--      admin_general, o retirarselo al administrador / suspenderlo. Ahora solo el
--      Administrador General gestiona ese rol y el estado de quien lo tiene.
--   4. El propietario recibia notificaciones de cada revision interna
--      ("revision ... devuelta para correccion"), contra PRD 7.1. Ya no.
--   5. public.schema_migrations (tabla de control, sin RLS) era legible por cde_app.
--   6. Integridad de archivos: storage_path sin ".." y sha256 hexadecimal.
--   7. app.create_project dejaba a CUALQUIER persona abrir un expediente sobre un
--      activo sin titular (owner_user_id null) y quedar como su propietario: la
--      comparacion con null no disparaba el gate. Misma firma; solo cambia esa linea.
-- =============================================================================

-- 1. Identidad solo para perfiles activos -------------------------------------
-- SECURITY DEFINER: lee profiles sin pasar por su propia politica RLS (evita recursion).
create or replace function app.current_user_id() returns uuid
language sql stable security definer set search_path = public, app
as $$
  select p.id
  from public.profiles p
  where p.id = nullif(current_setting('app.user_id', true), '')::uuid
    and p.status = 'active'
$$;

-- 2. Sin hashes de contrasena en una tabla legible por la API -----------------
alter table public.profiles drop column if exists password_hash;

-- 3. El rol admin_general solo lo gestiona el Administrador General ------------
create or replace function app.can_manage_role(p_role_key text) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or (app.is_governance() and p_role_key <> 'admin_general')
$$;

drop policy if exists user_roles_insert on public.user_roles;
drop policy if exists user_roles_update on public.user_roles;

create policy user_roles_insert on public.user_roles for insert to cde_app
  with check (app.can_manage_role(role_key));
create policy user_roles_update on public.user_roles for update to cde_app
  using (app.can_manage_role(role_key))
  with check (app.can_manage_role(role_key));

create or replace function internal.profiles_guard() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if (new.status is distinct from old.status or new.email is distinct from old.email)
     and app.current_user_id() is not null then
    if not app.can_govern() then
      raise exception 'Solo Gobernanza o Administración pueden cambiar el estado o el correo de un perfil'
        using errcode = '42501';
    end if;
    if not app.is_admin() and exists (
      select 1 from public.user_roles ur
      where ur.user_id = old.id and ur.role_key = 'admin_general' and ur.is_active
    ) then
      raise exception 'Solo el Administrador General puede cambiar el estado de otro administrador'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- 4. Las revisiones son internas: no se notifican al propietario ---------------
create or replace function internal.reviews_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_label text := case new.decision
    when 'aprobado' then 'aprobada'
    when 'rechazado' then 'rechazada'
    when 'devuelto' then 'devuelta para corrección'
    when 'comentado' then 'comentada'
    else 'pendiente'
  end;
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.project_id, 'review_decision', 'Actualización de revisión documental',
         format('Una revisión de la etapa %s fue %s.', new.workflow_stage, v_label)
  from public.project_members pm
  where pm.project_id = new.project_id
    and pm.status = 'active'
    and pm.membership_role <> 'propietario'
    and pm.user_id <> new.reviewer_id;
  return new;
end;
$$;

-- 5. Tabla de control de migraciones fuera del alcance de la API ---------------
revoke all on public.schema_migrations from cde_app;

-- 6. Integridad de archivos (no es un permiso, pero protege el disco) ------------
-- Las funciones solo comprobaban el prefijo <project>/<document>/, de modo que una ruta
-- como "<project>/<document>/../../otra" pasaba. Ahora la ruta debe ser exactamente
-- <project>/<document>/<version>_<nombre>, sin "..", sin barras invertidas, y el sha256
-- debe ser hexadecimal de 64 caracteres.
alter table public.document_versions
  add constraint document_versions_storage_path_shape check (
    storage_path ~ '^[^/\\]+/[^/\\]+/[^/\\]+$'
    and split_part(storage_path, '/', 3) like id::text || '\_%'
    and storage_path !~ '(^|/)\.\.?(/|$)'
  ),
  add constraint document_versions_checksum_hex check (checksum_sha256 ~ '^[0-9a-f]{64}$');

-- 7. Abrir expediente solo sobre un activo propio (tambien si no tiene titular) ------
create or replace function app.create_project(
  p_property_id uuid,
  p_project_code text,
  p_title text,
  p_project_type text,
  p_architect_email text
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_property public.properties;
  v_architect uuid;
  v_project public.projects;
  v_code text := nullif(trim(p_project_code), '');
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;

  select * into v_property from public.properties where id = p_property_id;
  if v_property.id is null then
    raise exception 'El activo no existe' using errcode = 'CDE04';
  end if;
  if v_property.status = 'archived' then
    raise exception 'El activo está archivado' using errcode = 'CDE01';
  end if;
  -- coalesce: con owner_user_id null la comparacion era null y el gate no saltaba.
  if not (coalesce(v_property.owner_user_id = v_uid, false) or app.is_admin()) then
    raise exception 'Solo el propietario del activo puede abrir un expediente' using errcode = '42501';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'El título del expediente es obligatorio' using errcode = 'CDE01';
  end if;

  select p.id into v_architect
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key = 'arquitecto'
  where lower(p.email) = lower(trim(p_architect_email)) and p.status = 'active'
  limit 1;
  if v_architect is null then
    raise exception 'El arquitecto indicado no es un arquitecto activo de Costasur' using errcode = 'CDE01';
  end if;

  if v_code is null then
    v_code := format('%s-%s-%s', v_property.property_code, to_char(now(), 'YYYY'),
                     lpad(nextval('internal.project_code_seq')::text, 4, '0'));
  end if;

  insert into public.projects (property_id, project_code, title, project_type, created_by)
  values (p_property_id, v_code, trim(p_title), p_project_type, v_uid)
  returning * into v_project;

  insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
  values (v_project.id, coalesce(v_property.owner_user_id, v_uid), 'propietario', 'active', v_uid, v_uid);
  insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
  values (v_project.id, v_architect, 'arquitecto', 'pending', v_uid);

  perform internal.record_event(v_project.id, 'project_created', null, v_project.phase, 'project', v_project.id,
    null, jsonb_build_object('property_id', p_property_id, 'architect_id', v_architect), true);
  return v_project;
end;
$$;
