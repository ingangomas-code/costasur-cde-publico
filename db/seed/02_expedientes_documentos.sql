-- =============================================================================
-- Seed demo 02: segundo expediente en revisión y documentos con archivo PDF real.
--
-- Objetivo: que cada persona demo tenga algo que hacer.
--   * CDE-DEMO-002 (Villa Las Palmas #54 (demo), ampliación) en planos técnicos: tiene pendientes
--     de Revisión Técnica (plano arquitectónico), Electricidad, Hidrosanitaria y
--     Paisajismo. Su historia (carta aprobada, anteproyecto devuelto → v2 aprobada)
--     se reproduce llamando a las funciones app.* reales como cada persona, así que
--     eventos, revisiones, membresías y notificaciones salen de los gates de verdad.
--   * CDE-DEMO-001 (obra activa) recibe planos aprobados, licencia, formulario de
--     inicio, un informe de inspección interno y un reporte de avance.
--   * Gobernanza tiene una alta pendiente (perfil en estado pending).
--
-- Los PDF los genera db/scripts/demo-files.mjs al terminar el seed y comprueba que
-- tamaño y sha256 coinciden con lo que hay aquí. Ruta de cada archivo:
--   CDE_STORAGE_DIR/<project_id>/<document_id>/<version_id>_<nombre>
--
-- UUID fijos (todo lo demás lo generan las funciones):
--   Perfil pendiente      a0000000-0000-4000-8000-00000000000e
--   Expediente            b0000000-0000-4000-8000-000000000002   CDE-DEMO-002
--   Documentos            c0000000-0000-4000-8000-000000000PNN   P = expediente (1|2), NN = documento
--   Versiones             d0000000-0000-4000-8000-0000000PNNVV   VV = número de versión
--   Anotaciones           e0000000-0000-4000-8000-000000000PNN
--   Inspección            f0000000-0000-4000-8000-000000000101
--
--   CDE-DEMO-001 (b…001)                         CDE-DEMO-002 (b…002)
--   c…101 Planos arquitectónicos (publicado)     c…201 Carta de autorización (publicada)
--   c…102 Planos estructurales (publicado)       c…202 Anteproyecto v1 devuelta, v2 publicada
--   c…103 Formulario de inicio (interno)         c…203 Plano arquitectónico (pendiente RT)
--   c…104 Licencia de inicio de obra             c…204 Plano eléctrico (pendiente Electricidad)
--   c…105 Informe de inspección (interno)        c…205 Plano hidrosanitario (pendiente Hidrosanitaria)
--   c…106 Reporte de avance (visible)            c…206 Plano de paisajismo (pendiente Paisajismo)
--   c…107 Juego preliminar (archivado)
-- =============================================================================

-- --- Alta pendiente para Gobernanza -------------------------------------------
insert into public.profiles (id, email, display_name, status, is_demo) values
  ('a0000000-0000-4000-8000-00000000000e', 'arquitecta.invitada@costasur.com',
   'Arquitecta Invitada (alta pendiente)', 'pending', false);

insert into public.user_roles (user_id, role_key, department_id, granted_by)
select 'a0000000-0000-4000-8000-00000000000e', 'arquitecto', d.id, 'a0000000-0000-4000-8000-000000000002'
from public.departments d
where d.slug = 'arquitectura';

-- --- CDE-DEMO-002: apertura (equivale a app.create_project con id fijo) ---------
insert into public.projects (id, property_id, project_code, title, project_type, created_by, target_end_date)
select 'b0000000-0000-4000-8000-000000000002', p.id, 'CDE-DEMO-002',
       'Las Palmas #54 (demo) — Ampliación: terraza y piscina', 'remodelacion',
       'a0000000-0000-4000-8000-000000000003', date '2027-09-30'
from public.properties p
where p.property_code = 'DEMO-VILLA-004';

insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by) values
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003', 'propietario', 'active',
   'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003');
insert into public.project_members (project_id, user_id, membership_role, status, invited_by) values
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000004', 'arquitecto', 'pending',
   'a0000000-0000-4000-8000-000000000003');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000003', true);
select internal.record_event(
  'b0000000-0000-4000-8000-000000000002', 'project_created', null, 'autorizacion_inicial', 'project',
  'b0000000-0000-4000-8000-000000000002', null,
  jsonb_build_object('architect_id', 'a0000000-0000-4000-8000-000000000004'), true);

