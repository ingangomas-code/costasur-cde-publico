-- ==================================================================================
-- 0082 - Visor de planos DWG y de modelos IFC (ADR 0014)
--
--   1. Derivados de una versión (document_renditions): lo que el servidor genera para poder
--      verla en el navegador. El original nunca se toca y es lo que se descarga.
--        - dxf: un DWG convertido a DXF (LibreDWG).
--        - glb: un modelo IFC convertido a malla 3D (IfcOpenShell).
--        - bim: los datos de cada elemento del IFC (nivel, tipo, propiedades).
--      Estado: pendiente → listo | fallido | no disponible (el servidor no tiene la herramienta).
--      Los lee quien puede leer la versión (RLS); los guarda la API con app.save_rendition.
--   2. Categoría «Modelo BIM (IFC)» (modelo_bim): opcional en anteproyecto y en planos técnicos
--      (no es requisito mínimo de ninguna etapa).
-- ==================================================================================

-- ---------------------------------------------------------------- 1. Derivados
create table public.document_renditions (
  version_id uuid not null references public.document_versions (id) on delete restrict,
  kind text not null check (kind in ('dxf', 'glb', 'bim')),
  status text not null default 'pendiente'
    check (status in ('pendiente', 'listo', 'fallido', 'no_disponible')),
  storage_path text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  meta jsonb not null default '{}'::jsonb,
  error text check (error is null or char_length(error) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (version_id, kind),
  check (status <> 'listo' or storage_path is not null)
);

create trigger document_renditions_updated before update on public.document_renditions
  for each row execute function internal.set_updated_at();

alter table public.document_renditions enable row level security;
-- Ve el derivado quien ve la versión (la política de document_versions se aplica en la subconsulta).
create policy document_renditions_read on public.document_renditions for select to cde_app
  using (exists (select 1 from public.document_versions v where v.id = version_id));
grant select on public.document_renditions to cde_app;

-- La API registra el estado del derivado. Solo si quien llama puede leer la versión.
create function app.save_rendition(
  p_version_id uuid, p_kind text, p_status text, p_storage_path text, p_size bigint,
  p_meta jsonb, p_error text
) returns public.document_renditions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.document_renditions;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.document_versions v join public.documents d on d.id = v.document_id
     where v.id = p_version_id and app.can_access_project(d.project_id)
  ) then
    raise exception 'La versión no existe' using errcode = 'CDE04';
  end if;
  insert into public.document_renditions (version_id, kind, status, storage_path, size_bytes, meta, error)
  values (p_version_id, p_kind, p_status, p_storage_path, p_size, coalesce(p_meta, '{}'::jsonb), left(p_error, 2000))
  on conflict (version_id, kind) do update
     set status = excluded.status, storage_path = excluded.storage_path,
         size_bytes = excluded.size_bytes, meta = excluded.meta, error = excluded.error
  returning * into v_row;
  return v_row;
end;
$$;

revoke all on function app.save_rendition(uuid, text, text, text, bigint, jsonb, text) from public;
grant execute on function app.save_rendition(uuid, text, text, text, bigint, jsonb, text) to cde_app;

create index document_renditions_status_idx on public.document_renditions (status, updated_at);

-- ---------------------------------------------------------------- 2. Modelo BIM (IFC)
alter table public.documents drop constraint documents_category_check;
alter table public.documents add constraint documents_category_check check (category in (
  'autorizacion', 'legal', 'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
  'secciones', 'curvas_nivel', 'anexos', 'arquitectonico', 'estructural', 'electrico',
  'hidrosanitario', 'climatizacion', 'paisajismo', 'memoria_descriptiva', 'inicio_obra',
  'licencia', 'inspeccion', 'reporte', 'fotografia', 'cad', 'otro',
  'formulario_entrega', 'calculo_areas', 'planta_techos', 'materiales_fachada', 'perspectivas',
  'equipos_auxiliares', 'contexto_colindantes',
  'carta_directorio', 'registro_obra', 'cronograma', 'contrato_energia', 'levantamiento_limites',
  'acta_terminacion', 'as_built', 'permiso_institucional', 'comprobante_tasa',
  'modelo_bim'
));

create or replace function internal.stage_package(p_stage text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select case p_stage
    when 'anteproyecto' then array[
      'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones', 'secciones', 'curvas_nivel',
      'memoria_descriptiva', 'anexos', 'formulario_entrega', 'calculo_areas', 'planta_techos',
      'materiales_fachada', 'perspectivas', 'equipos_auxiliares', 'contexto_colindantes', 'modelo_bim'
    ]
    when 'planos_tecnicos' then array[
      'arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion', 'paisajismo',
      'memoria_descriptiva', 'contrato_energia', 'modelo_bim'
    ]
    else '{}'::text[]
  end
$function$;

-- Quién sube el modelo BIM y cuándo (antes caía en la regla del paquete de anteproyecto).
create or replace function app.can_upload_category(p_project_id uuid, p_category text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
declare
  v_phase text := app.project_phase(p_project_id);
  v_is_architect boolean := app.has_project_role(p_project_id, 'arquitecto');
  v_is_owner boolean := app.has_project_role(p_project_id, 'propietario');
  v_is_contractor boolean := app.has_project_role(p_project_id, 'contratista');
  v_is_control boolean := app.is_control(p_project_id);
  v_is_reviewer boolean := app.has_project_role(p_project_id, 'revisor');
  -- Tramitador: quien somete los paquetes de anteproyecto y planos técnicos (R1.4).
  v_is_submitter boolean := app.is_project_submitter(p_project_id);
  -- [0067] Modificación abierta con la obra activa: nuevas versiones del juego ejecutivo.
  v_modifying boolean := internal.modifying(p_project_id);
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
    -- [0082] Modelo BIM (IFC): opcional en anteproyecto y planos técnicos (y en una modificación).
    when p_category = 'modelo_bim' then
      v_is_submitter and (v_phase in ('anteproyecto', 'planos_tecnicos') or v_modifying)
    when p_category = 'memoria_descriptiva' then
      v_is_submitter and (v_phase in ('anteproyecto', 'planos_tecnicos') or v_modifying)
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_submitter and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      v_is_submitter and (v_phase in ('anteproyecto', 'planos_tecnicos') or v_modifying)
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      v_is_submitter and (v_phase = 'planos_tecnicos' or v_modifying)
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
    -- [0071] También quien tramita, el propietario o el contratista: el plano con lo existente y
    -- lo propuesto (Manual §2.4 paso 2).
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_submitter or v_is_owner or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'archivo'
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
$function$;
