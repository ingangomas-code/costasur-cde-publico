-- Seed demo: 13 personas (una por rol), inventario de dia cero y un expediente de obra activa.
-- Los UUID son fijos para que pruebas, API y selector de persona sean deterministas.

insert into public.profiles (id, email, display_name, status, is_demo) values
  ('a0000000-0000-4000-8000-000000000001', 'admin.demo@costasur.com',          'Administrador General Demo', 'active', true),
  ('a0000000-0000-4000-8000-000000000002', 'gobernanza@costasur.com',          'Gobernanza Demo',            'active', true),
  ('a0000000-0000-4000-8000-000000000003', 'owner.demo@costasur.com',          'Propietario Demo',           'active', true),
  ('a0000000-0000-4000-8000-000000000004', 'architect.demo@costasur.com',      'Arquitecto Demo',            'active', true),
  ('a0000000-0000-4000-8000-000000000005', 'contractor.demo@costasur.com',     'Contratista Demo',           'active', true),
  ('a0000000-0000-4000-8000-000000000006', 'review.demo@costasur.com',         'Revisión Técnica Demo',      'active', true),
  ('a0000000-0000-4000-8000-000000000007', 'control.demo@costasur.com',        'Control de Obras Demo',      'active', true),
  ('a0000000-0000-4000-8000-000000000008', 'legal.demo@costasur.com',          'Legal Demo',                 'active', true),
  ('a0000000-0000-4000-8000-000000000009', 'electrica.demo@costasur.com',      'Electricidad Demo',          'active', true),
  ('a0000000-0000-4000-8000-00000000000a', 'hidrosanitaria.demo@costasur.com', 'Hidrosanitaria Demo',        'active', true),
  ('a0000000-0000-4000-8000-00000000000b', 'paisajismo.demo@costasur.com',     'Paisajismo Demo',            'active', true),
  ('a0000000-0000-4000-8000-00000000000c', 'mensura.demo@costasur.com',        'Mensura Demo',               'active', true),
  ('a0000000-0000-4000-8000-00000000000d', 'seguridad.demo@costasur.com',      'Seguridad Demo',             'active', true);

insert into public.user_roles (user_id, role_key, department_id, granted_by)
select p.id, r.role_key, d.id, 'a0000000-0000-4000-8000-000000000001'
from (values
  ('admin.demo@costasur.com',          'admin_general',    null),
  ('gobernanza@costasur.com',          'gobernanza',       null),
  ('owner.demo@costasur.com',          'propietario',      null),
  ('architect.demo@costasur.com',      'arquitecto',       'arquitectura'),
  ('contractor.demo@costasur.com',     'contratista',      null),
  ('review.demo@costasur.com',         'revision_tecnica', 'arquitectura'),
  ('control.demo@costasur.com',        'control_obras',    'control_obras'),
  ('legal.demo@costasur.com',          'legal',            'legal'),
  ('electrica.demo@costasur.com',      'electrica',        'electrica'),
  ('hidrosanitaria.demo@costasur.com', 'hidrosanitaria',   'hidrosanitaria'),
  ('paisajismo.demo@costasur.com',     'paisajismo',       'paisajismo'),
  ('mensura.demo@costasur.com',        'mensura',          'mensura'),
  ('seguridad.demo@costasur.com',      'seguridad',        'seguridad')
) as r (email, role_key, department_slug)
join public.profiles p on p.email = r.email
left join public.departments d on d.slug = r.department_slug;

-- Inventario de dia cero: cinco villas existentes y cinco lotes vacios.
-- Coordenadas demo aproximadas dentro de Casa de Campo (La Romana), junto a calles y zonas
-- reales de OpenStreetMap; no corresponden a parcelas reales.
-- El propietario demo tiene la villa con obra en curso y un lote vacio para iniciar un expediente desde cero.
insert into public.properties
  (property_code, property_type, build_status, sector_id, name, address, sector, owner_user_id, status, latitude, longitude, data_source)
