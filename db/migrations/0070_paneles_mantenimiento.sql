-- ==================================================================================
-- 0070 - Paneles solares y mantenimiento por la misma vía (R4.2 / R4.3, G3)
--
-- Paneles (Manual 2026 §X): en planos técnicos, quien tramita llena la «Ficha de instalación
-- de paneles» con los criterios de integración (techo inclinado: misma inclinación, separación
-- ≤ 10 cm (I4), centrados sin llegar a los aleros, negros con marco, rieles sin sobresalir,
-- cableado oculto; techo plano: antepecho ≤ 25 cm, paneles ocultos tras él, alineados y
-- continuos; en ambos, equipos ocultos). Fuera de norma avisa (G1); un dato que falta impide
-- someterla, y sin ficha sometida los planos técnicos de un trámite de paneles no cierran (G2).
--
-- Mantenimiento (Manual §2.4, obras menores): registro directo con Control de Obras.
-- El Registro de Obra de la vía «registro» pide la descripción detallada de los trabajos y la
-- validación del alcance por Control de Obras (no la reunión en sitio). La licencia es corta
-- (vigencia por tipo en kb → registro_obra). Si el alcance crece, Control de Obras lo alerta: la
-- obra se paraliza y se pide el cambio a trámite mayor (R3.4).
-- ==================================================================================

-- ---------------------------------------------------------------- Mantenimiento
alter table public.works_registrations
  add column scope_description text check (char_length(scope_description) <= 4000),
  add column scope_validated_at timestamptz,
  add column scope_validated_by uuid references public.profiles (id) on delete set null;
create index works_registrations_scope_validated_by_idx on public.works_registrations (scope_validated_by);

create table public.scope_alerts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  flagged_by uuid references public.profiles (id) on delete set null,
  flagged_at timestamptz not null default now(),
  note text not null check (char_length(btrim(note)) between 5 and 2000),
  resolved_at timestamptz
);
create unique index scope_alerts_open_idx on public.scope_alerts (project_id) where resolved_at is null;
create index scope_alerts_flagged_by_idx on public.scope_alerts (flagged_by);
alter table public.scope_alerts enable row level security;
create policy scope_alerts_read on public.scope_alerts for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.scope_alerts to cde_app;

-- Control de Obras alerta que el alcance excede el mantenimiento: la obra se paraliza.
create function app.flag_scope_growth(p_project_id uuid, p_note text) returns public.scope_alerts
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
    format('%s: %s. Detenga los trabajos y cambie el trámite a mayor.', v_project.project_code, btrim(p_note)));
  return v_row;
end;
$$;

-- Al pasar a trámite mayor, la alerta queda resuelta.
create function internal.resolve_scope_alerts() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  update public.scope_alerts set resolved_at = now()
   where project_id = new.id and resolved_at is null;
  return new;
end;
$$;
create trigger projects_scope_alerts after update of project_type on public.projects
  for each row when (old.project_type = 'mantenimiento' and new.project_type <> 'mantenimiento')
  execute function internal.resolve_scope_alerts();

