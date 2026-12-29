-- ==================================================================================
-- 0086 - Espacios documentales: cargas por espacio en lugar de cargas generales
--        (decisiones del autor, 28/11/2026; ADR 0019)
--
-- 1. Catálogo de espacios (document_slots): cada documento que se espera en una etapa, con su
--    grupo (Documentos principales, Planos arquitectónicos, Planos de ingenierías, Archivos
--    adicionales), su hoja, su formato (PDF, DWG, IFC o imagen) y si es obligatorio, «si aplica»
--    (condicional) u opcional. Cada plano tiene dos espacios: el PDF, que se revisa y se sella,
--    y el DWG, que es solo para verificación y cruce.
-- 2. Cada documento queda en su espacio (documents.slot_key). Una segunda carga en el mismo
--    espacio es una versión nueva, nunca otro documento. Lo que llega por la carga de siempre
--    (por categoría) se coloca solo en su espacio, así la web actual sigue funcionando.
-- 3. «No aplica» (project_slot_waivers) para los espacios condicionales: quien tramita lo
--    marca con el motivo y Arquitectura puede deshacerlo. «Añadir otro nivel»
--    (project_slot_instances): un nivel más, con su PDF y su DWG, obligatorios.
-- 4. app.project_slots: el estado de cada espacio (falta, borrador, en revisión, observado,
--    aprobado, para cruce, desactualizado, no aplica, no exigido, opcional) y qué falta para
--    aprobar según estas reglas. Por ahora es informativo: el cambio de los requisitos de cada
--    etapa (stage_missing) a los espacios llega con la nueva pantalla del visor.
-- 5. El DWG no se revisa ni se sella: no frena la etapa como «pendiente de revisión» ni cuenta
--    como el documento que cumple un requisito (el que cumple es el PDF).
-- ==================================================================================

-- ------------------------------------------------------- 1. Catálogo de espacios
create table public.document_slots (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  stage text not null check (stage in ('anteproyecto', 'planos_tecnicos')),
  group_key text not null
    check (group_key in ('principales', 'arquitectonicos', 'ingenierias', 'adicionales')),
  sheet_key text not null check (sheet_key ~ '^[a-z0-9_]+$'),
  sheet_label text not null,
  format text not null check (format in ('pdf', 'dwg', 'ifc', 'imagen')),
  extensions text[] not null check (cardinality(extensions) > 0),
  category text not null,
  rule text not null check (rule in ('obligatorio', 'condicional', 'opcional')),
  -- Regla distinta para un tipo de trámite: {"anexo": "condicional"}.
  rule_by_type jsonb not null default '{}'::jsonb,
  -- Obligatorio solo en un punto de villa (levantamiento de linderos, Manual §2.4).
  required_when text check (required_when in ('punto_de_villa')),
  project_types text[] not null check (cardinality(project_types) > 0),
  multiple boolean not null default false,
  repeatable boolean not null default false,
  -- Para colocar en su espacio lo que llega por la carga de siempre (título del documento).
  title_pattern text,
  hint text,
  sort integer not null,
  unique (stage, sheet_key, format)
);

alter table public.document_slots enable row level security;
create policy document_slots_read on public.document_slots for select to cde_app using (true);
grant select on public.document_slots to cde_app;

-- Formatos y extensiones de cada espacio.
--   PDF: el plano que se revisa y se sella. DWG (o DXF): verificación y cruce.
insert into public.document_slots
  (key, stage, group_key, sheet_key, sheet_label, format, extensions, category, rule,
   rule_by_type, required_when, project_types, multiple, repeatable, title_pattern, hint, sort)
