-- =============================================================================
-- 0058 · Formulario de Entrega digital y takeoff capa 1 (R2.2)
--
-- El tramitador llena los datos técnicos del Formulario 01.01 (áreas, alturas, retiros,
-- techos, dormitorios y estacionamientos). El takeoff los compara con la normativa de `kb`
-- y devuelve, regla por regla: cumple · aviso · falta_dato.
--   G1: un aviso (fuera de norma) no bloquea; la excepción la decide Costasur.
--   G2: lo que falta sí bloquea el sometimiento del formulario.
-- El takeoff también evalúa datos sin guardar (takeoff en vivo mientras se llena).
-- El requisito documental del anteproyecto sigue siendo el PDF 01.01 publicado; la lectura
-- del PDF y la generación del PDF desde el formulario van en pasos siguientes de R2.2.
-- =============================================================================

create table public.delivery_forms (
  project_id uuid primary key references public.projects (id) on delete restrict,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  submitted_by uuid references public.profiles (id) on delete set null,
  -- Resultado del takeoff al someter: lo que vieron el Comité y el Directorio.
  takeoff jsonb
);
create index delivery_forms_updated_by_idx on public.delivery_forms (updated_by);
create index delivery_forms_submitted_by_idx on public.delivery_forms (submitted_by);

alter table public.delivery_forms enable row level security;
create policy delivery_forms_read on public.delivery_forms for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.delivery_forms to cde_app;

-- Campos técnicos del formulario (todos numéricos, en m², m, % o grados).
create function internal.delivery_form_fields() returns text[]
language sql immutable parallel safe
as $$
  select array[
    'area_solar_m2', 'solares', 'huella_m2', 'construccion_total_m2', 'area_verde_m2',
    'rodamiento_m2', 'niveles', 'altura_cumbrera_m', 'npt_m', 'retiro_frontal_m',
    'retiro_posterior_m', 'retiro_lateral_izq_m', 'retiro_lateral_der_m', 'techo_plano_pct',
    'pendiente_principal_grados', 'pendiente_secundaria_grados', 'dormitorios',
    'estacionamientos', 'estacionamientos_techados'
  ]
$$;

create function internal.form_num(p_data jsonb, p_key text) returns numeric
language sql immutable parallel safe
as $$ select nullif(p_data ->> p_key, '')::numeric $$;

-- Takeoff capa 1. p_data: datos a evaluar (los del formulario guardado si es null).
create function app.delivery_form_takeoff(p_project_id uuid, p_data jsonb default null)
returns table (
  rule text,
  label text,
  value numeric,
  limit_value numeric,
  unit text,
  comparison text,
  result text,
  source text
)
language plpgsql stable security definer set search_path = public, app, internal, kb
as $$
declare
  v_data jsonb;
  v_property public.properties;
  v_sector kb.sector_rules;
  v_lots integer;
  v_area numeric;
  v_front numeric;
  v_rear numeric;
  v_side numeric;
  v_flat numeric;
  v_beds numeric;