-- ---------------------------------------------------------------- Paneles
create table public.solar_panel_specs (
  project_id uuid primary key references public.projects (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index solar_panel_specs_updated_by_idx on public.solar_panel_specs (updated_by);
alter table public.solar_panel_specs enable row level security;
create policy solar_panel_specs_read on public.solar_panel_specs for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.solar_panel_specs to cde_app;

create function internal.panel_setting(p_key text, p_default numeric) returns numeric
language sql stable security definer set search_path = kb
as $$ select coalesce((select (value ->> p_key)::numeric from kb.settings where key = 'paneles'), p_default) $$;

-- Criterios de la ficha: cumple · aviso (fuera de norma) · falta_dato.
create function internal.panel_checks(p_data jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, internal
as $$
declare
  v_checks jsonb := '[]'::jsonb;
  v_roof text := p_data ->> 'roof_type';
  v_sep numeric := internal.panel_setting('separacion_max_cm', 10);
  v_parapet numeric := internal.panel_setting('antepecho_max_cm', 25);
begin
  -- Datos generales
  v_checks := v_checks || internal.panel_check('roof_type', 'Tipo de techo', v_roof,
    case when v_roof in ('inclinado', 'plano') then 'cumple' else 'falta_dato' end, null);
  v_checks := v_checks || internal.panel_check('panel_count', 'Cantidad de paneles', p_data ->> 'panel_count',
    case when (p_data ->> 'panel_count') is null then 'falta_dato' else 'cumple' end, null);
  v_checks := v_checks || internal.panel_check('capacity_kwp', 'Capacidad instalada (kWp)', p_data ->> 'capacity_kwp',
    case when (p_data ->> 'capacity_kwp') is null then 'falta_dato' else 'cumple' end, null);

  if v_roof = 'inclinado' then
    v_checks := v_checks || internal.panel_bool(p_data, 'same_slope', 'Misma inclinación que el techo', true)
      || internal.panel_check('separation_cm', 'Separación panel–tejas', p_data ->> 'separation_cm',
           case when (p_data ->> 'separation_cm') is null then 'falta_dato'
                when (p_data ->> 'separation_cm')::numeric > v_sep then 'aviso' else 'cumple' end,
           format('≤ %s cm', v_sep))
      || internal.panel_bool(p_data, 'centered', 'Centrados en el techo', true)
      || internal.panel_bool(p_data, 'reaches_eaves', 'Llegan al borde de los aleros', false)
      || internal.panel_bool(p_data, 'black_with_frame', 'Negros con marco perimetral uniforme', true)
      || internal.panel_bool(p_data, 'rails_protrude', 'Los rieles sobresalen del panel', false)
      || internal.panel_bool(p_data, 'wiring_hidden', 'Cableado y canalizaciones ocultos', true);
  elsif v_roof = 'plano' then
    v_checks := v_checks || internal.panel_check('parapet_cm', 'Altura del antepecho', p_data ->> 'parapet_cm',
           case when (p_data ->> 'parapet_cm') is null then 'falta_dato'
                when (p_data ->> 'parapet_cm')::numeric > v_parapet then 'aviso' else 'cumple' end,
           format('≤ %s cm', v_parapet))
      || internal.panel_bool(p_data, 'hidden_by_parapet', 'Inclinación oculta tras el antepecho', true)
      || internal.panel_bool(p_data, 'centered', 'Centrados en el techo', true)
      || internal.panel_bool(p_data, 'aligned_continuous', 'Rectangulares, continuos y alineados', true)
      || internal.panel_bool(p_data, 'rails_protrude', 'Los rieles sobresalen', false)
      || internal.panel_bool(p_data, 'wiring_hidden', 'Cableado y canalizaciones ocultos', true);
  end if;
  v_checks := v_checks || internal.panel_bool(p_data, 'equipment_hidden', 'Inversor, baterías y cajas ocultos', true);
  return v_checks;
end;
$$;

create function internal.panel_check(p_key text, p_label text, p_value text, p_result text, p_limit text)
returns jsonb language sql immutable
as $$ select jsonb_build_array(jsonb_build_object('key', p_key, 'label', p_label, 'value', p_value,
  'result', p_result, 'limit', p_limit)) $$;

-- Un sí/no del Manual: el valor esperado cumple; el contrario avisa; sin respuesta falta dato.
create function internal.panel_bool(p_data jsonb, p_key text, p_label text, p_expected boolean)
returns jsonb language sql immutable
as $$
  select internal.panel_check(p_key, p_label, p_data ->> p_key,
    case when (p_data ->> p_key) is null then 'falta_dato'
         when (p_data ->> p_key)::boolean = p_expected then 'cumple' else 'aviso' end,
    case when p_expected then 'Sí' else 'No' end)
$$;

-- Guardar (y, si se pide, someter) la ficha: quien tramita, en planos técnicos o modificando.
create function app.save_panel_spec(p_project_id uuid, p_data jsonb, p_submit boolean)
returns public.solar_panel_specs
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.solar_panel_specs;
  v_clean jsonb;
  v_missing integer;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if v_project.project_type <> 'paneles_solares' then
    raise exception 'La ficha de paneles es de los trámites de paneles solares' using errcode = 'CDE01';
  end if;
  if not app.is_project_submitter(p_project_id) then
    raise exception 'La ficha la llena quien tramita el expediente' using errcode = '42501';
  end if;
  if not (v_project.phase = 'planos_tecnicos' or internal.modifying(p_project_id)) then
    raise exception 'La ficha se llena en planos técnicos (o con una modificación abierta)' using errcode = 'CDE01';
  end if;
  -- Solo las claves conocidas, con su tipo.
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into v_clean
  from jsonb_each(coalesce(p_data, '{}'::jsonb)) as e(k, v)
  where k in ('roof_type', 'panel_count', 'capacity_kwp', 'separation_cm', 'parapet_cm', 'same_slope',
              'centered', 'reaches_eaves', 'black_with_frame', 'rails_protrude', 'wiring_hidden',
              'hidden_by_parapet', 'aligned_continuous', 'equipment_hidden')
    and jsonb_typeof(v) <> 'null';
  if (v_clean ->> 'roof_type') is not null and (v_clean ->> 'roof_type') not in ('inclinado', 'plano') then
    raise exception 'Tipo de techo inválido' using errcode = '22023';
  end if;
  if p_submit then
    select count(*) into v_missing from jsonb_array_elements(internal.panel_checks(v_clean)) c
     where c ->> 'result' = 'falta_dato';
    if v_missing > 0 then
      raise exception 'Faltan % datos de la ficha' , v_missing using errcode = 'CDE01';
    end if;
  end if;

  insert into public.solar_panel_specs (project_id, data, submitted_at, updated_by, updated_at)
  values (p_project_id, v_clean, case when p_submit then now() end, app.current_user_id(), now())
  on conflict (project_id) do update
    set data = excluded.data,
        submitted_at = case when p_submit then now() else null end,
        updated_by = excluded.updated_by, updated_at = now()
  returning * into v_row;
  if p_submit then
    perform internal.record_event(p_project_id, 'panel_spec_submitted', null, null, 'project', p_project_id,
      null, jsonb_build_object('warnings', (select count(*) from jsonb_array_elements(internal.panel_checks(v_clean)) c
                                             where c ->> 'result' = 'aviso')), false);
    perform internal.try_advance_stage(p_project_id, 'planos_tecnicos');
  end if;
  return v_row;
end;
$$;

create function app.panel_spec_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_row public.solar_panel_specs;
  v_project public.projects;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  select * into v_row from public.solar_panel_specs where project_id = p_project_id;
  return jsonb_build_object(
    'can_edit', v_project.project_type = 'paneles_solares'
                and app.is_project_submitter(p_project_id)
                and (v_project.phase = 'planos_tecnicos' or internal.modifying(p_project_id)),
    'data', coalesce(v_row.data, '{}'::jsonb),
    'submitted_at', v_row.submitted_at,
    'checks', internal.panel_checks(coalesce(v_row.data, '{}'::jsonb)),
    'separation_max_cm', internal.panel_setting('separacion_max_cm', 10),
    'parapet_max_cm', internal.panel_setting('antepecho_max_cm', 25)
  );
end;
$$;

revoke all on function app.flag_scope_growth(uuid, text) from public;
revoke all on function app.save_panel_spec(uuid, jsonb, boolean) from public;
revoke all on function app.panel_spec_status(uuid) from public;
grant execute on function app.flag_scope_growth(uuid, text) to cde_app;
grant execute on function app.save_panel_spec(uuid, jsonb, boolean) to cde_app;
grant execute on function app.panel_spec_status(uuid) to cde_app;

-- ---------------------------------------------------------------- Registro de Obra (copias de 0064)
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
  -- [0070] Obra menor (vía registro): descripción de los trabajos y alcance validado por
  -- Control de Obras en lugar de la reunión en sitio (Manual §2.4).
  if v_track = 'registro' then
    if v_row.id is null or nullif(trim(v_row.scope_description), '') is null then
      v_missing := v_missing || 'Descripción detallada de los trabajos'::text;
    end if;
    if v_row.scope_validated_at is null then
      v_missing := v_missing || 'Alcance validado como obra menor (Control de Obras)'::text;
    end if;
  elsif v_row.site_meeting_on is null then
    v_missing := v_missing || 'Reunión de inicio en sitio'::text;
  end if;
  if coalesce(v_row.induction_required, false) and v_row.induction_on is null then
    v_missing := v_missing || 'Inducción del contratista nuevo'::text;
  end if;
  return v_missing;
end;
$$;

drop function app.save_works_registration(uuid, text, date, text, text, text);
create function app.save_works_registration(
  p_project_id uuid, p_work_type text, p_estimated_end_date date, p_contractor_tax_id text,
  p_contractor_representative text, p_platform_code text, p_scope_description text default null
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
    or nullif(trim(p_platform_code), '') is distinct from v_row.platform_code
    or nullif(trim(p_scope_description), '') is distinct from v_row.scope_description;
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
         scope_description = nullif(trim(p_scope_description), ''),
         -- Si cambia la descripción, Control de Obras vuelve a validar el alcance.
         scope_validated_at = case when nullif(trim(p_scope_description), '') is distinct from scope_description
                                   then null else scope_validated_at end,
         scope_validated_by = case when nullif(trim(p_scope_description), '') is distinct from scope_description
                                   then null else scope_validated_by end,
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
revoke all on function app.save_works_registration(uuid, text, date, text, text, text, text) from public;
grant execute on function app.save_works_registration(uuid, text, date, text, text, text, text) to cde_app;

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
  -- [0070] «alcance»: Control valida que el trabajo es obra menor (solo en la vía registro).
  if p_check = 'alcance' and (select procedure_track from public.projects where id = p_project_id) <> 'registro' then
    raise exception 'La validación de alcance es de las obras menores (mantenimiento, demolición, paisajismo)' using errcode = 'CDE01';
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

create or replace function internal.issue_works_license(p_project_id uuid) returns public.licenses
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_row public.works_registrations;
  v_missing text[];
  v_license public.licenses;
  v_months integer;
  v_seq integer;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  -- [0070] Vigencia por tipo de trámite (licencia corta para obras menores), kb → registro_obra.
  v_months := coalesce(
    internal.registration_setting(array['vigencia_meses_por_tipo', v_project.project_type])::integer,
    internal.registration_setting(array['vigencia_meses'])::integer, 12);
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

create or replace function app.works_registration_status(p_project_id uuid) returns jsonb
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
      'scope_description', v_row.scope_description,
      'scope_validated_at', v_row.scope_validated_at,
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
    'validity_months', coalesce(
      internal.registration_setting(array['vigencia_meses_por_tipo', v_type])::integer,
      internal.registration_setting(array['vigencia_meses'])::integer, 12),
    'minor_works', (select procedure_track from public.projects where id = p_project_id) = 'registro',
    'platform_url', internal.registration_setting(array['plataforma_contratistas_url'])
  );
end;
$$;

-- ---------------------------------------------------------------- Etapas (copia de 0062 con paneles)
create or replace function internal.stage_missing(p_project_id uuid, p_stage text) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
  v_full_package boolean := false;
begin
  select project_type into v_type from public.projects where id = p_project_id;
  v_package := internal.stage_package(p_stage);

  -- F2: ningún documento del paquete devuelto o pendiente de revisión.
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case d.cde_state when 'wip' then 'devuelto o en borrador' else 'pendiente de revisión' end)
           order by d.title)
    from public.documents d
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
  ), '{}');

  -- F1/F6: requisitos mínimos. En anteproyecto, un «anteproyecto completo» publicado cubre los
  -- demás requisitos, pero el Formulario de Entrega se exige siempre.
  if p_stage = 'anteproyecto' then
    v_full_package := exists (
      select 1 from public.documents d
      where d.project_id = p_project_id and d.category = 'anteproyecto' and d.cde_state = 'published'
    );
  end if;
  v_missing := v_missing || coalesce((
    select array_agg(format('Falta documento publicado de la categoría %s', sr.category) order by sr.category)
    from public.stage_requirements sr
    where sr.workflow_stage = p_stage
      and (sr.project_type is null or sr.project_type = v_type)
      and (not v_full_package or sr.category = 'formulario_entrega')
      and not exists (
        select 1 from public.documents d
        where d.project_id = p_project_id and d.category = sr.category and d.cde_state = 'published'
      )
  ), '{}');

  -- Disciplinas: cada plano eléctrico, hidrosanitario o de paisajismo aprobado por su departamento.
  if p_stage = 'planos_tecnicos' then
    v_missing := v_missing || coalesce((
      select array_agg(format('%s: falta aprobación de %s', d.title, dep.name) order by d.title)
      from public.documents d
      join public.departments dep on dep.slug = case d.category
        when 'electrico' then 'electrica'
        when 'hidrosanitario' then 'hidrosanitaria'
        when 'paisajismo' then 'paisajismo'
      end
      where d.project_id = p_project_id
        and d.cde_state <> 'archive'
        and not exists (
          select 1 from public.reviews r
          where r.document_version_id = d.current_version_id
            and r.workflow_stage = 'planos_tecnicos'
            and r.decision = 'aprobado'
            and r.department_id = dep.id
        )
    ), '{}');
  end if;

  -- R2.4: coherencia con el anteproyecto. En la vía mayor, planos técnicos no cierra sin el
  -- programa de áreas del proyecto ejecutivo declarado y dentro del umbral.
  if p_stage = 'planos_tecnicos'
     and (select procedure_track from public.projects where id = p_project_id) = 'mayor'
     and not exists (select 1 from public.project_executive_areas a
                      where a.project_id = p_project_id and a.accepted) then
    v_missing := v_missing || 'Falta el programa de áreas del proyecto ejecutivo (coherencia con el anteproyecto)'::text;
  end if;
  -- [0070] Paneles: la ficha de instalación sometida (criterios del Manual §X.2).
  if p_stage = 'planos_tecnicos' and v_type = 'paneles_solares'
     and not exists (select 1 from public.solar_panel_specs s
                     where s.project_id = p_project_id and s.submitted_at is not null) then
    v_missing := v_missing || 'Falta la ficha de instalación de paneles'::text;
  end if;
  return v_missing;
