-- ==================================================================================
-- 0064 - Registro de Obra digital (01.05) con doble aceptación (R3.1)
--
-- En inicio de obra, el contratista autorizado llena el Registro de Obra (tipo de obra, fecha
-- estimada de conclusión, RNC y representante, código de la plataforma de contratistas) y sube
-- el cronograma y el comprobante de la tasa de licencia (monto de referencia: el CDE no cobra,
-- G8). El propietario y el contratista aceptan los compromisos del 01.05; si los datos cambian
-- después, las dos aceptaciones se anulan.
--
-- Control de Obras registra la no objeción interna, la reunión de inicio en sitio y, si el
-- contratista es nuevo, su inducción. Con todo completo emite la licencia de inicio de obra a
-- 12 meses, y el expediente pasa a obra activa. Sin las dos aceptaciones no hay licencia.
--
-- Aprobar la solicitud «inicio de obra» del contratista es el mismo acto (misma comprobación),
-- y la licencia de inicio de obra ya no se crea a mano.
-- ==================================================================================

create table public.works_registrations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects (id) on delete cascade,
  contractor_id uuid references public.profiles (id) on delete set null,
  -- Tipos del 01.05: construcción de villa, remodelación/anexos, demolición, mantenimiento,
  -- paisajismo y paneles solares.
  work_type text not null check (work_type in (
    'construccion_villa', 'remodelacion_anexos', 'demolicion', 'mantenimiento', 'paisajismo',
    'paneles_solares'
  )),
  estimated_end_date date,
  contractor_tax_id text check (char_length(contractor_tax_id) <= 40),
  contractor_representative text check (char_length(contractor_representative) <= 160),
  -- Código de la plataforma de contratistas de Costasur (externa, D6).
  platform_code text check (char_length(platform_code) <= 80),
  owner_accepted_by uuid references public.profiles (id) on delete set null,
  owner_accepted_at timestamptz,
  contractor_accepted_by uuid references public.profiles (id) on delete set null,
  contractor_accepted_at timestamptz,
  no_objection_by uuid references public.profiles (id) on delete set null,
  no_objection_at timestamptz,
  no_objection_note text check (char_length(no_objection_note) <= 500),
  site_meeting_on date,
  site_meeting_by uuid references public.profiles (id) on delete set null,
  -- Contratista nuevo: sin otra obra iniciada en Casa de Campo (se calcula al crear el registro).
  induction_required boolean not null default false,
  induction_on date,
  induction_by uuid references public.profiles (id) on delete set null,
  license_id uuid references public.licenses (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index works_registrations_contractor_idx on public.works_registrations (contractor_id);
create index works_registrations_owner_accepted_by_idx on public.works_registrations (owner_accepted_by);
create index works_registrations_contractor_accepted_by_idx on public.works_registrations (contractor_accepted_by);
create index works_registrations_no_objection_by_idx on public.works_registrations (no_objection_by);
create index works_registrations_site_meeting_by_idx on public.works_registrations (site_meeting_by);
create index works_registrations_induction_by_idx on public.works_registrations (induction_by);
create index works_registrations_license_idx on public.works_registrations (license_id);
create index works_registrations_updated_by_idx on public.works_registrations (updated_by);
create trigger works_registrations_updated before update on public.works_registrations
  for each row execute function internal.set_updated_at();

alter table public.works_registrations enable row level security;
create policy works_registrations_read on public.works_registrations for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.works_registrations to cde_app;

-- Categorías documentales (copia de 0062 con el comprobante de la tasa) ------------
alter table public.documents drop constraint documents_category_check;
alter table public.documents add constraint documents_category_check check (category in (
  'autorizacion', 'legal', 'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
  'secciones', 'curvas_nivel', 'anexos', 'arquitectonico', 'estructural', 'electrico',
  'hidrosanitario', 'climatizacion', 'paisajismo', 'memoria_descriptiva', 'inicio_obra',
  'licencia', 'inspeccion', 'reporte', 'fotografia', 'cad', 'otro',
  -- Formulario de Entrega 01.01 §5
  'formulario_entrega', 'calculo_areas', 'planta_techos', 'materiales_fachada', 'perspectivas',
  'equipos_auxiliares', 'contexto_colindantes',
  -- Directorio, Registro de Obra 01.05, paneles, mensura y cierre
  'carta_directorio', 'registro_obra', 'cronograma', 'contrato_energia', 'levantamiento_limites',
  'acta_terminacion', 'as_built',
  -- R2.4: constancia de permisos de instituciones dominicanas (la sube el propietario)
  'permiso_institucional',
  -- R3.1: comprobante de la tasa de licencia de obra (evidencia; el CDE no cobra)
  'comprobante_tasa'
));

-- Ajustes del Registro de Obra en kb (tasa de referencia, vigencia, plataforma) ----------
create function internal.registration_setting(p_path text[]) returns text
language sql stable security definer set search_path = kb
as $$ select value #>> p_path from kb.settings where key = 'registro_obra' $$;

-- Tipo de obra del 01.05 que corresponde a cada tipo de trámite.
create function internal.default_work_type(p_project_type text) returns text
language sql immutable
as $$
  select case p_project_type
    when 'obra_nueva' then 'construccion_villa'
    when 'remodelacion' then 'remodelacion_anexos'
    when 'anexo' then 'remodelacion_anexos'
    when 'demolicion' then 'demolicion'
    when 'mantenimiento' then 'mantenimiento'
    when 'paisajismo' then 'paisajismo'
    when 'paneles_solares' then 'paneles_solares'
    else 'construccion_villa'
  end
$$;

-- Contratista activo del expediente (el que autorizó el propietario).
create function internal.project_contractor(p_project_id uuid) returns uuid
language sql stable security definer set search_path = public
as $$
  select pm.user_id from public.project_members pm
  where pm.project_id = p_project_id and pm.membership_role = 'contratista' and pm.status = 'active'
  order by pm.created_at, pm.id
  limit 1
$$;

-- ¿Contratista nuevo? Ninguna otra obra suya llegó a iniciarse en Casa de Campo.
create function internal.contractor_is_new(p_contractor uuid, p_project_id uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select not exists (
    select 1 from public.project_members pm
    join public.projects pr on pr.id = pm.project_id
    where pm.user_id = p_contractor and pm.membership_role = 'contratista'
      and pm.project_id <> p_project_id
      and pr.phase in ('obra_activa', 'cierre', 'archivo')
  )
$$;

-- Registro del expediente; lo crea con los valores por defecto si aún no existe.
create function internal.ensure_registration(p_project_id uuid) returns public.works_registrations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_contractor uuid := internal.project_contractor(p_project_id);
begin
  select * into v_row from public.works_registrations where project_id = p_project_id for update;
  if v_row.id is null then
    insert into public.works_registrations (project_id, contractor_id, work_type, induction_required, updated_by)
    select p_project_id, v_contractor, internal.default_work_type(pr.project_type),
           v_contractor is not null and internal.contractor_is_new(v_contractor, p_project_id),
           app.current_user_id()
    from public.projects pr where pr.id = p_project_id
    returning * into v_row;
  elsif v_row.contractor_id is distinct from v_contractor and v_contractor is not null then
    -- Cambió el contratista: su aceptación y su inducción vuelven a empezar.
    update public.works_registrations
       set contractor_id = v_contractor, contractor_accepted_by = null, contractor_accepted_at = null,
           induction_required = internal.contractor_is_new(v_contractor, p_project_id),
           induction_on = null, induction_by = null
     where id = v_row.id
    returning * into v_row;
  end if;
  return v_row;
end;
$$;

-- Lo que falta para emitir la licencia (G2: solo bloquea lo incompleto).
create function internal.registration_missing(p_project_id uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_missing text[] := '{}';
  v_contractor uuid := internal.project_contractor(p_project_id);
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
  if v_row.site_meeting_on is null then
    v_missing := v_missing || 'Reunión de inicio en sitio'::text;
  end if;
  if coalesce(v_row.induction_required, false) and v_row.induction_on is null then
    v_missing := v_missing || 'Inducción del contratista nuevo'::text;
  end if;
  return v_missing;
end;
$$;

-- El contratista (o el propietario) guarda los datos. Si cambian, las aceptaciones se anulan.
create function app.save_works_registration(
  p_project_id uuid, p_work_type text, p_estimated_end_date date, p_contractor_tax_id text,
  p_contractor_representative text, p_platform_code text
) returns public.works_registrations
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_changed boolean;
  v_had_acceptance boolean;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or app.has_project_role(p_project_id, 'contratista')
          or app.has_project_role(p_project_id, 'propietario')) then
    raise exception 'El Registro de Obra lo llenan el contratista y el propietario' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) <> 'inicio_obra' then
    raise exception 'El Registro de Obra se llena en inicio de obra' using errcode = 'CDE01';
  end if;
  if p_work_type is not null and p_work_type not in ('construccion_villa', 'remodelacion_anexos',
       'demolicion', 'mantenimiento', 'paisajismo', 'paneles_solares') then
    raise exception 'Tipo de obra inválido' using errcode = '22023';
  end if;
  if p_estimated_end_date is not null and p_estimated_end_date <= current_date then
    raise exception 'La fecha estimada de conclusión debe ser futura' using errcode = 'CDE01';
  end if;

  v_row := internal.ensure_registration(p_project_id);
  v_changed := coalesce(p_work_type, v_row.work_type) is distinct from v_row.work_type
    or p_estimated_end_date is distinct from v_row.estimated_end_date
    or nullif(trim(p_contractor_tax_id), '') is distinct from v_row.contractor_tax_id
    or nullif(trim(p_contractor_representative), '') is distinct from v_row.contractor_representative
    or nullif(trim(p_platform_code), '') is distinct from v_row.platform_code;
  if not v_changed then
    return v_row;
  end if;
  v_had_acceptance := v_row.owner_accepted_at is not null or v_row.contractor_accepted_at is not null;

  update public.works_registrations
     set work_type = coalesce(p_work_type, work_type),
         estimated_end_date = p_estimated_end_date,
         contractor_tax_id = nullif(trim(p_contractor_tax_id), ''),
         contractor_representative = nullif(trim(p_contractor_representative), ''),
         platform_code = nullif(trim(p_platform_code), ''),
         owner_accepted_by = null, owner_accepted_at = null,
         contractor_accepted_by = null, contractor_accepted_at = null,
         updated_by = app.current_user_id()
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'works_registration_saved', null, null,
    'works_registration', v_row.id, null,
    jsonb_build_object('acceptances_cleared', v_had_acceptance), v_had_acceptance);
  return v_row;