begin
  if app.current_user_id() is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_data := coalesce(p_data, (select f.data from public.delivery_forms f where f.project_id = p_project_id), '{}'::jsonb);
  select p.* into v_property from public.properties p
    join public.projects pr on pr.property_id = p.id where pr.id = p_project_id;
  select * into v_sector from kb.sector_rules where id = v_property.sector_id;
  v_lots := coalesce(internal.form_num(v_data, 'solares')::integer, v_property.merged_lots, 1);
  v_area := internal.form_num(v_data, 'area_solar_m2');
  select s.front_m, s.rear_m, s.side_m into v_front, v_rear, v_side
    from app.property_setbacks(v_property.id) s;
  v_flat := internal.form_num(v_data, 'techo_plano_pct');
  v_beds := internal.form_num(v_data, 'dormitorios');

  -- Área del solar: sin ella no hay porcentajes.
  return query select 'area_solar'::text, 'Área del solar'::text, v_area, null::numeric,
    'm²'::text, null::text,
    case when v_area is null or v_area <= 0 then 'falta_dato' else 'cumple' end,
    'Formulario 01.01'::text;

  -- Densidad (kb.density_rules y kb.multi_lot_rules), con la misma función que la UI de kb.
  if v_area is not null and v_area > 0 then
    return query
    select d.rule,
           case d.rule
             when 'ocupacion' then 'Ocupación (huella)'
             when 'construccion_max' then 'Construcción total (máximo)'
             when 'construccion_min' then 'Construcción total (mínimo)'
             when 'area_verde' then 'Área verde'
             else 'Rodamiento' end,
           d.pct, d.limit_pct, '%'::text, d.comparison, d.result,
           'Guía de áreas · densidad'::text
      from app.evaluate_density(
        v_area,
        internal.form_num(v_data, 'huella_m2'),
        internal.form_num(v_data, 'construccion_total_m2'),
        internal.form_num(v_data, 'area_verde_m2'),
        internal.form_num(v_data, 'rodamiento_m2'),
        v_lots) d
     -- evaluate_density da 'falta_dato' cuando falta el área; aquí también si falta la huella
     -- o la construcción (sin ellas no hay porcentaje).
     ;
  end if;

  -- Reglas del sector (kb.sector_rules) y retiros del solar (app.property_setbacks).
  return query
  with r(ord, rule, label, value, lim, unit, cmp, src) as (
    values
      (1, 'niveles', 'Niveles', internal.form_num(v_data, 'niveles'), v_sector.max_levels::numeric, 'niveles', '<=', 'Guía de áreas por sector'),
      (2, 'altura', 'Altura de cumbrera', internal.form_num(v_data, 'altura_cumbrera_m'), v_sector.max_height_m, 'm', '<=', 'Guía de áreas por sector'),
      (3, 'npt', 'Altura del NPT', internal.form_num(v_data, 'npt_m'), v_sector.max_npt_m, 'm', '<=', 'Guía de áreas por sector (decisión I1)'),
      (4, 'retiro_frontal', 'Retiro frontal', internal.form_num(v_data, 'retiro_frontal_m'), v_front, 'm', '>=', 'Retiros del sector y del solar'),
      (5, 'retiro_posterior', 'Retiro posterior', internal.form_num(v_data, 'retiro_posterior_m'), v_rear, 'm', '>=', 'Retiros del sector y del solar'),
      (6, 'retiro_lateral_izq', 'Retiro lateral izquierdo', internal.form_num(v_data, 'retiro_lateral_izq_m'), v_side, 'm', '>=', 'Retiros del sector y del solar'),
      (7, 'retiro_lateral_der', 'Retiro lateral derecho', internal.form_num(v_data, 'retiro_lateral_der_m'), v_side, 'm', '>=', 'Retiros del sector y del solar'),
      (8, 'techo_plano', 'Techo plano', v_flat, v_sector.flat_roof_max_pct, '%', '<=', 'Guía de áreas por sector')
  )
  select r.rule, r.label, r.value, r.lim, r.unit, r.cmp,
         case
           when r.lim is null and v_property.sector_id is null then 'falta_dato'
           when r.lim is null then 'cumple'  -- el sector no fija ese límite (p. ej. sin retiro posterior)
           when r.value is null then 'falta_dato'
           when r.cmp = '<=' and r.value <= r.lim then 'cumple'
           when r.cmp = '>=' and r.value >= r.lim then 'cumple'
           else 'aviso'
         end,
         r.src
    from r order by r.ord;

  -- Pendiente del techo inclinado (decisión I7): no aplica si todo el techo es plano.
  return query
  with p(ord, rule, label, value, lim, cmp) as (
    values
      (1, 'pendiente_principal', 'Pendiente del techo principal', internal.form_num(v_data, 'pendiente_principal_grados'), 15::numeric, '>'),
      (2, 'pendiente_secundaria', 'Pendiente de techos secundarios', internal.form_num(v_data, 'pendiente_secundaria_grados'), 15::numeric, '>=')
  )
  select p.rule, p.label, p.value, p.lim, '°'::text, p.cmp,
         case
           when v_flat >= 100 then 'cumple'
           when p.value is null then 'falta_dato'
           when p.cmp = '>' and p.value > p.lim then 'cumple'
           when p.cmp = '>=' and p.value >= p.lim then 'cumple'
           else 'aviso'
         end,
         'Decisión I7 (Manual 2026)'::text
    from p order by p.ord;

  -- Estacionamientos (decisión I6): uno por dormitorio y al menos dos techados.
  return query
  with e(ord, rule, label, value, lim) as (
    values
      (1, 'estacionamientos', 'Estacionamientos', internal.form_num(v_data, 'estacionamientos'), v_beds),
      (2, 'estacionamientos_techados', 'Estacionamientos techados', internal.form_num(v_data, 'estacionamientos_techados'), 2::numeric)
  )
  select e.rule, e.label, e.value, e.lim, 'plazas'::text, '>='::text,
         case
           when e.value is null or e.lim is null then 'falta_dato'
           when e.value >= e.lim then 'cumple'
           else 'aviso'
         end,
         'Decisión I6'::text
    from e order by e.ord;
end;
$$;

-- Guarda (en parte o completo) el formulario. Lo llena quien tramita, o el propietario.
create function app.save_delivery_form(p_project_id uuid, p_data jsonb) returns public.delivery_forms
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.delivery_forms;
  v_key text;
  v_phase text := app.project_phase(p_project_id);
begin
  if app.current_user_id() is null or v_phase is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_project_submitter(p_project_id) or app.has_project_role(p_project_id, 'propietario')) then
    raise exception 'Solo quien tramita o el propietario llenan el formulario' using errcode = '42501';
  end if;
  if v_phase not in ('autorizacion_inicial', 'anteproyecto') then
    raise exception 'El formulario se llena antes de cerrar el anteproyecto' using errcode = 'CDE01';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'Datos del formulario inválidos' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_data) loop
    if not v_key = any (internal.delivery_form_fields()) then
      raise exception 'Campo desconocido en el formulario: %', v_key using errcode = '22023';
    end if;
    if p_data -> v_key <> 'null'::jsonb and (
         jsonb_typeof(p_data -> v_key) <> 'number' or (p_data ->> v_key)::numeric < 0) then
      raise exception 'El campo % debe ser un número positivo', v_key using errcode = '22023';
    end if;
  end loop;
  if (p_data ? 'solares') and p_data -> 'solares' <> 'null'::jsonb
     and (p_data ->> 'solares')::numeric not in (1, 2, 3, 4) then
    raise exception 'Los solares unidos van de 1 a 4' using errcode = '22023';
  end if;

  insert into public.delivery_forms (project_id, data, updated_by)
  values (p_project_id, jsonb_strip_nulls(p_data), app.current_user_id())
  on conflict (project_id) do update
    set data = jsonb_strip_nulls(public.delivery_forms.data || p_data),
        updated_by = excluded.updated_by,
        updated_at = now(),
        -- Un cambio después de someter obliga a someter de nuevo.
        submitted_at = null,
        submitted_by = null,
        takeoff = null
  returning * into v_row;
  return v_row;
end;
$$;

-- Somete el formulario: bloquea si falta un dato (G2); los avisos pasan (G1) y viajan al
-- Comité y al Directorio en la foto del takeoff.
create function app.submit_delivery_form(p_project_id uuid) returns public.delivery_forms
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