end;
$$;

-- ---------------------------------------------------------------- Modificaciones (copia de 0067)
create or replace function app.modification_status(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_open public.project_modifications;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_open := internal.open_modification(p_project_id);
  return jsonb_build_object(
    'can_modify', v_project.phase = 'obra_activa' and v_project.procedure_track <> 'registro',
    'can_escalate', v_project.project_type = 'mantenimiento'
                    and v_project.phase in ('inicio_obra', 'obra_activa'),
    'open', case when v_open.id is null then null else jsonb_build_object(
      'id', v_open.id, 'reason', v_open.reason, 'opened_at', v_open.opened_at,
      'requested_by_me', v_open.requested_by = app.current_user_id(),
      'documents', coalesce((select jsonb_agg(to_jsonb(md)) from internal.modification_documents(v_open) md),
                            '[]'::jsonb)) end,
    -- [0070] Alerta de alcance abierta (mantenimiento que excede la obra menor).
    'scope_alert', (select jsonb_build_object('note', a.note, 'flagged_at', a.flagged_at)
                      from public.scope_alerts a where a.project_id = p_project_id and a.resolved_at is null),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'reason', m.reason, 'status', m.status, 'opened_at', m.opened_at,
        'decided_at', m.decided_at, 'decision_note', m.decision_note)
        order by m.opened_at desc, m.id desc)
      from public.project_modifications m
      where m.project_id = p_project_id and m.status <> 'abierta'), '[]'::jsonb)
  );
end;
$$;