end;
$$;

-- Aceptación de los compromisos del 01.05: el propietario y el contratista, cada uno la suya.
create function app.accept_works_registration(p_project_id uuid) returns public.works_registrations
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
  return v_row;
end;
$$;

-- Control de Obras: no objeción interna, reunión en sitio e inducción.
create function app.record_registration_check(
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
  if p_check not in ('no_objecion', 'reunion_sitio', 'induccion') then
    raise exception 'Comprobación inválida' using errcode = '22023';
  end if;
  if p_check <> 'no_objecion' and (p_on is null or p_on > current_date) then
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
         updated_by = v_uid
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(p_project_id, 'works_registration_check', null, p_check,
    'works_registration', v_row.id, nullif(trim(p_note), ''), jsonb_build_object('check', p_check, 'on', p_on), false);
  return v_row;
end;
$$;

-- Emite la licencia de inicio de obra (12 meses) y abre la obra. Una sola regla para el botón
-- del Registro de Obra y para la aprobación de la solicitud de inicio del contratista.
create function internal.issue_works_license(p_project_id uuid) returns public.licenses
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.works_registrations;
  v_missing text[];
  v_license public.licenses;
  v_months integer := coalesce(internal.registration_setting(array['vigencia_meses'])::integer, 12);
  v_seq integer;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.phase <> 'inicio_obra' then
    raise exception 'El expediente no está en inicio de obra' using errcode = 'CDE01';
  end if;
  v_missing := internal.registration_missing(p_project_id);
  if coalesce(array_length(v_missing, 1), 0) > 0 then
    raise exception 'Falta para emitir la licencia: %', array_to_string(v_missing, '; ') using errcode = 'CDE01';
  end if;
  select * into v_row from public.works_registrations where project_id = p_project_id for update;

  select count(*) + 1 into v_seq from public.licenses where project_id = p_project_id;
  insert into public.licenses (project_id, license_type, license_number, status, issued_by, issued_at, expires_at)
  values (p_project_id, 'inicio_obra', format('LIC-%s-%s', v_project.project_code, v_seq), 'issued',
          app.current_user_id(), now(), (current_date + make_interval(months => v_months))::date)
  returning * into v_license;

  update public.works_registrations set license_id = v_license.id, updated_by = app.current_user_id()
   where id = v_row.id;
  update public.projects
     set phase = 'obra_activa', operational_status = 'obra_activa', cde_status = 'shared',
         start_date = coalesce(start_date, current_date)
   where id = p_project_id;
  -- La solicitud de inicio del contratista, si la hay, queda aprobada con la licencia.
  update public.contractor_requests set status = 'approved'
   where project_id = p_project_id and request_type = 'inicio_obra'
     and status in ('submitted', 'in_review', 'scheduled');

  perform internal.record_event(p_project_id, 'license_created', null, 'issued', 'license', v_license.id,
    v_license.license_number, jsonb_build_object('license_type', 'inicio_obra', 'months', v_months), true);
  perform internal.record_event(p_project_id, 'works_started', 'inicio_obra', 'obra_activa', 'project',
    p_project_id, null, jsonb_build_object('license_id', v_license.id), true);
  return v_license;
end;
$$;

create function app.issue_works_license(p_project_id uuid) returns public.licenses
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras emite la licencia de obra' using errcode = '42501';
  end if;
  return internal.issue_works_license(p_project_id);
end;
$$;

-- Estado completo del registro para la UI (lo que hay, lo que falta y los ajustes de kb).
create function app.works_registration_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.works_registrations;
  v_contractor uuid := internal.project_contractor(p_project_id);
  v_type text;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_row from public.works_registrations where project_id = p_project_id;
  select project_type into v_type from public.projects where id = p_project_id;
  return jsonb_build_object(
    'registration', case when v_row.id is null then null else jsonb_build_object(
      'work_type', v_row.work_type,
      'estimated_end_date', v_row.estimated_end_date,
      'contractor_tax_id', v_row.contractor_tax_id,
      'contractor_representative', v_row.contractor_representative,
      'platform_code', v_row.platform_code,
      'owner_accepted_at', v_row.owner_accepted_at,
      'contractor_accepted_at', v_row.contractor_accepted_at,
      'no_objection_at', v_row.no_objection_at,
      'no_objection_note', v_row.no_objection_note,
      'site_meeting_on', v_row.site_meeting_on,
      'induction_on', v_row.induction_on,
      'license_id', v_row.license_id,
      'updated_at', v_row.updated_at) end,
    'default_work_type', internal.default_work_type(v_type),
    'contractor_assigned', v_contractor is not null,
    'induction_required', coalesce(v_row.induction_required,
      v_contractor is not null and internal.contractor_is_new(v_contractor, p_project_id)),
    'has_schedule', exists (select 1 from public.documents d where d.project_id = p_project_id
                             and d.category = 'cronograma' and d.cde_state <> 'archive'),
    'has_fee_receipt', exists (select 1 from public.documents d where d.project_id = p_project_id
                                and d.category = 'comprobante_tasa' and d.cde_state <> 'archive'),
    'missing', to_jsonb(internal.registration_missing(p_project_id)),
    'fee_reference_rd', coalesce(internal.registration_setting(array['tasa_licencia_rd'])::numeric, 1000),
    'validity_months', coalesce(internal.registration_setting(array['vigencia_meses'])::integer, 12),
    'platform_url', internal.registration_setting(array['plataforma_contratistas_url'])
  );
end;
$$;

revoke all on function app.save_works_registration(uuid, text, date, text, text, text) from public;
revoke all on function app.accept_works_registration(uuid) from public;
revoke all on function app.record_registration_check(uuid, text, date, text) from public;
revoke all on function app.issue_works_license(uuid) from public;
revoke all on function app.works_registration_status(uuid) from public;
grant execute on function app.save_works_registration(uuid, text, date, text, text, text) to cde_app;
grant execute on function app.accept_works_registration(uuid) to cde_app;
grant execute on function app.record_registration_check(uuid, text, date, text) to cde_app;
grant execute on function app.issue_works_license(uuid) to cde_app;
grant execute on function app.works_registration_status(uuid) to cde_app;

-- Quién sube cada categoría (copia de 0062 con el comprobante de la tasa) ------------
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
    -- R3.1: comprobante de la tasa de licencia (lo sube el contratista o el propietario).
    when p_category = 'comprobante_tasa' then
      (v_is_contractor or v_is_owner) and v_phase = 'inicio_obra'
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
    -- R2.4: constancias de permisos de instituciones dominicanas: evidencia del propietario.
    when p_category = 'permiso_institucional' then
      (v_is_owner or v_is_submitter) and v_phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa')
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

-- Solicitudes del contratista (copia de 0011): aprobar el inicio emite la licencia ----
create or replace function app.resolve_contractor_request(p_request_id uuid, p_status text, p_comment text)
returns public.contractor_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_request public.contractor_requests;
begin
  if p_status not in ('in_review', 'scheduled', 'approved', 'rejected', 'completed', 'cancelled') then
    raise exception 'Estado de solicitud inválido' using errcode = 'CDE01';
  end if;

  select * into v_request from public.contractor_requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not app.is_control(v_request.project_id) then
    raise exception 'Solo Control de Obras puede resolver esta solicitud' using errcode = '42501';
  end if;

  -- [0011] Transiciones válidas. Rechazada, completada o cancelada es definitiva.
  if not (
    (v_request.status = 'submitted' and p_status in ('in_review', 'scheduled', 'approved', 'rejected', 'cancelled'))
    or (v_request.status = 'in_review' and p_status in ('scheduled', 'approved', 'rejected', 'cancelled'))
    or (v_request.status = 'scheduled' and p_status in ('in_review', 'approved', 'rejected', 'completed', 'cancelled'))
    or (v_request.status = 'approved' and p_status in ('scheduled', 'completed'))
  ) then
    raise exception 'La solicitud está %: no puede pasar a %', v_request.status, p_status
      using errcode = 'CDE01';
  end if;

  update public.contractor_requests
  set status = p_status,
      description = case when nullif(trim(p_comment), '') is null then description
                         else concat_ws(E'\n\n', description, trim(p_comment)) end
  where id = p_request_id
  returning * into v_request;

  if p_status = 'approved' and v_request.request_type = 'inicio_obra'
     and app.project_phase(v_request.project_id) = 'inicio_obra' then
    -- [0064] Aprobar el inicio es emitir la licencia desde el Registro de Obra completo (R3.1).
    perform internal.issue_works_license(v_request.project_id);
  elsif p_status = 'scheduled' and v_request.request_type like 'inspeccion_%' then
    insert into public.inspections (project_id, request_id, inspection_type, scheduled_at, status)
    values (v_request.project_id, v_request.id,
            case when v_request.request_type = 'inspeccion_topografica' then 'topografica' else 'tecnica' end,
            coalesce(v_request.requested_date::timestamptz, now()), 'scheduled');
  end if;

  perform internal.record_event(v_request.project_id, 'contractor_request_resolved', null, p_status, 'contractor_request',
    v_request.id, nullif(trim(p_comment), ''), jsonb_build_object('request_type', v_request.request_type), false);
  return v_request;
end;
$$;

-- Licencias manuales (copia de 0021): la de inicio de obra ya no se crea a mano --------
create or replace function app.create_license(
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
  -- [0064] La licencia de inicio de obra sale del Registro de Obra con doble aceptación.
  if p_license_type = 'inicio_obra' then
    raise exception 'La licencia de inicio de obra se emite desde el Registro de Obra (01.05)' using errcode = 'CDE01';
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