-- --- Autorización inicial: el arquitecto (pendiente) sube la carta; RT la aprueba --
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000004', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000201', 'd0000000-0000-4000-8000-000000020101',
  'b0000000-0000-4000-8000-000000000002', 'autorizacion', 'Carta de autorización del propietario',
  'Autoriza al arquitecto a tramitar la ampliación.', true, 'carta_autorizacion.pdf', 'application/pdf',
  1910, '56948d6d8d65422d1304faffb159a48fe95017734bffd373dace2b76ed7043f1',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000201/d0000000-0000-4000-8000-000000020101_carta_autorizacion.pdf');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000020101', 'autorizacion', 'aprobado',
  'Carta conforme: firma del propietario y datos del activo verificados.');

-- --- Anteproyecto: v1 devuelta, v2 aprobada --------------------------------------
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000004', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000202', 'd0000000-0000-4000-8000-000000020201',
  'b0000000-0000-4000-8000-000000000002', 'anteproyecto', 'Anteproyecto de ampliación',
  'Terraza cubierta de 48 m² y piscina de 32 m².', true, 'anteproyecto.pdf', 'application/pdf',
  1882, 'bb5d6c6eba60952ccf679e1e728b88d86f047bc7e3c13dca91ca87b012f3adce',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000202/d0000000-0000-4000-8000-000000020201_anteproyecto.pdf');

-- El Formulario de Entrega (01.01) acompaña siempre al anteproyecto: sin él la etapa no cierra.
select app.register_document(
  'c0000000-0000-4000-8000-000000000209', 'd0000000-0000-4000-8000-000000020901',
  'b0000000-0000-4000-8000-000000000002', 'formulario_entrega', 'Formulario de Entrega 01.01',
  'Datos del solar, áreas y checklist de entrega.', true, 'formulario_entrega.pdf', 'application/pdf',
  1902, 'edf69083cfe4b8e08143048c08f99f6a3e33e6c4cde4fe06145bc0408b2bb637',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000209/d0000000-0000-4000-8000-000000020901_formulario_entrega.pdf');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000020201', 'anteproyecto', 'devuelto',
  'El retiro lateral de la piscina es menor de 3 m. Ajustar y volver a someter.');

insert into public.document_annotations
  (id, document_version_id, author_id, page_number, annotation_type, x, y, width, height, content, visibility)
values
  ('e0000000-0000-4000-8000-000000000201', 'd0000000-0000-4000-8000-000000020201',
   'a0000000-0000-4000-8000-000000000006', 1, 'rectangle', 80, 260, 160, 120,
   'Retiro lateral insuficiente (mínimo 3 m).', 'internal');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000004', true);
select app.add_document_version(
  'c0000000-0000-4000-8000-000000000202', 'd0000000-0000-4000-8000-000000020202', 'anteproyecto_v2.pdf',
  'application/pdf', 1885, 'aea6b38357f96d06e50fae67363fb2b24a3840af847aeb396e3e17f781143d47',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000202/d0000000-0000-4000-8000-000000020202_anteproyecto_v2.pdf');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000020901', 'anteproyecto', 'aprobado',
  'Formulario de Entrega completo y firmado.');
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000020202', 'anteproyecto', 'aprobado',
  'Retiros corregidos. Se habilitan los planos técnicos.');

insert into public.document_annotations
  (id, document_version_id, author_id, page_number, annotation_type, x, y, content, visibility)
values
  ('e0000000-0000-4000-8000-000000000202', 'd0000000-0000-4000-8000-000000020202',
   'a0000000-0000-4000-8000-000000000006', 1, 'note', 345, 120,
   'Anteproyecto aprobado por Revisión Técnica.', 'published');

-- [0087] CDE-DEMO-002 es anterior a los espacios documentales (ADR 0019): su anteproyecto se
-- aprobó con el «anteproyecto completo» en un solo PDF, que entonces cubría las demás hojas.
-- Su paso al Comité se carga como historia (como la obra de CDE-DEMO-001); los expedientes
-- nuevos piden cada espacio del anteproyecto.
update public.projects set phase = 'revision_tecnica', operational_status = 'en_revision'
 where id = 'b0000000-0000-4000-8000-000000000002' and phase = 'anteproyecto';
