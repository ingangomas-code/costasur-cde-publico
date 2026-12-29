-- =============================================================================
-- 0059 · Formulario de Entrega: datos del propietario (§2) — R2.2, formulario dual
--
-- El propietario llena sus datos (nombres, apellidos, teléfono, correo y documento de
-- identidad); el arquitecto, lo técnico (0058). Son datos personales:
--   * los ve el propietario, quien tramita (los necesita para el formulario oficial) y los
--     departamentos que revisan el expediente;
--   * NO los ven Administración General ni Gobernanza (ADR 0010: Administración supervisa el
--     trabajo de los departamentos sin datos de propietarios).
-- El formulario no se somete sin estos datos (G2: lo incompleto bloquea).
-- =============================================================================

create table public.delivery_form_owners (
  project_id uuid primary key references public.projects (id) on delete restrict,
  nombres text not null check (length(trim(nombres)) between 1 and 120),
  apellidos text not null check (length(trim(apellidos)) between 1 and 120),
  telefono text check (telefono is null or telefono ~ '^[0-9 +()-]{7,20}$'),
  correo text check (correo is null or correo ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  documento_identidad text check (documento_identidad is null or length(trim(documento_identidad)) between 5 and 30),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint delivery_form_owners_contact check (telefono is not null or correo is not null)
);
create index delivery_form_owners_updated_by_idx on public.delivery_form_owners (updated_by);

-- Quién ve los datos personales del propietario en el formulario.
create function app.can_read_owner_form_data(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.has_project_role(p_project_id, 'propietario')
      or app.is_project_submitter(p_project_id)
      or app.has_project_role(p_project_id, 'revisor')
$$;

alter table public.delivery_form_owners enable row level security;
create policy delivery_form_owners_read on public.delivery_form_owners for select to cde_app
  using (app.can_read_owner_form_data(project_id));
grant select on public.delivery_form_owners to cde_app;

-- ¿Están llenos? Solo sí o no (sin datos personales), para cualquiera que vea el expediente.
create function app.delivery_form_owner_complete(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.can_access_project(p_project_id)
     and exists (select 1 from public.delivery_form_owners o where o.project_id = p_project_id)
$$;

-- Solo el propietario guarda sus datos.
create function app.save_delivery_form_owner(
  p_project_id uuid,
  p_nombres text,
  p_apellidos text,
  p_telefono text,
  p_correo text,
  p_documento text
) returns public.delivery_form_owners
language plpgsql security definer set search_path = public, app
as $$
declare
  v_row public.delivery_form_owners;
begin
  if app.current_user_id() is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.has_project_role(p_project_id, 'propietario') then
    raise exception 'Solo el propietario llena sus datos' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) not in ('autorizacion_inicial', 'anteproyecto') then
    raise exception 'El formulario se llena antes de cerrar el anteproyecto' using errcode = 'CDE01';
  end if;
  if nullif(trim(p_telefono), '') is null and nullif(trim(p_correo), '') is null then
    raise exception 'Indique un teléfono o un correo' using errcode = '22023';
  end if;

  begin
    insert into public.delivery_form_owners (
      project_id, nombres, apellidos, telefono, correo, documento_identidad, updated_by
    ) values (
      p_project_id, trim(p_nombres), trim(p_apellidos), nullif(trim(p_telefono), ''),
      nullif(lower(trim(p_correo)), ''), nullif(trim(p_documento), ''), app.current_user_id()
    )
    on conflict (project_id) do update
      set nombres = excluded.nombres,
          apellidos = excluded.apellidos,
          telefono = excluded.telefono,
          correo = excluded.correo,
          documento_identidad = excluded.documento_identidad,
          updated_by = excluded.updated_by,
          updated_at = now()
    returning * into v_row;
  exception when check_violation or not_null_violation then
    raise exception 'Revise sus datos: nombres y apellidos, y un teléfono o correo válidos'
      using errcode = '22023';
  end;

  -- Cambiar los datos después de someter obliga a someter de nuevo.
  update public.delivery_forms set submitted_at = null, submitted_by = null, takeoff = null
   where project_id = p_project_id;
  return v_row;
end;
$$;

-- Someter exige también los datos del propietario. Igual que 0058, con esa comprobación.
create or replace function app.submit_delivery_form(p_project_id uuid) returns public.delivery_forms
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.delivery_forms;
  v_takeoff jsonb;
  v_missing text[];
  v_warnings integer;
begin
  if app.current_user_id() is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_project_submitter(p_project_id) then
    raise exception 'Solo quien tramita somete el formulario' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'anteproyecto' then
    raise exception 'El formulario se somete en anteproyecto' using errcode = 'CDE01';
  end if;
  select * into v_row from public.delivery_forms where project_id = p_project_id for update;
  if v_row.project_id is null then
    raise exception 'El formulario está vacío' using errcode = 'CDE01';
  end if;

  select jsonb_agg(to_jsonb(t)), array_agg(t.label) filter (where t.result = 'falta_dato'),
         count(*) filter (where t.result = 'aviso')
    into v_takeoff, v_missing, v_warnings
    from app.delivery_form_takeoff(p_project_id) t;
  if not exists (select 1 from public.delivery_form_owners o where o.project_id = p_project_id) then
    v_missing := coalesce(v_missing, '{}') || 'Datos del propietario (§2)'::text;
  end if;
  if coalesce(cardinality(v_missing), 0) > 0 then
    raise exception 'Faltan datos del formulario: %', array_to_string(v_missing, ', ')
      using errcode = 'CDE01';
  end if;

  update public.delivery_forms
     set submitted_at = now(), submitted_by = app.current_user_id(), takeoff = v_takeoff
   where project_id = p_project_id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'delivery_form_submitted', null, 'submitted',
    'project', p_project_id, null, jsonb_build_object('warnings', v_warnings), true);
  return v_row;
end;
$$;
