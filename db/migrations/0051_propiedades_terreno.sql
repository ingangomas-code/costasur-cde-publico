-- =============================================================================
-- 0051 · Propiedad: tenencia, estatus solar → villa y datos del terreno (R1.1, DA1)
--
-- * property_type pasa a ser la tenencia del Manual 2026 / Formulario 01.01:
--   solar · punto_de_villa · apartamento · townhouse.
--   terreno → solar; villa/vivienda → solar con estatus «villa».
-- * build_status: solar (sin construir) → villa (construida o declarada). El cambio
--   queda en property_events como «status_change».
-- * Datos del terreno, enlazados al sector normativo (kb.sector_rules).
-- * Retiros efectivos = los del sector (o el ajuste del solar) × factor de solares unidos.
-- =============================================================================

alter table public.properties add column build_status text not null default 'solar'
  check (build_status in ('solar', 'villa'));

alter table public.properties drop constraint properties_property_type_check;
update public.properties
   set build_status = case when property_type in ('villa', 'vivienda') then 'villa' else 'solar' end,
       property_type = 'solar';
alter table public.properties add constraint properties_property_type_check
  check (property_type in ('solar', 'punto_de_villa', 'apartamento', 'townhouse'));

alter table public.properties
  add column sector_id text references kb.sector_rules (id) on delete restrict,
  add column lot_front_m numeric(8, 2) check (lot_front_m > 0),
  add column lot_depth_m numeric(8, 2) check (lot_depth_m > 0),
  -- Polígono GeoJSON (type Polygon) del solar; aproximado si data_source lo dice.
  add column lot_polygon jsonb check (lot_polygon is null or lot_polygon ->> 'type' = 'Polygon'),
  add column adjacent_to text check (adjacent_to in ('mar', 'golf', 'lago', 'ninguno')),
  add column mean_elevation_m numeric(7, 2),
  add column elevation_drop_m numeric(6, 2) check (elevation_drop_m >= 0),
  add column neighbors text,
  add column easements text,
  add column merged_lots integer not null default 1 check (merged_lots between 1 and 4),
  -- Ajuste de retiros del solar: {"front": m, "rear": m, "side": m}; null = los del sector.
  add column setback_overrides jsonb check (
    setback_overrides is null or jsonb_typeof(setback_overrides) = 'object'
  ),
  add column cadastral_designation text;

create index properties_sector_idx on public.properties (sector_id);

-- El historial distingue el cambio de estatus solar → villa.
create or replace function internal.properties_history() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_changes jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.property_events (property_id, actor_id, event_type, changes)
    values (new.id, app.current_user_id(), 'created', jsonb_build_object('property_code', new.property_code));
    return new;
  end if;

  select jsonb_object_agg(o.key, jsonb_build_object('old', o.value, 'new', n.value))
  into v_changes
  from jsonb_each(to_jsonb(old)) o
  join jsonb_each(to_jsonb(new)) n on n.key = o.key
  where o.value is distinct from n.value
    and o.key <> 'updated_at';

  if v_changes is not null then
    insert into public.property_events (property_id, actor_id, event_type, changes)
    values (
      new.id,
      app.current_user_id(),
      case
        when v_changes ? 'owner_user_id' then 'ownership_change'
        when v_changes ? 'build_status' then 'status_change'
        else 'metadata_correction'
      end,
      v_changes
    );
  end if;
  return new;
end;
$$;

-- Retiros efectivos del activo (lectura: quien puede ver el activo).
create or replace function app.property_setbacks(p_property_id uuid)
returns table (front_m numeric, rear_m numeric, side_m numeric, side_factor numeric, source text)
language sql
stable
security invoker
set search_path = public, app, kb
as $$
  select coalesce((p.setback_overrides ->> 'front')::numeric, s.setback_front_m),
         coalesce((p.setback_overrides ->> 'rear')::numeric, s.setback_rear_m),
         round(coalesce((p.setback_overrides ->> 'side')::numeric, s.setback_side_m)
               * m.side_setback_factor, 2),
         m.side_setback_factor,
         case when p.setback_overrides is null then 'sector' else 'ajuste del solar' end
  from public.properties p
  join kb.sector_rules s on s.id = p.sector_id
  join kb.multi_lot_rules m on m.lots = p.merged_lots
  where p.id = p_property_id
$$;

-- Mensura y Legal mantienen los datos del terreno de todo el inventario: lo leen completo,
-- igual que Control de Obras.
create or replace function app.can_read_inventory() returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or app.is_governance() or app.has_role('control_obras')
      or app.has_role('mensura') or app.has_role('legal')
$$;