select internal.record_event(
  'b0000000-0000-4000-8000-000000000002', 'stage_completed', 'anteproyecto', 'revision_tecnica',
  'project', 'b0000000-0000-4000-8000-000000000002', null, '{"stage": "anteproyecto"}'::jsonb, true);
select internal.enter_committee('b0000000-0000-4000-8000-000000000002');

-- --- Comité de Diseño y Directorio de Planificación (R2.3) ----------------------
-- El anteproyecto completo pasa al Comité; Revisión Técnica recomienda y el Directorio
-- (Administración General, D1) aprueba con su Carta de aprobación, que abre planos técnicos.
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.record_committee_recommendation(
  'b0000000-0000-4000-8000-000000000002', 'favorable',
  'Volumetría y retiros conformes con la Guía de áreas del sector.');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000001', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000210', 'd0000000-0000-4000-8000-000000021001',
  'b0000000-0000-4000-8000-000000000002', 'carta_directorio', 'Carta de aprobación del Directorio',
  'Aprobación del anteproyecto por el Directorio de Planificación.', true,
  'carta_aprobacion_directorio.pdf', 'application/pdf',
  1921, 'c79a6db0b3efbefe82740b7ff46cf99a3d2054067989c05ba67604d976ffcae9',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000210/d0000000-0000-4000-8000-000000021001_carta_aprobacion_directorio.pdf',
  false);
select app.record_board_decision(
  'b0000000-0000-4000-8000-000000000002', 'aprobado', 'Se aprueba el anteproyecto.',
  'c0000000-0000-4000-8000-000000000210');

-- --- Planos técnicos: estructurales aprobados por Arquitectura y programa de áreas (R2.4)
-- Los estructurales cuentan cuando el Departamento de Diseño (Arquitectura) los aprueba. El
-- expediente no tiene formulario digital (es anterior a R2.2): el programa de áreas se acepta
-- sin comparación con el anteproyecto.
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000004', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000211', 'd0000000-0000-4000-8000-000000021101',
  'b0000000-0000-4000-8000-000000000002', 'estructural', 'Planos estructurales de la ampliación',
  'Losa de la terraza y muros de la piscina.', false, 'planos_estructurales.pdf', 'application/pdf',
  1910, '34b2e759686f76805e11407a4f24fdd1c120804b8aa4a1b28a3b2d3853e7528a',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000211/d0000000-0000-4000-8000-000000021101_planos_estructurales.pdf');
-- [0087] Se sella el PDF solo con el DWG de su hoja al día: el arquitecto carga el DXF de cruce
-- (el espacio DWG admite DWG o DXF; ADR 0019).
select set_config('app.slot_key', 'tec_estructural_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000212', 'd0000000-0000-4000-8000-000000021201',
  'b0000000-0000-4000-8000-000000000002', 'estructural', 'Planos estructurales de la ampliación (DXF)',
  null, false, 'planos_estructurales.dxf', 'image/vnd.dxf',
  1926, 'feef0eb24714a0d34c0647ba121769b075273861b4d1fffc9a4ed9fe024f44a2',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000212/d0000000-0000-4000-8000-000000021201_planos_estructurales.dxf');
select app.declare_executive_areas('b0000000-0000-4000-8000-000000000002', 610, 860);
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000021101', 'planos_tecnicos', 'aprobado',
  'Estructurales conformes.');

-- --- Planos técnicos sometidos: pendientes de cada departamento ------------------
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000004', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000203', 'd0000000-0000-4000-8000-000000020301',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Plano arquitectónico de la ampliación',
  null, false, 'plano_arquitectonico.pdf', 'application/pdf',
  1916, '85797020f9314e8de1adc540ef78ff3e26e7ce3b7c2e919bbd92e5bc7b5ae8a6',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000203/d0000000-0000-4000-8000-000000020301_plano_arquitectonico.pdf');
