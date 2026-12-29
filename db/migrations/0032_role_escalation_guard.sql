-- =============================================================================
-- 0032 - Guardia de roles de administración (SENSIBLE)
--
-- La política base user_roles_insert/update permite a Gobernanza asignar cualquier rol,
-- incluido admin_general: Gobernanza podría ascenderse a sí misma. Esta guardia, coherente
-- con app.resolve_governance_request (0031), exige que:
--   * solo el Administrador General conceda, active o desactive admin_general o gobernanza;
--   * un rol ya concedido no cambie de usuario ni de clave (se desactiva y se concede otro);
--   * nunca se desactive el último Administrador General activo.
-- Las migraciones y el seed (sin app.user_id) no se ven afectados.
-- =============================================================================

create function internal.user_roles_guard() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if app.current_user_id() is null then
    return new;
  end if;

  if tg_op = 'UPDATE'
     and (new.user_id is distinct from old.user_id or new.role_key is distinct from old.role_key) then
    raise exception 'Un rol concedido no cambia de usuario ni de clave: desactívalo y concede uno nuevo'
      using errcode = 'CDE01';
  end if;

  if new.role_key in ('admin_general', 'gobernanza') and not app.is_admin() then
    raise exception 'Solo el Administrador General gestiona los roles de administración y gobernanza'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and old.role_key = 'admin_general' and old.is_active and not new.is_active
     and not exists (
       select 1 from public.user_roles ur
       join public.profiles p on p.id = ur.user_id and p.status = 'active'
       where ur.role_key = 'admin_general' and ur.is_active and ur.id <> old.id
     ) then
    raise exception 'No se puede desactivar al último Administrador General activo' using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger user_roles_guard before insert or update on public.user_roles
  for each row execute function internal.user_roles_guard();

-- El mismo criterio para el estado del perfil: suspender a un Administrador General
-- es cosa de otro Administrador General, y nunca al último activo.
create function internal.profiles_admin_guard() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if app.current_user_id() is null or new.status is not distinct from old.status or old.status <> 'active' then
    return new;
  end if;
  if exists (
    select 1 from public.user_roles ur
    where ur.user_id = new.id and ur.is_active and ur.role_key in ('admin_general', 'gobernanza')
  ) and not app.is_admin() then
    raise exception 'Solo el Administrador General cambia el estado de Administración o Gobernanza'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.user_roles ur where ur.user_id = new.id and ur.is_active and ur.role_key = 'admin_general'
  ) and not exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
    where ur.role_key = 'admin_general' and ur.is_active and ur.user_id <> new.id
  ) then
    raise exception 'No se puede suspender al último Administrador General activo' using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger profiles_admin_guard before update of status on public.profiles
  for each row execute function internal.profiles_admin_guard();