values
  -- ======================= Anteproyecto (obra nueva, remodelación, anexo)
  -- Documentos principales
  ('ante_formulario_pdf', 'anteproyecto', 'principales', 'formulario', 'Formulario de Entrega (01.01)',
   'pdf', '{pdf}', 'formulario_entrega', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 10),
  ('ante_linderos_pdf', 'anteproyecto', 'principales', 'linderos', 'Levantamiento de linderos (catastral)',
   'pdf', '{pdf}', 'levantamiento_limites', 'opcional', '{}', 'punto_de_villa',
   '{obra_nueva,remodelacion,anexo}', false, false, null, 'Mensura: linderos del título', 20),
  ('ante_linderos_dwg', 'anteproyecto', 'principales', 'linderos', 'Levantamiento de linderos (catastral)',
   'dwg', '{dwg,dxf}', 'levantamiento_limites', 'opcional', '{}', 'punto_de_villa',
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 21),
  ('ante_planta_general_pdf', 'anteproyecto', 'principales', 'planta_general', 'Planta general (de conjunto)',
   'pdf', '{pdf}', 'planta_conjunto', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 30),
  ('ante_planta_general_dwg', 'anteproyecto', 'principales', 'planta_general', 'Planta general (de conjunto)',
   'dwg', '{dwg,dxf}', 'planta_conjunto', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 31),
  ('ante_calculo_areas_pdf', 'anteproyecto', 'principales', 'calculo_areas', 'Cálculo de áreas',
   'pdf', '{pdf}', 'calculo_areas', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 40),
  ('ante_calculo_areas_dwg', 'anteproyecto', 'principales', 'calculo_areas', 'Cálculo de áreas',
   'dwg', '{dwg,dxf}', 'calculo_areas', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 41),
  ('ante_curvas_pdf', 'anteproyecto', 'principales', 'curvas_nivel', 'Curvas de nivel',
   'pdf', '{pdf}', 'curvas_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 50),
  ('ante_curvas_dwg', 'anteproyecto', 'principales', 'curvas_nivel', 'Curvas de nivel',
   'dwg', '{dwg,dxf}', 'curvas_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 51),
  ('ante_contexto_pdf', 'anteproyecto', 'principales', 'contexto', 'Contexto y colindantes',
   'pdf', '{pdf,jpg,jpeg,png}', 'contexto_colindantes', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, 'PDF o imagen', 60),
  ('ante_memoria_pdf', 'anteproyecto', 'principales', 'memoria', 'Memoria descriptiva',
   'pdf', '{pdf,docx}', 'memoria_descriptiva', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, 'PDF o DOCX', 70),
  -- Planos arquitectónicos
  ('ante_planta_n1_pdf', 'anteproyecto', 'arquitectonicos', 'planta_n1', 'Planta 1er nivel',
   'pdf', '{pdf}', 'planta_nivel', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 110),
  ('ante_planta_n1_dwg', 'anteproyecto', 'arquitectonicos', 'planta_n1', 'Planta 1er nivel',
   'dwg', '{dwg,dxf}', 'planta_nivel', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 111),
  ('ante_planta_n2_pdf', 'anteproyecto', 'arquitectonicos', 'planta_n2', 'Planta 2do nivel',
   'pdf', '{pdf}', 'planta_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(2do|segundo|2º|2°|2\.º|nivel 2)', null, 120),
  ('ante_planta_n2_dwg', 'anteproyecto', 'arquitectonicos', 'planta_n2', 'Planta 2do nivel',
   'dwg', '{dwg,dxf}', 'planta_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(2do|segundo|2º|2°|2\.º|nivel 2)', null, 121),
  ('ante_planta_sotano_pdf', 'anteproyecto', 'arquitectonicos', 'planta_sotano', 'Planta de sótano',
   'pdf', '{pdf}', 'planta_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, 's[óo]tano', null, 130),
  ('ante_planta_sotano_dwg', 'anteproyecto', 'arquitectonicos', 'planta_sotano', 'Planta de sótano',
   'dwg', '{dwg,dxf}', 'planta_nivel', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, 's[óo]tano', null, 131),
  ('ante_planta_extra_pdf', 'anteproyecto', 'arquitectonicos', 'planta_extra', 'Otro nivel',
   'pdf', '{pdf}', 'planta_nivel', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, true, null, null, 140),
  ('ante_planta_extra_dwg', 'anteproyecto', 'arquitectonicos', 'planta_extra', 'Otro nivel',
   'dwg', '{dwg,dxf}', 'planta_nivel', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, true, null, null, 141),
  ('ante_elevaciones_pdf', 'anteproyecto', 'arquitectonicos', 'elevaciones', 'Elevaciones',
   'pdf', '{pdf}', 'elevaciones', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 150),
  ('ante_elevaciones_dwg', 'anteproyecto', 'arquitectonicos', 'elevaciones', 'Elevaciones',
   'dwg', '{dwg,dxf}', 'elevaciones', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 151),
  ('ante_secciones_pdf', 'anteproyecto', 'arquitectonicos', 'secciones', 'Secciones',
   'pdf', '{pdf}', 'secciones', 'obligatorio', '{"anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 160),
  ('ante_secciones_dwg', 'anteproyecto', 'arquitectonicos', 'secciones', 'Secciones',
   'dwg', '{dwg,dxf}', 'secciones', 'obligatorio', '{"anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 161),
  ('ante_techos_pdf', 'anteproyecto', 'arquitectonicos', 'techos', 'Planta de techos',
   'pdf', '{pdf}', 'planta_techos', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 170),
  ('ante_techos_dwg', 'anteproyecto', 'arquitectonicos', 'techos', 'Planta de techos',
   'dwg', '{dwg,dxf}', 'planta_techos', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 171),
  ('ante_materiales_pdf', 'anteproyecto', 'arquitectonicos', 'materiales', 'Materiales de fachada',
   'pdf', '{pdf}', 'materiales_fachada', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 180),
  ('ante_equipos_pdf', 'anteproyecto', 'arquitectonicos', 'equipos', 'Equipos auxiliares',
   'pdf', '{pdf}', 'equipos_auxiliares', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 190),
  ('ante_equipos_dwg', 'anteproyecto', 'arquitectonicos', 'equipos', 'Equipos auxiliares',
   'dwg', '{dwg,dxf}', 'equipos_auxiliares', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 191),
  -- Planos de ingenierías (en anteproyecto solo el paisajismo, opcional)
  ('ante_paisajismo_pdf', 'anteproyecto', 'ingenierias', 'paisajismo', 'Paisajismo',
   'pdf', '{pdf}', 'paisajismo', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 210),
  ('ante_paisajismo_dwg', 'anteproyecto', 'ingenierias', 'paisajismo', 'Paisajismo',
   'dwg', '{dwg,dxf}', 'paisajismo', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 211),
  -- Archivos adicionales
  ('ante_renders', 'anteproyecto', 'adicionales', 'renders', 'Imágenes y renders',
   'imagen', '{jpg,jpeg,png,webp,pdf}', 'perspectivas', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', true, false, null, 'JPG, PNG o PDF', 310),
  ('ante_dwg_extra', 'anteproyecto', 'adicionales', 'dwg_extra', 'DWG adicionales',
   'dwg', '{dwg,dxf}', 'cad', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', true, false, null, 'Archivos AutoCAD', 320),
  ('ante_bim', 'anteproyecto', 'adicionales', 'bim', 'Modelo BIM',
   'ifc', '{ifc}', 'modelo_bim', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, 'IFC', 330),
  ('ante_anexos', 'anteproyecto', 'adicionales', 'anexos', 'Otros documentos',
   'pdf', '{pdf,docx,jpg,jpeg,png}', 'anexos', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', true, false, null, 'PDF, DOCX o imagen', 340),

  -- ======================= Planos técnicos (obra nueva, remodelación, anexo y paneles)
  -- Documentos principales
  ('tec_memoria_pdf', 'planos_tecnicos', 'principales', 'memoria', 'Memoria descriptiva',
   'pdf', '{pdf,docx}', 'memoria_descriptiva', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', false, false, null, 'PDF o DOCX', 1010),
  ('tec_contrato_pdf', 'planos_tecnicos', 'principales', 'contrato_energia', 'Contrato de energía',
   'pdf', '{pdf}', 'contrato_energia', 'obligatorio', '{}', null,
   '{paneles_solares}', false, false, null, null, 1020),
  -- Planos arquitectónicos (juego ejecutivo)
  ('tec_planta_n1_pdf', 'planos_tecnicos', 'arquitectonicos', 'planta_n1', 'Planta 1er nivel',
   'pdf', '{pdf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1110),
  ('tec_planta_n1_dwg', 'planos_tecnicos', 'arquitectonicos', 'planta_n1', 'Planta 1er nivel',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1111),
  ('tec_planta_n2_pdf', 'planos_tecnicos', 'arquitectonicos', 'planta_n2', 'Planta 2do nivel',
   'pdf', '{pdf}', 'arquitectonico', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(2do|segundo|2º|2°|2\.º|nivel 2)', null, 1120),
  ('tec_planta_n2_dwg', 'planos_tecnicos', 'arquitectonicos', 'planta_n2', 'Planta 2do nivel',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(2do|segundo|2º|2°|2\.º|nivel 2)', null, 1121),
  ('tec_planta_sotano_pdf', 'planos_tecnicos', 'arquitectonicos', 'planta_sotano', 'Planta de sótano',
   'pdf', '{pdf}', 'arquitectonico', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, 's[óo]tano', null, 1130),
  ('tec_planta_sotano_dwg', 'planos_tecnicos', 'arquitectonicos', 'planta_sotano', 'Planta de sótano',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, 's[óo]tano', null, 1131),
  ('tec_planta_extra_pdf', 'planos_tecnicos', 'arquitectonicos', 'planta_extra', 'Otro nivel',
   'pdf', '{pdf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, true, null, null, 1140),
  ('tec_planta_extra_dwg', 'planos_tecnicos', 'arquitectonicos', 'planta_extra', 'Otro nivel',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, true, null, null, 1141),
  ('tec_elevaciones_pdf', 'planos_tecnicos', 'arquitectonicos', 'elevaciones', 'Elevaciones',
   'pdf', '{pdf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(elevaci|fachada)', null, 1150),
  ('tec_elevaciones_dwg', 'planos_tecnicos', 'arquitectonicos', 'elevaciones', 'Elevaciones',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(elevaci|fachada)', null, 1151),
  ('tec_secciones_pdf', 'planos_tecnicos', 'arquitectonicos', 'secciones', 'Secciones',
   'pdf', '{pdf}', 'arquitectonico', 'obligatorio', '{"anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(secci|corte)', null, 1160),
  ('tec_secciones_dwg', 'planos_tecnicos', 'arquitectonicos', 'secciones', 'Secciones',
   'dwg', '{dwg,dxf}', 'arquitectonico', 'obligatorio', '{"anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, '(secci|corte)', null, 1161),
  -- Planos de ingenierías
  ('tec_estructural_pdf', 'planos_tecnicos', 'ingenierias', 'estructural', 'Estructural',
   'pdf', '{pdf}', 'estructural', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1210),
  ('tec_estructural_dwg', 'planos_tecnicos', 'ingenierias', 'estructural', 'Estructural',
   'dwg', '{dwg,dxf}', 'estructural', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1211),
  ('tec_electrico_pdf', 'planos_tecnicos', 'ingenierias', 'electrico', 'Eléctrico',
   'pdf', '{pdf}', 'electrico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', false, false, null, null, 1220),
  ('tec_electrico_dwg', 'planos_tecnicos', 'ingenierias', 'electrico', 'Eléctrico',
   'dwg', '{dwg,dxf}', 'electrico', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', false, false, null, null, 1221),
  ('tec_sanitario_pdf', 'planos_tecnicos', 'ingenierias', 'sanitario', 'Sanitario',
   'pdf', '{pdf}', 'hidrosanitario', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1230),
  ('tec_sanitario_dwg', 'planos_tecnicos', 'ingenierias', 'sanitario', 'Sanitario',
   'dwg', '{dwg,dxf}', 'hidrosanitario', 'obligatorio', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1231),
  ('tec_climatizacion_pdf', 'planos_tecnicos', 'ingenierias', 'climatizacion', 'Climatización',
   'pdf', '{pdf}', 'climatizacion', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1240),
  ('tec_climatizacion_dwg', 'planos_tecnicos', 'ingenierias', 'climatizacion', 'Climatización',
   'dwg', '{dwg,dxf}', 'climatizacion', 'condicional', '{}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1241),
  ('tec_paisajismo_pdf', 'planos_tecnicos', 'ingenierias', 'paisajismo', 'Paisajismo',
   'pdf', '{pdf}', 'paisajismo', 'obligatorio',
   '{"remodelacion": "condicional", "anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1250),
  ('tec_paisajismo_dwg', 'planos_tecnicos', 'ingenierias', 'paisajismo', 'Paisajismo',
   'dwg', '{dwg,dxf}', 'paisajismo', 'obligatorio',
   '{"remodelacion": "condicional", "anexo": "condicional"}', null,
   '{obra_nueva,remodelacion,anexo}', false, false, null, null, 1251),
  -- Archivos adicionales
  ('tec_renders', 'planos_tecnicos', 'adicionales', 'renders', 'Imágenes y renders',
   'imagen', '{jpg,jpeg,png,webp,pdf}', 'otro', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', true, false, null, 'JPG, PNG o PDF', 1310),
  ('tec_dwg_extra', 'planos_tecnicos', 'adicionales', 'dwg_extra', 'DWG adicionales',
   'dwg', '{dwg,dxf}', 'cad', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', true, false, null, 'Archivos AutoCAD', 1320),
  ('tec_bim', 'planos_tecnicos', 'adicionales', 'bim', 'Modelo BIM',
   'ifc', '{ifc}', 'modelo_bim', 'opcional', '{}', null,
   '{obra_nueva,remodelacion,anexo,paneles_solares}', false, false, null, 'IFC', 1330);

-- ------------------------------------------------------- 2. Niveles añadidos y «no aplica»
create table public.project_slot_instances (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  stage text not null check (stage in ('anteproyecto', 'planos_tecnicos')),
  sheet_key text not null,
  label text not null check (char_length(trim(label)) between 1 and 60),
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete restrict
);
create index project_slot_instances_project_idx on public.project_slot_instances (project_id, stage);
create index project_slot_instances_created_by_idx on public.project_slot_instances (created_by);
create index project_slot_instances_archived_by_idx on public.project_slot_instances (archived_by);
create unique index project_slot_instances_label_key on public.project_slot_instances
  (project_id, stage, sheet_key, lower(trim(label))) where archived_at is null;

create table public.project_slot_waivers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  stage text not null check (stage in ('anteproyecto', 'planos_tecnicos')),
  sheet_key text not null,
  reason text not null check (char_length(trim(reason)) between 3 and 500),
  waived_by uuid not null references public.profiles (id) on delete restrict,
  waived_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete restrict,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 500)
);
create index project_slot_waivers_project_idx on public.project_slot_waivers (project_id, stage);
create index project_slot_waivers_waived_by_idx on public.project_slot_waivers (waived_by);
create index project_slot_waivers_revoked_by_idx on public.project_slot_waivers (revoked_by);
create unique index project_slot_waivers_active_key on public.project_slot_waivers
  (project_id, stage, sheet_key) where revoked_at is null;

alter table public.project_slot_instances enable row level security;
alter table public.project_slot_waivers enable row level security;
create policy project_slot_instances_read on public.project_slot_instances for select to cde_app
  using (app.can_access_project(project_id));
create policy project_slot_waivers_read on public.project_slot_waivers for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_slot_instances, public.project_slot_waivers to cde_app;

-- ------------------------------------------------------- 3. Cada documento en su espacio
alter table public.documents
  add column slot_key text references public.document_slots (key) on delete restrict,
  add column slot_instance_id uuid references public.project_slot_instances (id) on delete restrict;
create index documents_slot_idx on public.documents (project_id, slot_key) where slot_key is not null;
create index documents_slot_key_idx on public.documents (slot_key);
create index documents_slot_instance_idx on public.documents (slot_instance_id);

-- Orden de las fases (para saber si la etapa de un espacio está en curso, cerrada o por venir).
create function internal.slot_phase_rank(p_phase text) returns integer
language sql immutable parallel safe
as $$
  select case p_phase
    when 'autorizacion_inicial' then 1
    when 'anteproyecto' then 2
    when 'revision_tecnica' then 3
    when 'directorio' then 4
    when 'planos_tecnicos' then 5
    when 'inicio_obra' then 6
    when 'obra_activa' then 7
    when 'cierre' then 8
    when 'archivo' then 9
  end
$$;

-- actual · cerrada · futura. Con una modificación abierta en obra, planos técnicos se reabre.
create function internal.slot_stage_state(p_project_id uuid, p_stage text) returns text
language plpgsql stable security definer set search_path = public, internal
as $$
declare
  v_phase text := (select phase from public.projects where id = p_project_id);
  v_rank integer := internal.slot_phase_rank(v_phase);
  v_stage_rank integer := internal.slot_phase_rank(p_stage);
begin
  if p_stage = 'planos_tecnicos' and internal.modifying(p_project_id) then
    return 'actual';
  end if;
  return case
    when v_rank = v_stage_rank then 'actual'
    when v_rank > v_stage_rank then 'cerrada'
    else 'futura'
  end;
end;
$$;

-- Regla efectiva de un espacio en un expediente.
create function internal.slot_rule(p_slot_key text, p_project_id uuid) returns text
language sql stable security definer set search_path = public, internal
as $$
  select case
    when s.required_when = 'punto_de_villa' then
      case when internal.boundary_required(p_project_id) then 'obligatorio' else 'opcional' end
    else coalesce(s.rule_by_type ->> p.project_type, s.rule)
  end
  from public.document_slots s, public.projects p
  where s.key = p_slot_key and p.id = p_project_id
$$;

create function internal.file_extension(p_filename text) returns text
language sql immutable parallel safe
as $$
  select lower(substring(p_filename from '\.([A-Za-z0-9]+)$'))
$$;

-- El DWG de un plano es para verificación y cruce: no se revisa ni se sella.
create function internal.is_cross_slot(p_slot_key text) returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select s.format = 'dwg' and not s.multiple
                   from public.document_slots s where s.key = p_slot_key), false)
$$;

-- Documento vivo (no archivado) más reciente de un espacio.
create function internal.slot_live_document(p_project_id uuid, p_slot_key text, p_instance_id uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select d.id from public.documents d
  where d.project_id = p_project_id and d.slot_key = p_slot_key
    and d.slot_instance_id is not distinct from p_instance_id
    and d.cde_state <> 'archive'
  order by d.created_at desc, d.id desc
  limit 1
$$;

create function internal.slot_waived(p_project_id uuid, p_stage text, p_sheet_key text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.project_slot_waivers w
                 where w.project_id = p_project_id and w.stage = p_stage
                   and w.sheet_key = p_sheet_key and w.revoked_at is null)
$$;

-- Espacio para lo que llega por la carga de siempre (categoría, formato y título). Si el título
-- nombra una hoja concreta (2do nivel, sótano, elevaciones…) va a esa; si no, a la general.
create function internal.guess_slot(p_document_id uuid, p_filename text) returns text
language plpgsql stable security definer set search_path = public, internal
as $$
declare
  v_doc public.documents;
  v_type text;
  v_phase text;
  v_stage text;
  v_ext text := internal.file_extension(p_filename);
  v_title text;
  v_specific boolean;
  v_key text;
begin
  select * into v_doc from public.documents where id = p_document_id;
  select project_type, phase into v_type, v_phase from public.projects where id = v_doc.project_id;
  v_title := lower(v_doc.title);
  v_stage := case when internal.slot_phase_rank(v_phase) >= 5 then 'planos_tecnicos' else 'anteproyecto' end;

  -- ¿El título nombra una hoja con patrón de su categoría?
  v_specific := exists (
    select 1 from public.document_slots s
    where s.category = v_doc.category and v_type = any (s.project_types)
      and s.title_pattern is not null and v_title ~ s.title_pattern
  );

  select s.key into v_key
  from public.document_slots s
  where s.category = v_doc.category
    and v_type = any (s.project_types)
    and v_ext = any (s.extensions)
    and not s.repeatable
    and (case when v_specific then s.title_pattern is not null and v_title ~ s.title_pattern
              else s.title_pattern is null end)
    and not internal.slot_waived(v_doc.project_id, s.stage, s.sheet_key)
    and (s.multiple or internal.slot_live_document(v_doc.project_id, s.key, null) is null)
  order by (s.stage = v_stage) desc, s.sort
  limit 1;
  return v_key;
end;
$$;

-- Coloca un documento en el espacio elegido (carga por espacio). Valida formato, tipo de
-- trámite, nivel añadido, «no aplica» y que el espacio no tenga ya su documento.
create function internal.assign_slot(p_document_id uuid, p_slot_key text, p_instance_id uuid, p_filename text)
returns void
language plpgsql security definer set search_path = public, internal
as $$
declare
  v_doc public.documents;
  v_slot public.document_slots;
  v_type text;
  v_instance public.project_slot_instances;
begin
  select * into v_doc from public.documents where id = p_document_id;
  select * into v_slot from public.document_slots where key = p_slot_key;
  if v_slot.key is null then
    raise exception 'El espacio no existe' using errcode = 'CDE04';
  end if;
  select project_type into v_type from public.projects where id = v_doc.project_id;
  if not (v_type = any (v_slot.project_types)) then
    raise exception 'Ese espacio no corresponde a este tipo de trámite' using errcode = 'CDE01';
  end if;
  if v_slot.category <> v_doc.category then
    raise exception 'El documento no es de la categoría del espacio' using errcode = 'CDE01';
  end if;
  if not (internal.file_extension(p_filename) = any (v_slot.extensions)) then
    raise exception 'Este espacio solo admite: %', upper(array_to_string(v_slot.extensions, ', '))
      using errcode = 'CDE01';
  end if;
  if v_slot.repeatable then
    select * into v_instance from public.project_slot_instances
    where id = p_instance_id and project_id = v_doc.project_id and stage = v_slot.stage
      and sheet_key = v_slot.sheet_key and archived_at is null;
    if v_instance.id is null then
      raise exception 'Indica el nivel añadido al que va el archivo' using errcode = 'CDE01';
    end if;
  elsif p_instance_id is not null then
    raise exception 'Ese espacio no es de un nivel añadido' using errcode = 'CDE01';
  end if;
  if internal.slot_waived(v_doc.project_id, v_slot.stage, v_slot.sheet_key) then
    raise exception 'Ese espacio está marcado «no aplica»: deshazlo antes de cargar'
      using errcode = 'CDE01';
  end if;
  if not v_slot.multiple
     and internal.slot_live_document(v_doc.project_id, v_slot.key, p_instance_id) is not null then
    raise exception 'Ese espacio ya tiene su documento: sube una versión nueva' using errcode = 'CDE01';
  end if;
  update public.documents set slot_key = v_slot.key, slot_instance_id = p_instance_id
  where id = p_document_id;
end;
$$;

-- Al llegar la v1 de un documento: al espacio elegido (app.slot_key, lo fija la API) o al que le
-- toca por categoría, formato y título. En las versiones siguientes, el formato del espacio.
create function internal.document_slot_on_version() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
declare
  v_doc public.documents;
  v_key text;
  v_instance uuid;
  v_extensions text[];
begin
  select * into v_doc from public.documents where id = new.document_id;
  if new.version_number = 1 and v_doc.slot_key is null then
    v_key := nullif(current_setting('app.slot_key', true), '');
    if v_key is not null then
      v_instance := nullif(current_setting('app.slot_instance_id', true), '')::uuid;
      perform set_config('app.slot_key', '', true);
      perform set_config('app.slot_instance_id', '', true);
      perform internal.assign_slot(v_doc.id, v_key, v_instance, new.original_filename);
    else
      v_key := internal.guess_slot(v_doc.id, new.original_filename);
      if v_key is not null then
        update public.documents set slot_key = v_key where id = v_doc.id;
      end if;
    end if;
  elsif v_doc.slot_key is not null then
    select extensions into v_extensions from public.document_slots where key = v_doc.slot_key;
    if not (internal.file_extension(new.original_filename) = any (v_extensions)) then
      raise exception 'Este espacio solo admite: %', upper(array_to_string(v_extensions, ', '))
        using errcode = 'CDE01';
    end if;
  end if;
  return null;
end;
$$;

create trigger document_versions_slot after insert on public.document_versions
  for each row execute function internal.document_slot_on_version();

-- El DWG no se revisa ni se sella: se revisa el PDF de la misma hoja.
create function internal.reviews_not_on_cross() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
begin
  if exists (select 1 from public.document_versions v
             join public.documents d on d.id = v.document_id
             where v.id = new.document_version_id and internal.is_cross_slot(d.slot_key)) then
    raise exception 'El DWG es para verificación y cruce: se revisa y se sella el PDF de la misma hoja'
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger reviews_not_on_cross before insert on public.reviews
  for each row execute function internal.reviews_not_on_cross();

-- Relleno: los documentos que ya existen van a su espacio (los más antiguos primero). No se
-- borra ni se cambia nada más; lo que no encaja queda sin espacio («otros documentos»).
do $$
declare
  r record;
  v_key text;
begin
  for r in
    select d.id, v.original_filename
    from public.documents d
    join public.document_versions v on v.document_id = d.id and v.version_number = 1
    where d.slot_key is null and d.cde_state <> 'archive'
    order by d.created_at, d.id
  loop
    v_key := internal.guess_slot(r.id, r.original_filename);
    if v_key is not null then
      update public.documents set slot_key = v_key where id = r.id;
    end if;
  end loop;
end;
$$;

-- ------------------------------------------------------- 4. Estado de los espacios
-- Espacio al que va una carga: el documento vivo (si ya lo tiene: versión nueva), la categoría
-- y el título con que se registra.
create function app.slot_target(p_project_id uuid, p_slot_key text, p_instance_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_slot public.document_slots;
  v_type text;
  v_instance public.project_slot_instances;
  v_label text;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_slot from public.document_slots where key = p_slot_key;
  if v_slot.key is null then
    raise exception 'El espacio no existe' using errcode = 'CDE04';
  end if;
  select project_type into v_type from public.projects where id = p_project_id;
  if not (v_type = any (v_slot.project_types)) then
    raise exception 'Ese espacio no corresponde a este tipo de trámite' using errcode = 'CDE01';
  end if;
  v_label := v_slot.sheet_label;
  if v_slot.repeatable then
    select * into v_instance from public.project_slot_instances
    where id = p_instance_id and project_id = p_project_id and stage = v_slot.stage
      and sheet_key = v_slot.sheet_key and archived_at is null;
    if v_instance.id is null then
      raise exception 'Indica el nivel añadido al que va el archivo' using errcode = 'CDE01';
    end if;
    v_label := case when lower(v_instance.label) like 'planta%' then v_instance.label
                    else 'Planta ' || v_instance.label end;
  end if;
  return jsonb_build_object(
    'document_id', case when v_slot.multiple then null
                        else internal.slot_live_document(p_project_id, v_slot.key, p_instance_id) end,
    'category', v_slot.category,
    'format', v_slot.format,
    'title', v_label || case v_slot.format when 'pdf' then ' · PDF' when 'dwg' then ' · DWG'
                                           when 'ifc' then ' · IFC' else '' end
  );
end;
$$;

-- Todo lo que dibuja la columna izquierda del visor: cada espacio con su estado y sus
-- documentos, qué falta para aprobar la etapa en curso y qué puede hacer quien consulta.
create function app.project_slots(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_internal boolean;
  v_submitter boolean;
  v_slots jsonb;
  v_missing jsonb;
  v_stages jsonb;
  v_unassigned jsonb;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  v_internal := app.can_see_internal(p_project_id);
  v_submitter := app.is_admin() or app.is_project_submitter(p_project_id);

  with base as (
    select s.*, null::uuid as instance_id, null::text as instance_label
    from public.document_slots s
    where v_project.project_type = any (s.project_types) and not s.repeatable
    union all
    select s.*, i.id, i.label
    from public.document_slots s
    join public.project_slot_instances i
      on i.project_id = p_project_id and i.stage = s.stage and i.sheet_key = s.sheet_key
     and i.archived_at is null
    where v_project.project_type = any (s.project_types) and s.repeatable
  ),
  calc as (
    select b.*,
           internal.slot_stage_state(p_project_id, b.stage) as stage_state,
           internal.slot_rule(b.key, p_project_id) as eff_rule,
           w.reason as waiver_reason, w.waived_at, wp.display_name as waived_by_name,
           main.id as doc_id, main.cde_state as doc_state, mv.version_number as doc_version,
           mv.rejected_at as doc_rejected,
           pdf.version_number as pdf_version,
           coalesce(docs.items, '[]'::jsonb) as documents
    from base b
    left join public.project_slot_waivers w
      on w.project_id = p_project_id and w.stage = b.stage and w.sheet_key = b.sheet_key
     and w.revoked_at is null
    left join public.profiles wp on wp.id = w.waived_by
    left join lateral (
      select d.* from public.documents d
      where d.project_id = p_project_id and d.slot_key = b.key
        and d.slot_instance_id is not distinct from b.instance_id and d.cde_state <> 'archive'
      order by d.created_at desc, d.id desc limit 1
    ) main on true
    left join public.document_versions mv on mv.id = main.current_version_id
    left join lateral (
      select v2.version_number
      from public.documents d2
      join public.document_slots s2 on s2.key = d2.slot_key
      join public.document_versions v2 on v2.id = d2.current_version_id
      where d2.project_id = p_project_id and s2.stage = b.stage and s2.sheet_key = b.sheet_key
        and s2.format = 'pdf' and d2.slot_instance_id is not distinct from b.instance_id
        and d2.cde_state <> 'archive'
      order by d2.created_at desc limit 1
    ) pdf on b.format = 'dwg' and not b.multiple
    left join lateral (
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'title', d.title, 'cde_state', d.cde_state,
               'version_id', v.id, 'version_number', v.version_number,
               'filename', v.original_filename, 'mime_type', v.mime_type,
               'uploaded_at', v.created_at, 'rejection_reason', v.rejection_reason,
               'open_annotations', case when v_internal then (
                  select count(*) from public.document_annotations a
                  where a.document_version_id = v.id and a.status = 'open') else 0 end)
             order by d.created_at desc, d.id desc) as items
      from public.documents d
      join public.document_versions v on v.id = d.current_version_id
      where d.project_id = p_project_id and d.slot_key = b.key
        and d.slot_instance_id is not distinct from b.instance_id and d.cde_state <> 'archive'
        and (v_internal or d.visible_to_owner)
    ) docs on true
  ),
  shaped as (
    select c.*,
      case
        when c.waiver_reason is not null then 'no_aplica'
        when c.doc_id is null and c.stage_state = 'cerrada' then 'no_exigido'
        when c.doc_id is null and c.eff_rule = 'opcional' then 'opcional'
        when c.doc_id is null then 'falta'
        when c.multiple or c.format in ('ifc', 'imagen') then 'cargado'
        when c.format = 'dwg' and c.pdf_version is not null and c.pdf_version > c.doc_version
          then 'desactualizado'
        when c.format = 'dwg' then 'para_cruce'
        when c.doc_state = 'published' then 'aprobado'
        when c.doc_state = 'shared' then 'en_revision'
        when c.doc_rejected is not null then 'observado'
        else 'borrador'
      end as status,
      coalesce(c.instance_label, c.sheet_label) as label
    from calc c
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'key', s.key, 'stage', s.stage, 'stage_state', s.stage_state, 'group', s.group_key,
      'sheet_key', s.sheet_key, 'label', s.label, 'format', s.format, 'extensions', s.extensions,
      'category', s.category, 'rule', s.eff_rule, 'multiple', s.multiple,
      'repeatable', s.repeatable, 'instance_id', s.instance_id, 'hint', s.hint, 'sort', s.sort,
      'status', s.status,
      'waiver', case when s.waiver_reason is null then null else jsonb_build_object(
        'reason', s.waiver_reason, 'waived_at', s.waived_at, 'waived_by', s.waived_by_name) end,
      'pdf_version', s.pdf_version,
      'documents', s.documents,
      'can_upload', s.stage_state = 'actual' and s.status <> 'no_aplica'
                    and app.can_upload_category(p_project_id, s.category)
    ) order by internal.slot_phase_rank(s.stage),
               array_position(array['principales', 'arquitectonicos', 'ingenierias', 'adicionales'], s.group_key),
               s.sort, s.instance_label), '[]'::jsonb),
    coalesce(jsonb_agg(
      case
        when s.status = 'falta' then format('Falta el %s de %s%s', upper(s.format), s.label,
               case when s.eff_rule = 'condicional' then ' (o márcalo «no aplica»)' else '' end)
        else format('El DWG de %s va por la v%s y el PDF por la v%s', s.label, s.doc_version, s.pdf_version)
      end order by array_position(array['principales', 'arquitectonicos', 'ingenierias', 'adicionales'], s.group_key), s.sort)
      filter (where s.stage_state = 'actual' and not s.multiple
                and ((s.status = 'falta' and s.eff_rule in ('obligatorio', 'condicional'))
                     or s.status = 'desactualizado')), '[]'::jsonb)
  into v_slots, v_missing
  from shaped s;

  select coalesce(jsonb_agg(jsonb_build_object(
           'stage', st.stage,
           'state', internal.slot_stage_state(p_project_id, st.stage),
           'can_waive', internal.slot_stage_state(p_project_id, st.stage) = 'actual' and v_submitter,
           'can_revoke_waiver', internal.slot_stage_state(p_project_id, st.stage) = 'actual'
                                and (v_submitter or internal.is_arquitectura(p_project_id)),
           'can_add_level', internal.slot_stage_state(p_project_id, st.stage) = 'actual' and exists (
              select 1 from public.document_slots r
              where r.stage = st.stage and r.repeatable and v_project.project_type = any (r.project_types)
                and app.can_upload_category(p_project_id, r.category)))
         order by internal.slot_phase_rank(st.stage)), '[]'::jsonb)
  into v_stages
  from (select distinct s.stage from public.document_slots s
        where v_project.project_type = any (s.project_types)) st;

  -- Documentos de las etapas de planos que no ocupan un espacio (cargas anteriores).
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category,
                                               'cde_state', d.cde_state)
                            order by d.created_at), '[]'::jsonb)
  into v_unassigned
  from public.documents d
  where d.project_id = p_project_id and d.slot_key is null and d.cde_state <> 'archive'
    and d.category = any (internal.stage_package('anteproyecto') || internal.stage_package('planos_tecnicos'))
    and (v_internal or d.visible_to_owner);

  return jsonb_build_object(
    'project_id', p_project_id,
    'project_type', v_project.project_type,
    'phase', v_project.phase,
    'stages', v_stages,
    'slots', v_slots,
    'missing', v_missing,
    'unassigned', v_unassigned
  );
end;
$$;

-- ------------------------------------------------------- 5. «No aplica» y niveles añadidos
create function app.waive_slot(p_project_id uuid, p_stage text, p_sheet_key text, p_reason text)
returns public.project_slot_waivers
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_slot text;
  v_label text;
  v_row public.project_slot_waivers;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or app.is_project_submitter(p_project_id)) then
    raise exception 'Solo quien tramita el expediente marca un espacio como «no aplica»'
      using errcode = '42501';
  end if;
  select s.key, s.sheet_label into v_slot, v_label from public.document_slots s
  where s.stage = p_stage and s.sheet_key = p_sheet_key and not s.repeatable
    and v_project.project_type = any (s.project_types)
  order by s.sort limit 1;
  if v_slot is null then
    raise exception 'El espacio no existe' using errcode = 'CDE04';
  end if;
  if internal.slot_stage_state(p_project_id, p_stage) <> 'actual' then
    raise exception 'Solo se marca «no aplica» en la etapa en curso' using errcode = 'CDE01';
  end if;
  if internal.slot_rule(v_slot, p_project_id) <> 'condicional' then
    raise exception 'Solo un espacio «si aplica» se puede marcar como «no aplica»' using errcode = 'CDE01';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Indica el motivo' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.documents d join public.document_slots s on s.key = d.slot_key
             where d.project_id = p_project_id and s.stage = p_stage and s.sheet_key = p_sheet_key
               and d.cde_state <> 'archive') then
    raise exception 'Ese espacio ya tiene archivos: archívalos antes de marcarlo «no aplica»'
      using errcode = 'CDE01';
  end if;
  if internal.slot_waived(p_project_id, p_stage, p_sheet_key) then
    raise exception 'Ese espacio ya está marcado «no aplica»' using errcode = 'CDE01';
  end if;

  insert into public.project_slot_waivers (project_id, stage, sheet_key, reason, waived_by)
  values (p_project_id, p_stage, p_sheet_key, trim(p_reason), app.current_user_id())
  returning * into v_row;
  perform internal.record_event(p_project_id, 'slot_waived', null, 'no_aplica', 'project', p_project_id,
    trim(p_reason), jsonb_build_object('stage', p_stage, 'sheet', p_sheet_key, 'label', v_label), false);
  return v_row;
end;
$$;

-- Lo deshace quien tramita o Arquitectura (que puede rechazar un «no aplica» en la revisión).
create function app.revoke_slot_waiver(p_project_id uuid, p_stage text, p_sheet_key text, p_reason text)
returns public.project_slot_waivers
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_slot_waivers;
  v_submitter boolean;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  v_submitter := app.is_admin() or app.is_project_submitter(p_project_id);
  if not (v_submitter or internal.is_arquitectura(p_project_id)) then
    raise exception 'Solo quien tramita o Arquitectura deshacen un «no aplica»' using errcode = '42501';
  end if;
  if not v_submitter and char_length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Indica por qué sí aplica' using errcode = 'CDE01';
  end if;
  if internal.slot_stage_state(p_project_id, p_stage) <> 'actual' then
    raise exception 'Solo se cambia en la etapa en curso' using errcode = 'CDE01';
  end if;
  update public.project_slot_waivers
  set revoked_at = now(), revoked_by = app.current_user_id(), revoke_reason = nullif(trim(p_reason), '')
  where project_id = p_project_id and stage = p_stage and sheet_key = p_sheet_key and revoked_at is null
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Ese espacio no está marcado «no aplica»' using errcode = 'CDE04';
  end if;
  perform internal.record_event(p_project_id, 'slot_waiver_revoked', 'no_aplica', null, 'project', p_project_id,
    nullif(trim(p_reason), ''), jsonb_build_object('stage', p_stage, 'sheet', p_sheet_key), false);
  return v_row;
end;
$$;

create function app.add_slot_level(p_project_id uuid, p_stage text, p_label text)
returns public.project_slot_instances
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_slot public.document_slots;
  v_row public.project_slot_instances;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_slot from public.document_slots s
  where s.stage = p_stage and s.repeatable and v_project.project_type = any (s.project_types)
  order by s.sort limit 1;
  if v_slot.key is null then
    raise exception 'Esta etapa no admite niveles añadidos' using errcode = 'CDE01';
  end if;
  if internal.slot_stage_state(p_project_id, p_stage) <> 'actual'
     or not app.can_upload_category(p_project_id, v_slot.category) then
    raise exception 'No puedes añadir niveles en este momento del expediente' using errcode = '42501';
  end if;
  if char_length(trim(coalesce(p_label, ''))) not between 1 and 60 then
    raise exception 'Indica el nombre del nivel (máximo 60 caracteres)' using errcode = 'CDE01';
  end if;
  if exists (select 1 from public.project_slot_instances i
             where i.project_id = p_project_id and i.stage = p_stage and i.sheet_key = v_slot.sheet_key
               and lower(trim(i.label)) = lower(trim(p_label)) and i.archived_at is null) then
    raise exception 'Ya hay un nivel con ese nombre' using errcode = 'CDE01';
  end if;

  insert into public.project_slot_instances (project_id, stage, sheet_key, label, created_by)
  values (p_project_id, p_stage, v_slot.sheet_key, trim(p_label), app.current_user_id())
  returning * into v_row;
  perform internal.record_event(p_project_id, 'slot_level_added', null, null, 'project', p_project_id,
    v_row.label, jsonb_build_object('stage', p_stage, 'instance_id', v_row.id), false);
  return v_row;
end;
$$;

-- Un nivel añadido se quita mientras está vacío; si ya tiene archivos, se archivan antes.
create function app.remove_slot_level(p_instance_id uuid)
returns public.project_slot_instances
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row public.project_slot_instances;
  v_category text;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.project_slot_instances where id = p_instance_id for update;
  if v_row.id is null or v_row.archived_at is not null or not app.can_access_project(v_row.project_id) then
    raise exception 'El nivel no existe' using errcode = 'CDE04';
  end if;
  select category into v_category from public.document_slots
  where stage = v_row.stage and sheet_key = v_row.sheet_key limit 1;
  if internal.slot_stage_state(v_row.project_id, v_row.stage) <> 'actual'
     or not app.can_upload_category(v_row.project_id, v_category) then
    raise exception 'No puedes quitar niveles en este momento del expediente' using errcode = '42501';
  end if;
  if exists (select 1 from public.documents d
             where d.slot_instance_id = p_instance_id and d.cde_state <> 'archive') then
    raise exception 'Ese nivel ya tiene archivos: archívalos antes de quitarlo' using errcode = 'CDE01';
  end if;
  update public.project_slot_instances set archived_at = now(), archived_by = app.current_user_id()
  where id = p_instance_id returning * into v_row;
  perform internal.record_event(v_row.project_id, 'slot_level_removed', null, null, 'project', v_row.project_id,
    v_row.label, jsonb_build_object('stage', v_row.stage, 'instance_id', v_row.id), false);
  return v_row;
end;
$$;

-- ------------------------------------------------------- 6. El DWG no frena la etapa
-- Copia de internal.stage_missing (0083) con un solo cambio [0086]: los DWG de cruce no cuentan
-- como «pendiente de revisión» ni como el documento que cumple un requisito.
create or replace function internal.stage_missing(p_project_id uuid, p_stage text)
returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
  v_full_package boolean := false;
  v_arch text := (select name from public.departments where slug = 'arquitectura');
begin
  select project_type into v_type from public.projects where id = p_project_id;
  v_package := internal.stage_package(p_stage);

  -- F2: ningún documento del paquete devuelto o pendiente. [0083] Un plano de disciplina en
  -- revisión dice si falta el dictamen de su departamento o ya solo el sello de Arquitectura.
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case
               when d.cde_state = 'wip' then 'devuelto o en borrador'
               when p_stage = 'planos_tecnicos' and disc.slug is not null
                    and internal.discipline_favorable(d.current_version_id, disc.slug)
                 then format('dictamen favorable de %s; falta el sello de %s', disc.name, v_arch)
               when p_stage = 'planos_tecnicos' and disc.slug is not null
                 then 'pendiente de revisión de ' || disc.name
               else 'pendiente de revisión' || coalesce(' de ' || dep.name, '')
             end)
           order by d.title)
    from public.documents d
    left join public.departments dep on dep.slug = internal.review_department(d.category)
    left join public.departments disc on disc.slug = internal.discipline_department(d.category)
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
      and not internal.is_cross_slot(d.slot_key)  -- [0086]
  ), '{}');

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
        where d.project_id = p_project_id and d.category = sr.category
          and d.cde_state in ('wip', 'shared', 'published')
          and not internal.is_cross_slot(d.slot_key)  -- [0086]
      )
  ), '{}');

  -- Disciplinas: un plano sellado sin el dictamen favorable de su departamento (datos
  -- anteriores a 0083; desde ahora no se puede sellar sin él).
  if p_stage = 'planos_tecnicos' then
    v_missing := v_missing || coalesce((
      select array_agg(format('%s: falta el dictamen de %s', d.title, dep.name) order by d.title)
      from public.documents d
      join public.departments dep on dep.slug = internal.discipline_department(d.category)
      where d.project_id = p_project_id
        and d.cde_state = 'published'
        and not exists (
          select 1 from public.reviews r
          where r.document_version_id = d.current_version_id
            and r.workflow_stage = 'planos_tecnicos'
            and r.decision = 'aprobado'
            and r.department_id = dep.id
        )
    ), '{}');
  end if;

  if p_stage = 'planos_tecnicos'
     and (select procedure_track from public.projects where id = p_project_id) = 'mayor'
     and not exists (select 1 from public.project_executive_areas a
                     where a.project_id = p_project_id and a.accepted) then
    v_missing := v_missing || 'Falta el programa de áreas del proyecto ejecutivo (coherencia con el anteproyecto)'::text;
  end if;
  if p_stage = 'planos_tecnicos' and v_type = 'paneles_solares'
     and not exists (select 1 from public.solar_panel_specs s
                     where s.project_id = p_project_id and s.submitted_at is not null) then
    v_missing := v_missing || 'Falta la ficha de instalación de paneles'::text;
  end if;
  v_missing := v_missing || internal.boundary_missing(p_project_id, p_stage);
  return v_missing;
end;
$$;

-- ------------------------------------------------------- Permisos
revoke all on function app.slot_target(uuid, text, uuid) from public;
revoke all on function app.project_slots(uuid) from public;
revoke all on function app.waive_slot(uuid, text, text, text) from public;
revoke all on function app.revoke_slot_waiver(uuid, text, text, text) from public;
revoke all on function app.add_slot_level(uuid, text, text) from public;
revoke all on function app.remove_slot_level(uuid) from public;
grant execute on function app.slot_target(uuid, text, uuid) to cde_app;
grant execute on function app.project_slots(uuid) to cde_app;
grant execute on function app.waive_slot(uuid, text, text, text) to cde_app;
grant execute on function app.revoke_slot_waiver(uuid, text, text, text) to cde_app;
grant execute on function app.add_slot_level(uuid, text, text) to cde_app;
grant execute on function app.remove_slot_level(uuid) to cde_app;