select app.register_document(
  'c0000000-0000-4000-8000-000000000204', 'd0000000-0000-4000-8000-000000020401',
  'b0000000-0000-4000-8000-000000000002', 'electrico', 'Plano eléctrico: iluminación y bombas',
  null, false, 'plano_electrico.pdf', 'application/pdf',
  1901, '4e4d9f6046eb896b0015a1c16fd06e44fa283681600d462266bb8d1ca464f273',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000204/d0000000-0000-4000-8000-000000020401_plano_electrico.pdf');
select app.register_document(
  'c0000000-0000-4000-8000-000000000205', 'd0000000-0000-4000-8000-000000020501',
  'b0000000-0000-4000-8000-000000000002', 'hidrosanitario', 'Plano hidrosanitario: piscina y drenajes',
  null, false, 'plano_hidrosanitario.pdf', 'application/pdf',
  1922, 'cbf4bcf7b55d1c2966905d2f40f9e13dcdb08a968ac092183baa80f3388d05b2',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000205/d0000000-0000-4000-8000-000000020501_plano_hidrosanitario.pdf');
select app.register_document(
  'c0000000-0000-4000-8000-000000000206', 'd0000000-0000-4000-8000-000000020601',
  'b0000000-0000-4000-8000-000000000002', 'paisajismo', 'Plano de paisajismo de la terraza',
  null, false, 'plano_paisajismo.pdf', 'application/pdf',
  1896, 'e4a0710dc43e8ccde38e1a4fa106d71ffd6497f0510c93abd97245ebd2f5faec',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000206/d0000000-0000-4000-8000-000000020601_plano_paisajismo.pdf');

-- --- [0087] Espacios del juego ejecutivo (ADR 0019) -------------------------------
-- Cada plano con su DXF de cruce; elevaciones y secciones ya selladas por Arquitectura; el 2do
-- nivel, el sótano y la climatización marcados «no aplica» por el arquitecto. Así, aprobados
-- el arquitectónico y las tres disciplinas, la etapa se cierra.
select set_config('app.slot_key', 'tec_planta_n1_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000213', 'd0000000-0000-4000-8000-000000021301',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Plano arquitectónico de la ampliación (DXF)',
  null, false, 'plano_arquitectonico.dxf', 'image/vnd.dxf',
  1929, '46dc9ea7721efc71eeaca2baa7cb064f4b19945e1a7e91828c4bccdcd1e836cd',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000213/d0000000-0000-4000-8000-000000021301_plano_arquitectonico.dxf');
select set_config('app.slot_key', 'tec_electrico_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000214', 'd0000000-0000-4000-8000-000000021401',
  'b0000000-0000-4000-8000-000000000002', 'electrico', 'Plano eléctrico: iluminación y bombas (DXF)',
  null, false, 'plano_electrico.dxf', 'image/vnd.dxf',
  1924, '83a563ec6e67919e5cefcc46d5b2cab04dec0275bf1279763f3b5825a8cf7e4b',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000214/d0000000-0000-4000-8000-000000021401_plano_electrico.dxf');
select set_config('app.slot_key', 'tec_sanitario_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000215', 'd0000000-0000-4000-8000-000000021501',
  'b0000000-0000-4000-8000-000000000002', 'hidrosanitario', 'Plano hidrosanitario: piscina y drenajes (DXF)',
  null, false, 'plano_hidrosanitario.dxf', 'image/vnd.dxf',
  1932, 'cf1524accbe3a72e877387a7fdbad9d9c4b435f754d3d892a46adf960f8de64a',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000215/d0000000-0000-4000-8000-000000021501_plano_hidrosanitario.dxf');
select set_config('app.slot_key', 'tec_paisajismo_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000216', 'd0000000-0000-4000-8000-000000021601',
  'b0000000-0000-4000-8000-000000000002', 'paisajismo', 'Plano de paisajismo de la terraza (DXF)',
  null, false, 'plano_paisajismo.dxf', 'image/vnd.dxf',
  1921, '761dce94f35008b953314a4a007cdd583272d46dd450cffd9e909a79080f8d17',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000216/d0000000-0000-4000-8000-000000021601_plano_paisajismo.dxf');
select set_config('app.slot_key', 'tec_elevaciones_pdf', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000217', 'd0000000-0000-4000-8000-000000021701',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Elevaciones de la ampliación',
  null, false, 'elevaciones.pdf', 'application/pdf',
  1889, '4305fd33fe7903b2767779b8e2afd2e74f08100be9ba0034aebb5d06dd1de4eb',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000217/d0000000-0000-4000-8000-000000021701_elevaciones.pdf');
select set_config('app.slot_key', 'tec_elevaciones_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000218', 'd0000000-0000-4000-8000-000000021801',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Elevaciones de la ampliación (DXF)',
  null, false, 'elevaciones.dxf', 'image/vnd.dxf',
  1920, '02cc5303bafd52cfe918cdd188ec41e804b0ad0ff944261ac6399c5157c7c2b3',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000218/d0000000-0000-4000-8000-000000021801_elevaciones.dxf');
select set_config('app.slot_key', 'tec_secciones_pdf', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000219', 'd0000000-0000-4000-8000-000000021901',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Secciones y cortes de la ampliación',
  null, false, 'secciones.pdf', 'application/pdf',
  1901, '64048517e77c1a289b261e13c314c537bbd6ea3d9cc3116d6af16e8c81bc4ee6',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000219/d0000000-0000-4000-8000-000000021901_secciones.pdf');
select set_config('app.slot_key', 'tec_secciones_dwg', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000220', 'd0000000-0000-4000-8000-000000022001',
  'b0000000-0000-4000-8000-000000000002', 'arquitectonico', 'Secciones y cortes de la ampliación (DXF)',
  null, false, 'secciones.dxf', 'image/vnd.dxf',
  1927, '6d5cfee52648008148d43699bbd9a25a68506914a2db53cd1fc36ce19724941a',
  'b0000000-0000-4000-8000-000000000002/c0000000-0000-4000-8000-000000000220/d0000000-0000-4000-8000-000000022001_secciones.dxf');
select app.waive_slot('b0000000-0000-4000-8000-000000000002', 'planos_tecnicos', 'planta_n2', 'La ampliación es de un solo nivel.');
select app.waive_slot('b0000000-0000-4000-8000-000000000002', 'planos_tecnicos', 'planta_sotano', 'La ampliación no tiene sótano.');
select app.waive_slot('b0000000-0000-4000-8000-000000000002', 'planos_tecnicos', 'climatizacion', 'La terraza y la piscina no llevan climatización.');
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000006', true);
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000021701', 'planos_tecnicos', 'aprobado',
  'Elevaciones conformes.');
select app.submit_workflow_review(
  'b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000021901', 'planos_tecnicos', 'aprobado',
  'Secciones conformes.');

-- --- CDE-DEMO-001: documentación histórica de la obra activa (carga directa) ------
select set_config('app.user_id', '', true);

insert into public.documents (id, project_id, category, title, description, cde_state, visible_to_owner, created_by, created_at)
values
  ('c0000000-0000-4000-8000-000000000101', 'b0000000-0000-4000-8000-000000000001', 'arquitectonico',
   'Planos arquitectónicos aprobados', 'Juego aprobado para construcción.', 'published', true,
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-05-20 14:00:00+00'),
  ('c0000000-0000-4000-8000-000000000102', 'b0000000-0000-4000-8000-000000000001', 'estructural',
   'Planos estructurales aprobados', null, 'published', true,
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-05-20 14:05:00+00'),
  ('c0000000-0000-4000-8000-000000000103', 'b0000000-0000-4000-8000-000000000001', 'inicio_obra',
   'Formulario de inicio de obra', 'Cronograma, personal y equipos en sitio.', 'published', false,
   'a0000000-0000-4000-8000-000000000005', timestamptz '2026-06-08 13:00:00+00'),
  ('c0000000-0000-4000-8000-000000000104', 'b0000000-0000-4000-8000-000000000001', 'licencia',
   'Licencia de inicio de obra COSTASUR-LIC-0001', null, 'published', true,
   'a0000000-0000-4000-8000-000000000007', timestamptz '2026-06-10 15:00:00+00'),
  ('c0000000-0000-4000-8000-000000000107', 'b0000000-0000-4000-8000-000000000001', 'arquitectonico',
   'Planos arquitectónicos — juego preliminar (archivado)', 'Sustituido por el juego aprobado.', 'archive', false,
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-04-02 14:00:00+00');

insert into public.document_versions
  (id, document_id, version_number, original_filename, storage_path, mime_type, file_size_bytes,
   checksum_sha256, cde_state, uploaded_by, submitted_at, reviewed_at, approved_at, created_at)
values
  ('d0000000-0000-4000-8000-000000010101', 'c0000000-0000-4000-8000-000000000101', 1, 'planos_arquitectonicos.pdf',
   'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000101/d0000000-0000-4000-8000-000000010101_planos_arquitectonicos.pdf',
   'application/pdf', 1902, '3dfd943bbd3c09dfa1de94976ee31ddf6f15de3e7fd489233bd7feb11658abfd', 'published',
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-05-20 14:00:00+00',
   timestamptz '2026-05-28 16:00:00+00', timestamptz '2026-05-28 16:00:00+00', timestamptz '2026-05-20 14:00:00+00'),
  ('d0000000-0000-4000-8000-000000010201', 'c0000000-0000-4000-8000-000000000102', 1, 'planos_estructurales.pdf',
   'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000102/d0000000-0000-4000-8000-000000010201_planos_estructurales.pdf',
   'application/pdf', 1890, '52b36cebf247b3b03a582d9d0b99cdffc1b4639782b36a317877c83c00ac11f7', 'published',
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-05-20 14:05:00+00',
   timestamptz '2026-05-28 16:10:00+00', timestamptz '2026-05-28 16:10:00+00', timestamptz '2026-05-20 14:05:00+00'),
  ('d0000000-0000-4000-8000-000000010301', 'c0000000-0000-4000-8000-000000000103', 1, 'formulario_inicio_obra.pdf',
   'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000103/d0000000-0000-4000-8000-000000010301_formulario_inicio_obra.pdf',
   'application/pdf', 1888, 'e21feaea91f96b7bb5629e5c031292b5dab0a419e1c999b88f55d558d3cb2c77', 'published',
   'a0000000-0000-4000-8000-000000000005', timestamptz '2026-06-08 13:00:00+00',
   timestamptz '2026-06-12 15:00:00+00', timestamptz '2026-06-12 15:00:00+00', timestamptz '2026-06-08 13:00:00+00'),
  ('d0000000-0000-4000-8000-000000010401', 'c0000000-0000-4000-8000-000000000104', 1, 'licencia_inicio_obra.pdf',
   'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000104/d0000000-0000-4000-8000-000000010401_licencia_inicio_obra.pdf',
   'application/pdf', 1912, '0c3b6a711d228a6ac33b055a849996c18f982d869d280cfa2c1134f300541b23', 'published',
   'a0000000-0000-4000-8000-000000000007', timestamptz '2026-06-10 15:00:00+00',
   timestamptz '2026-06-10 15:00:00+00', timestamptz '2026-06-10 15:00:00+00', timestamptz '2026-06-10 15:00:00+00'),
  ('d0000000-0000-4000-8000-000000010701', 'c0000000-0000-4000-8000-000000000107', 1, 'planos_preliminares.pdf',
   'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000107/d0000000-0000-4000-8000-000000010701_planos_preliminares.pdf',
   'application/pdf', 1945, '53a24d54923f1be93e47bb844cb404e7b5add130ef20dbf6635c9eccb0f45b27', 'archive',
   'a0000000-0000-4000-8000-000000000004', timestamptz '2026-04-02 14:00:00+00',
   null, null, timestamptz '2026-04-02 14:00:00+00');

update public.documents d
set current_version_id = v.id
from public.document_versions v
where v.document_id = d.id
  and d.id in ('c0000000-0000-4000-8000-000000000101', 'c0000000-0000-4000-8000-000000000102',
               'c0000000-0000-4000-8000-000000000103', 'c0000000-0000-4000-8000-000000000104',
               'c0000000-0000-4000-8000-000000000107');

update public.licenses
set document_id = 'c0000000-0000-4000-8000-000000000104'
where license_number = 'COSTASUR-LIC-0001';

-- Revisión interna histórica (el propietario no la ve).
insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment, created_at)
select 'b0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000010101', d.id,
       'a0000000-0000-4000-8000-000000000006', 'planos_tecnicos', 'aprobado',
       'Planos coordinados con estructura e instalaciones.', timestamptz '2026-05-28 16:00:00+00'
from public.departments d
where d.slug = 'arquitectura';

-- Documentos de obra activa por las funciones reales: informe interno de Control y reporte del contratista.
select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000007', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000105', 'd0000000-0000-4000-8000-000000010501',
  'b0000000-0000-4000-8000-000000000001', 'inspeccion', 'Informe de inspección técnica — estructura primer nivel',
  'Hallazgos de la visita del 20 de septiembre.', false, 'informe_inspeccion.pdf', 'application/pdf',
  1936, 'e2b902b0cc0a0405b33faed8677449314587130939ee492908043998e930d2d0',
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000105/d0000000-0000-4000-8000-000000010501_informe_inspeccion.pdf');

insert into public.inspections
  (id, project_id, inspection_type, inspector_id, scheduled_at, completed_at, status, findings, report_document_id)
values
  ('f0000000-0000-4000-8000-000000000101', 'b0000000-0000-4000-8000-000000000001', 'tecnica',
   'a0000000-0000-4000-8000-000000000007', timestamptz '2026-09-20 13:00:00+00', timestamptz '2026-09-20 15:30:00+00',
   'completed', 'Recubrimiento de acero conforme. Fisura menor en viga V-3 a monitorear.',
   'c0000000-0000-4000-8000-000000000105');

insert into public.document_annotations
  (id, document_version_id, author_id, page_number, annotation_type, x, y, content, visibility)
values
  ('e0000000-0000-4000-8000-000000000105', 'd0000000-0000-4000-8000-000000010501',
   'a0000000-0000-4000-8000-000000000007', 1, 'marker', 300, 430,
   'Fisura en viga V-3: seguimiento en la próxima visita.', 'internal');

select set_config('app.user_id', 'a0000000-0000-4000-8000-000000000005', true);
select app.register_document(
  'c0000000-0000-4000-8000-000000000106', 'd0000000-0000-4000-8000-000000010601',
  'b0000000-0000-4000-8000-000000000001', 'reporte', 'Reporte de avance — septiembre',
  'Estructura de primer nivel terminada.', true, 'reporte_avance_septiembre.pdf', 'application/pdf',
  1887, '6078e8c986fa791c3d169a3a1f27a51aa0dfb8a8553fd495b3a5ff626ffb95cd',
  'b0000000-0000-4000-8000-000000000001/c0000000-0000-4000-8000-000000000106/d0000000-0000-4000-8000-000000010601_reporte_avance_septiembre.pdf');

select set_config('app.user_id', '', true);

-- R3.2 · Mensura en CDE-DEMO-001 (obra activa): límites y zapata verificados; la excavación
-- se solicitó hace 20 días y Mensura no la confirmó (sirve para el escalado).
insert into public.survey_requests (
  project_id, checkpoint_key, status, requested_by, requested_at, requested_for, details,
  short_notice, response_due, scheduled_on, scheduled_by, result, result_by, result_at, findings,
  created_at)
values
  ('b0000000-0000-4000-8000-000000000001', 'limites_npt', 'realizada',
   'a0000000-0000-4000-8000-000000000005', now() - interval '45 days', (now() - interval '30 days')::date,
   'Replanteo de linderos y cota de NPT antes de excavar.', false,
   internal.add_business_days((now() - interval '45 days')::date, 10), (now() - interval '35 days')::date,
   'a0000000-0000-4000-8000-00000000000c', 'conforme', 'a0000000-0000-4000-8000-00000000000c',
   now() - interval '35 days', null, now() - interval '45 days'),
  ('b0000000-0000-4000-8000-000000000001', 'zapata_cal', 'realizada',
   'a0000000-0000-4000-8000-000000000005', now() - interval '32 days', (now() - interval '18 days')::date,
   'Zapatas marcadas en cal, con la proyección de los aleros.', false,
   internal.add_business_days((now() - interval '32 days')::date, 10), (now() - interval '22 days')::date,
   'a0000000-0000-4000-8000-00000000000c', 'con_observaciones', 'a0000000-0000-4000-8000-00000000000c',
   now() - interval '22 days', 'Ajustar el replanteo del alero posterior 10 cm hacia adentro.',
   now() - interval '32 days'),
  ('b0000000-0000-4000-8000-000000000001', 'excavacion_relleno', 'solicitada',
   'a0000000-0000-4000-8000-000000000005', now() - interval '20 days', (now() - interval '5 days')::date,
   'Excavación de zapatas terminada; relleno compactado listo para verificar.', false,
   internal.add_business_days((now() - interval '20 days')::date, 10), null, null, null, null, null, null,
   now() - interval '20 days');