values
  ('DEMO-VILLA-001', 'solar', 'villa', 'punta-aguila-1', 'Villa Punta Aguila I #51 (demo)', 'Sector Punta Aguila I, Casa de Campo', 'Punta Aguila I',        'a0000000-0000-4000-8000-000000000003', 'active', 18.4064000, -68.9205000, 'Inventario demo de día cero'),
  ('DEMO-VILLA-002', 'solar', 'villa', 'costamar', 'Villa Costamar #52 (demo)', 'Sector Costamar, Casa de Campo', 'Costamar',           null,                                   'active', 18.4144000, -68.9172000, 'Inventario demo de día cero'),
  ('DEMO-VILLA-003', 'solar', 'villa', 'los-mangos', 'Villa Los Mangos #53 (demo)', 'Sector Los Mangos, Casa de Campo', 'Los Mangos',          null,                                   'active', 18.4170000, -68.9250000, 'Inventario demo de día cero'),
  ('DEMO-VILLA-004', 'solar', 'villa', 'las-palmas', 'Villa Las Palmas #54 (demo)', 'Sector Las Palmas, Casa de Campo', 'Las Palmas',          'a0000000-0000-4000-8000-000000000003', 'active', 18.4225000, -68.9420000, 'Inventario demo de día cero'),
  ('DEMO-VILLA-005', 'solar', 'villa', 'dye-fore', 'Villa Dye Fore #55 (demo)', 'Sector Dye Fore, Casa de Campo', 'Dye Fore',             'a0000000-0000-4000-8000-000000000003', 'active', 18.4130000, -68.9330000, 'Inventario demo de día cero'),
  ('DEMO-LOTE-006', 'solar', 'solar', 'riomar', 'Solar Riomar #56 (demo)', 'Sector Riomar, Casa de Campo', 'Riomar',     'a0000000-0000-4000-8000-000000000003', 'active', 18.4242000, -68.9121000, 'Inventario demo de día cero'),
  ('DEMO-LOTE-007', 'solar', 'solar', 'riomar', 'Solar Riomar #57 (demo)', 'Sector Riomar, Casa de Campo', 'Riomar',     null,                                   'active', 18.4197000, -68.9145000, 'Inventario demo de día cero'),
  ('DEMO-LOTE-008', 'solar', 'solar', 'vista-chavon', 'Solar Vista Chavon #58 (demo)', 'Sector Vista Chavon, Casa de Campo', 'Vista Chavon',      'a0000000-0000-4000-8000-000000000003', 'active', 18.4216000, -68.8920000, 'Inventario demo de día cero'),
  ('DEMO-LOTE-009', 'solar', 'solar', 'vista-chavon', 'Solar Vista Chavon #59 (demo)', 'Sector Vista Chavon, Casa de Campo', 'Vista Chavon',      null,                                   'active', 18.4260000, -68.8960000, 'Inventario demo de día cero'),
  ('DEMO-LOTE-010', 'solar', 'solar', 'rio-arriba', 'Solar Rio Arriba #60 (demo)', 'Sector Rio Arriba, Casa de Campo', 'Rio Arriba',       null,                                   'active', 18.3995000, -68.9118000, 'Inventario demo de día cero');

-- Expediente demo en obra activa (los trigger asignan automaticamente al equipo institucional).
insert into public.projects
  (id, property_id, project_code, title, project_type, phase, cde_status, operational_status,
   progress_percent, created_by, start_date, target_end_date)
select 'b0000000-0000-4000-8000-000000000001', p.id, 'CDE-DEMO-001', 'Punta Aguila I #51 (demo) — Expediente Integral',
       'obra_nueva', 'obra_activa', 'shared', 'obra_activa', 0,
       'a0000000-0000-4000-8000-000000000001', date '2026-06-15', date '2027-04-30'
from public.properties p where p.property_code = 'DEMO-VILLA-001';

insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'propietario', 'active', 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000004', 'arquitecto',  'active', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'contratista', 'active', 'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003');

insert into public.logbook_entries (project_id, author_id, entry_date, progress_percent, title, description, weather) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', date '2026-07-20', 12, 'Excavación y nivelación', 'Se completó la excavación de cimentación y la nivelación del terreno según planos aprobados.', 'Soleado'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', date '2026-09-18', 38, 'Estructura de primer nivel', 'Vaciado de columnas y losa del primer nivel; pendiente revisión hidrosanitaria del sector norte.', 'Parcialmente nublado');

insert into public.licenses (project_id, license_type, license_number, status, issued_by, issued_at, expires_at)
values ('b0000000-0000-4000-8000-000000000001', 'inicio_obra', 'COSTASUR-LIC-0001', 'issued',
        'a0000000-0000-4000-8000-000000000007', timestamptz '2026-06-10 00:00:00+00', date '2027-06-10');

insert into public.incidents (project_id, reporter_id, assigned_to, severity, status, title, description) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000007', 'high', 'in_progress',
   'Revisión de drenaje pendiente',
   'La revisión hidrosanitaria del sector norte requiere validación antes de cerrar la fase de planos técnicos.');

insert into public.contractor_requests (project_id, requested_by, request_type, status, requested_date, description) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000005', 'inspeccion_topografica', 'submitted',
   current_date + 7, 'Verificación de niveles y replanteo previo al vaciado del segundo nivel.');

-- Historial de construccion de las villas existentes (archivado, sin inventar obras en los lotes vacios).
insert into public.projects
  (property_id, project_code, title, project_type, phase, cde_status, operational_status, progress_percent, created_by)
select p.id, 'DEMO-HIST-' || right(p.property_code, 3),
       regexp_replace(p.name, '^(Villa|Solar) ', '') || ' — Historial de construcción',
       'obra_nueva', 'archivo', 'archive', 'finalizada', 100, 'a0000000-0000-4000-8000-000000000001'
from public.properties p
where p.property_code in ('DEMO-VILLA-002', 'DEMO-VILLA-003', 'DEMO-VILLA-004', 'DEMO-VILLA-005');

insert into public.workflow_events (project_id, actor_id, actor_role, event_type, to_state, entity_type, entity_id, comment, metadata)
select pr.id, 'a0000000-0000-4000-8000-000000000001', 'admin_general', 'historical_import', 'archivo', 'project', pr.id,
       'Historial de construcción existente cargado al activar el CDE.',
       jsonb_build_object('source', 'demo_day_one_inventory')
from public.projects pr
where pr.project_code like 'DEMO-HIST-%';

-- Jefe de Control de Obras: la persona demo del departamento (supervisa también obras). El resto
-- de supervisores (seed 03) ven solo su propio panel.
update public.departments set head_id = 'a0000000-0000-4000-8000-000000000007' where slug = 'control_obras';
