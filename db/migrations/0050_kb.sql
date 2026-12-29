-- =============================================================================
-- 0050 · Base de conocimiento normativa (ADR 0008, plan de reorientación R1.0)
--
-- Esquema kb: la normativa de Costasur como datos. Sin datos personales.
-- Lo carga db/scripts/kb.mjs desde fixtures/costasur/datos/*.json (idempotente).
-- Lectura para cualquier usuario con sesión; cde_app no puede escribir.
-- =============================================================================

create extension if not exists unaccent;
create schema if not exists kb;
grant usage on schema kb to cde_app;

-- unaccent() no es IMMUTABLE; este envoltorio fija el diccionario para poder
-- usarlo en columnas generadas e índices.
create or replace function kb.unaccent_i(text)
returns text
language sql
immutable
parallel safe
strict
as $$ select public.unaccent('public.unaccent'::regdictionary, $1) $$;

create table kb.norm_documents (
  code text primary key,
  version text not null,
  title text not null,
  effective_from date,
  supersedes text,
  prevails boolean not null default false,
  file_path text not null
);

create table kb.norm_fragments (
  id text primary key,
  document_code text not null references kb.norm_documents (code) on delete restrict,
  section text not null,
  title text not null,
  page integer not null check (page > 0),
  body text not null,
  tsv tsvector generated always as (
    setweight(to_tsvector('spanish', kb.unaccent_i(title)), 'A')
    || setweight(to_tsvector('spanish', kb.unaccent_i(body)), 'B')
  ) stored
);
create index norm_fragments_document_idx on kb.norm_fragments (document_code);
create index norm_fragments_tsv_idx on kb.norm_fragments using gin (tsv);

create table kb.typologies (
  code text primary key check (code ~ '^T[0-9]$'),
  description text not null
);

create table kb.sector_rules (
  id text primary key,
  name text not null unique,
  typology text not null references kb.typologies (code) on delete restrict,
  setback_front_m numeric(5, 2) not null,
  setback_rear_m numeric(5, 2),
  setback_side_m numeric(5, 2) not null,
  max_height_m numeric(5, 2) not null,
  max_levels integer not null check (max_levels between 1 and 4),
  max_npt_m numeric(5, 2) not null,
  flat_roof_max_pct numeric(5, 2) not null,
  -- Supuesto sintético del CDE (decisión D5), no una lista oficial de Costasur.
  is_villa_point boolean not null default false,
  source text not null
);
create index sector_rules_typology_idx on kb.sector_rules (typology);

create table kb.density_rules (
  key text primary key check (key in (
    'ocupacion_max_pct', 'construccion_min_pct', 'construccion_max_pct',
    'area_verde_min_pct', 'rodamiento_max_pct'
  )),
  value numeric(6, 2) not null
);

create table kb.multi_lot_rules (
  lots integer primary key check (lots between 1 and 4),
  occupancy_max_pct numeric(5, 2) not null,
  construction_max_pct numeric(5, 2) not null,
  side_setback_factor numeric(6, 3) not null
);

create table kb.infractions (
  code text primary key,
  section text not null,
  description text not null,
  -- Monto de referencia en USD: informativo, el CDE no cobra (ADR 0008, decisión D2).
  reference_amount_usd numeric(10, 2),
  unit text not null,
  detail text,
  severity text not null check (severity in ('leve', 'media', 'grave', 'variable')),
  cde_control text not null check (cde_control in ('prevenible', 'detectable', 'externo')),
  detecting_role text not null
);
create index infractions_section_idx on kb.infractions (section);

create table kb.requirements (
  id integer generated always as identity primary key,
  phase text not null,
  requirement text not null,
  source text not null,
  cde_category text,
  cde_status text not null check (cde_status in ('cubierto', 'parcial', 'falta', 'fuera_alcance')),
  unique (phase, requirement)
);

create table kb.norm_decisions (
  id integer generated always as identity primary key,
  code text unique,
  topic text not null unique,
  convenios_2013 text not null,
  manual_2026 text not null,
  cde_rule text not null,
  status text not null check (status in ('decidido', 'provisional', 'informativo')),
  decided_by text
);

-- Reglas sueltas (calendario, multas, criterio del takeoff) como jsonb por clave.
create table kb.settings (
  key text primary key,
  value jsonb not null
);

-- Lectura: cualquier usuario con sesión. Sin políticas de escritura para cde_app.
do $$
declare
  t text;
begin
  foreach t in array array[
    'norm_documents', 'norm_fragments', 'typologies', 'sector_rules', 'density_rules',
    'multi_lot_rules', 'infractions', 'requirements', 'norm_decisions', 'settings'
  ] loop
    execute format('alter table kb.%I enable row level security', t);
    execute format(
      'create policy %I on kb.%I for select to cde_app using (app.current_user_id() is not null)',
      t || '_read', t
    );
    execute format('grant select on kb.%I to cde_app', t);
  end loop;
end $$;

grant execute on function kb.unaccent_i(text) to cde_app;

-- -----------------------------------------------------------------------------
-- Evaluación de densidad (takeoff, capa de formulario). Devuelve una fila por
-- regla: cumple | aviso | falta_dato. Fuera de norma nunca bloquea (regla G1).
-- -----------------------------------------------------------------------------
create or replace function app.evaluate_density(
  p_lot_area numeric,
  p_footprint numeric,
  p_total_construction numeric,
  p_green numeric default null,
  p_paving numeric default null,
  p_lots integer default 1
)
returns table (
  rule text,
  area_m2 numeric,
  pct numeric,
  limit_pct numeric,
  comparison text,
  result text
)
language plpgsql
stable
security invoker
set search_path = pg_catalog, kb
as $$
declare
  v_lots integer := greatest(1, least(coalesce(p_lots, 1), 4));
  v_occ numeric;
  v_cmin numeric;
  v_cmax numeric;
  v_green numeric;
  v_paving numeric;
begin
  if app.current_user_id() is null then
    raise exception 'sesión requerida' using errcode = '42501';
  end if;
  if p_lot_area is null or p_lot_area <= 0 then
    raise exception 'el área del solar debe ser positiva' using errcode = '22023';
  end if;

  select m.occupancy_max_pct, m.construction_max_pct
    into v_occ, v_cmax
    from kb.multi_lot_rules m
   where m.lots = v_lots;
  select value into v_cmin from kb.density_rules where key = 'construccion_min_pct';
  select value into v_green from kb.density_rules where key = 'area_verde_min_pct';
  select value into v_paving from kb.density_rules where key = 'rodamiento_max_pct';

  return query
  with input(rule, area, lim, cmp, ord) as (
    values
      ('ocupacion', p_footprint, v_occ, '<=', 1),
      ('construccion_max', p_total_construction, v_cmax, '<=', 2),
      ('construccion_min', p_total_construction, v_cmin, '>=', 3),
      ('area_verde', p_green, v_green, '>=', 4),
      ('rodamiento', p_paving, v_paving, '<=', 5)
  )
  select i.rule,
         i.area,
         round(i.area / p_lot_area * 100, 1),
         i.lim,
         i.cmp,
         case
           when i.area is null then 'falta_dato'
           when i.cmp = '<=' and round(i.area / p_lot_area * 100, 1) <= i.lim then 'cumple'
           when i.cmp = '>=' and round(i.area / p_lot_area * 100, 1) >= i.lim then 'cumple'
           else 'aviso'
         end
    from input i
   order by i.ord;
end;
$$;
