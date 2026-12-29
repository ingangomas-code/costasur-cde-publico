-- =============================================================================
-- 0053 · Tramitador (R1.4) y versión de la normativa del expediente (R1.5)
--
-- Tramitador = quien somete. No es un rol nuevo: es una marca en la membresía
-- (project_members.can_submit) de un arquitecto, un contratista o el propio propietario,
-- uno o dos por expediente. Cada uno entra con su propio perfil y el historial registra
-- quién sometió. Por defecto, el arquitecto del expediente.
-- Solo el tramitador sube y somete los paquetes de anteproyecto y planos técnicos.
--
-- Cada expediente guarda con qué versión del Manual se tramitó (la que prevalece al
-- abrirlo). Una versión nueva del Manual no cambia los expedientes anteriores.
-- =============================================================================

alter table public.project_members add column can_submit boolean not null default false;
alter table public.project_members add constraint project_members_submitter_role check (
  not can_submit or membership_role in ('arquitecto', 'contratista', 'propietario')
);

-- Por defecto tramita el arquitecto: el primero que entra al expediente queda marcado.
create function internal.default_submitter() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if new.membership_role = 'arquitecto' and new.status <> 'revoked'
     and not exists (
       select 1 from public.project_members pm
       where pm.project_id = new.project_id and pm.can_submit and pm.id <> new.id
     ) then
    new.can_submit := true;
  end if;
  return new;
end;
$$;
create trigger project_members_default_submitter before insert on public.project_members
  for each row execute function internal.default_submitter();

-- Expedientes existentes: su primer arquitecto pasa a ser el tramitador.
update public.project_members pm set can_submit = true
 where pm.membership_role = 'arquitecto' and pm.status <> 'revoked'
   and pm.id = (
     select first.id from public.project_members first
     where first.project_id = pm.project_id and first.membership_role = 'arquitecto'
       and first.status <> 'revoked'
     order by first.created_at, first.id limit 1
   );

create function app.is_project_submitter(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.can_submit
      and pm.status = 'active'
  )
$$;

-- El propietario (o Gobernanza/Administración) designa a uno o dos tramitadores entre
-- los miembros activos del expediente con rol arquitecto, contratista o propietario.
create function app.set_project_submitters(p_project_id uuid, p_user_ids uuid[])
returns setof public.project_members
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_count integer := coalesce(array_length(p_user_ids, 1), 0);
  v_valid integer;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'propietario') or app.can_govern()) then
    raise exception 'Solo el propietario designa quién somete el expediente' using errcode = '42501';
  end if;
  if v_count < 1 or v_count > 2
     or v_count <> cardinality(array(select distinct unnest(p_user_ids))) then
    raise exception 'Indica uno o dos tramitadores distintos' using errcode = '22023';
  end if;

  select count(distinct pm.user_id) into v_valid
  from public.project_members pm
  where pm.project_id = p_project_id
    and pm.user_id = any (p_user_ids)
    and pm.status = 'active'
    and pm.membership_role in ('arquitecto', 'contratista', 'propietario');
  if v_valid <> v_count then
    raise exception 'El tramitador debe ser el arquitecto, el contratista o el propietario activo del expediente'
      using errcode = 'CDE01';
  end if;

  update public.project_members set can_submit = false
   where project_id = p_project_id and can_submit and not (user_id = any (p_user_ids));
  update public.project_members set can_submit = true
   where project_id = p_project_id and user_id = any (p_user_ids) and status = 'active'
     and membership_role in ('arquitecto', 'contratista', 'propietario');

  perform internal.record_event(p_project_id, 'submitters_set', null, null, 'project', p_project_id,
    null, jsonb_build_object('user_ids', to_jsonb(p_user_ids)), true);

  return query select * from public.project_members
   where project_id = p_project_id and can_submit order by created_at, id;
end;
$$;

-- Versión de la normativa con la que se tramita el expediente (R1.5) ------------
alter table public.projects add column norm_version text;

create function internal.projects_norm_version() returns trigger
language plpgsql security definer set search_path = public, internal, kb
as $$
begin
  if new.norm_version is null then
    select d.code || ' ' || d.version into new.norm_version
    from kb.norm_documents d where d.prevails
    order by d.effective_from desc nulls last limit 1;
  end if;
  return new;
end;
$$;
create trigger projects_norm_version before insert on public.projects
  for each row execute function internal.projects_norm_version();

-- Expedientes existentes: se marcan con la versión que prevalece hoy (la única cargada).
update public.projects p set norm_version = (
  select d.code || ' ' || d.version from kb.norm_documents d where d.prevails limit 1
) where p.norm_version is null;

-- Quién sube cada categoría: igual que 0052, pero los paquetes los sube el tramitador.
create or replace function app.can_upload_category(p_project_id uuid, p_category text) returns boolean
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_phase text := app.project_phase(p_project_id);
  v_is_architect boolean := app.has_project_role(p_project_id, 'arquitecto');
  v_is_owner boolean := app.has_project_role(p_project_id, 'propietario');
  v_is_contractor boolean := app.has_project_role(p_project_id, 'contratista');
  v_is_control boolean := app.is_control(p_project_id);
  v_is_reviewer boolean := app.has_project_role(p_project_id, 'revisor');
  -- Tramitador: quien somete los paquetes de anteproyecto y planos técnicos (R1.4).
  v_is_submitter boolean := app.is_project_submitter(p_project_id);
begin
  if app.is_admin() then
    return true;
  end if;
  if v_phase is null then
    return false;
  end if;

  return case
    when p_category = 'autorizacion' then
      (v_is_owner or v_is_architect or exists (
        select 1 from public.project_members pm
        where pm.project_id = p_project_id and pm.user_id = app.current_user_id()
          and pm.membership_role = 'arquitecto' and pm.status = 'pending'
      )) and v_phase = 'autorizacion_inicial'
    when p_category = 'memoria_descriptiva' then
      v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_submitter and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      v_is_submitter and v_phase = 'planos_tecnicos'
    when p_category = 'contrato_energia' then
      v_is_submitter and v_phase = 'planos_tecnicos'
    when p_category = 'inicio_obra' then
      v_is_contractor and v_phase = 'inicio_obra'
    when p_category in ('registro_obra', 'cronograma') then
      (v_is_contractor or v_is_owner or v_is_control) and v_phase in ('inicio_obra', 'obra_activa')
    when p_category in ('fotografia', 'reporte', 'inspeccion') then
      (v_is_contractor or v_is_control) and v_phase = 'obra_activa'
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_control or v_is_reviewer) and v_phase <> 'archivo'
    when p_category in ('acta_terminacion', 'as_built') then
      (v_is_contractor or v_is_control) and v_phase in ('obra_activa', 'cierre')
    when p_category = 'licencia' then
      v_is_control
    when p_category = 'legal' then
      v_is_reviewer or v_is_control
    -- La carta del Directorio la emite Administración (D1): solo admin, ya cubierto arriba.
    when p_category = 'carta_directorio' then
      false
    when p_category in ('cad', 'otro') then
      (v_is_architect or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'autorizacion_inicial'
    else false
  end;
end;
$$;