-- Datos del terreno: Mensura, Legal, Gobernanza y Administración. Solo columnas de
-- terreno; el resto del activo sigue siendo de Gobernanza (policy properties_update).
create or replace function app.set_property_terrain(p_property_id uuid, p_patch jsonb)
returns public.properties
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_allowed constant text[] := array[
    'sector_id', 'area_m2', 'lot_front_m', 'lot_depth_m', 'lot_polygon', 'adjacent_to',
    'mean_elevation_m', 'elevation_drop_m', 'neighbors', 'easements', 'merged_lots',
    'setback_overrides', 'cadastral_designation'
  ];
  v_key text;
  v_row public.properties;
begin
  if not (app.can_govern() or app.has_role('mensura') or app.has_role('legal')) then
    raise exception 'Solo Mensura, Legal o Gobernanza pueden corregir los datos del terreno'
      using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'No hay cambios' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if not v_key = any (v_allowed) then
      raise exception 'Campo no editable: %', v_key using errcode = '22023';
    end if;
  end loop;

  update public.properties p set
    sector_id = case when p_patch ? 'sector_id' then p_patch ->> 'sector_id' else p.sector_id end,
    area_m2 = case when p_patch ? 'area_m2' then (p_patch ->> 'area_m2')::numeric else p.area_m2 end,
    lot_front_m = case when p_patch ? 'lot_front_m' then (p_patch ->> 'lot_front_m')::numeric else p.lot_front_m end,
    lot_depth_m = case when p_patch ? 'lot_depth_m' then (p_patch ->> 'lot_depth_m')::numeric else p.lot_depth_m end,
    lot_polygon = case when p_patch ? 'lot_polygon' then nullif(p_patch -> 'lot_polygon', 'null'::jsonb) else p.lot_polygon end,
    adjacent_to = case when p_patch ? 'adjacent_to' then p_patch ->> 'adjacent_to' else p.adjacent_to end,
    mean_elevation_m = case when p_patch ? 'mean_elevation_m' then (p_patch ->> 'mean_elevation_m')::numeric else p.mean_elevation_m end,
    elevation_drop_m = case when p_patch ? 'elevation_drop_m' then (p_patch ->> 'elevation_drop_m')::numeric else p.elevation_drop_m end,
    neighbors = case when p_patch ? 'neighbors' then p_patch ->> 'neighbors' else p.neighbors end,
    easements = case when p_patch ? 'easements' then p_patch ->> 'easements' else p.easements end,
    merged_lots = case when p_patch ? 'merged_lots' then (p_patch ->> 'merged_lots')::integer else p.merged_lots end,
    setback_overrides = case when p_patch ? 'setback_overrides' then nullif(p_patch -> 'setback_overrides', 'null'::jsonb) else p.setback_overrides end,
    cadastral_designation = case when p_patch ? 'cadastral_designation' then p_patch ->> 'cadastral_designation' else p.cadastral_designation end,
    sector = case
      when p_patch ? 'sector_id' then (select s.name from kb.sector_rules s where s.id = p_patch ->> 'sector_id')
      else p.sector
    end
  where p.id = p_property_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'El activo no existe' using errcode = 'CDE04';
  end if;
  return v_row;
end;
$$;

-- Cambio de estatus solar ↔ villa: Control de Obras, Gobernanza o Administración,
-- con motivo. El CDE lo propone (R3.3); una persona lo confirma.
create or replace function app.set_property_build_status(
  p_property_id uuid,
  p_status text,
  p_reason text
)
returns public.properties
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_row public.properties;
begin
  if not (app.can_govern() or app.has_role('control_obras')) then
    raise exception 'Solo Control de Obras o Gobernanza pueden cambiar el estatus del activo'
      using errcode = '42501';
  end if;
  if p_status not in ('solar', 'villa') then
    raise exception 'Estatus inválido: %', p_status using errcode = '22023';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'Indica el motivo del cambio de estatus' using errcode = '22023';
  end if;

  update public.properties set build_status = p_status
   where id = p_property_id and build_status <> p_status
  returning * into v_row;
  if v_row.id is null then
    if not exists (select 1 from public.properties where id = p_property_id) then
      raise exception 'El activo no existe' using errcode = 'CDE04';
    end if;
    raise exception 'El activo ya tiene ese estatus' using errcode = 'CDE01';
  end if;

  -- El trigger ya registró el cambio; el motivo queda como evento aparte.
  insert into public.property_events (property_id, actor_id, event_type, changes, comment)
  values (p_property_id, app.current_user_id(), 'status_reason',
          jsonb_build_object('build_status', p_status), btrim(p_reason));
  return v_row;
end;
$$;
