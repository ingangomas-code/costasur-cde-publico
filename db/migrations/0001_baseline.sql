-- =============================================================================
-- Costasur CDE - esquema base (0001)
--
-- Reemplaza a las 38 migraciones de Supabase. Cambios de fondo respecto al MVP:
--   * Sin auth.users / storage.objects: la identidad llega como app.user_id
--     (SET LOCAL en cada transaccion de la API) y se lee con app.current_user_id().
--   * Sin columna de avance financiero (el CDE solo mide avance fisico).
--   * 13 roles (incluye gobernanza).
--   * Escrituras de dominio mediante funciones del esquema app (gates reales);
--     la API no tiene DELETE sobre ninguna tabla: se archiva, nunca se borra.
--   * Eventos y auditoria son append-only.
--
-- Esquemas:
--   public    tablas del dominio
--   app       helpers de autorizacion y comandos invocables por la API (rol cde_app)
--   internal  funciones de trigger; cde_app no tiene acceso
--
-- Errores de las funciones (SQLSTATE): 42501 = no autorizado, CDE01 = regla de
-- workflow incumplida, CDE04 = no encontrado.
-- =============================================================================

create schema if not exists app;
create schema if not exists internal;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'cde_app') then
    create role cde_app login nosuperuser nobypassrls;
  end if;
end $$;

grant usage on schema public, app to cde_app;
alter default privileges in schema public grant select on tables to cde_app;
alter default privileges in schema app revoke execute on functions from public;
alter default privileges in schema app grant execute on functions to cde_app;

-- -----------------------------------------------------------------------------
-- Tablas
-- -----------------------------------------------------------------------------

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  display_name text not null,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'active', 'suspended')),
  is_demo boolean not null default false,
  password_hash text, -- reservado para la autenticacion real (fase final)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_key text not null check (role_key in (
    'admin_general', 'gobernanza', 'propietario', 'arquitecto', 'contratista',
    'revision_tecnica', 'control_obras', 'legal', 'electrica', 'hidrosanitaria',
    'paisajismo', 'mensura', 'seguridad'
  )),
  department_id uuid references public.departments (id) on delete set null,
  is_active boolean not null default true,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  unique nulls not distinct (user_id, role_key, department_id)
);
create index user_roles_user_idx on public.user_roles (user_id, is_active);

-- El activo: entidad permanente. Nunca se borra ni se duplica por una obra nueva.
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  property_code text not null unique,
  property_type text not null check (property_type in ('terreno', 'villa', 'vivienda')),
  name text not null,
  address text,
  sector text,
  owner_user_id uuid references public.profiles (id) on delete set null,
  area_m2 numeric(12, 2),
  latitude numeric(10, 7),
  longitude numeric(10, 7),
  status text not null default 'active' check (status in ('active', 'archived', 'pending_validation')),
  legal_reference text,
  data_source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index properties_owner_idx on public.properties (owner_user_id);

-- Historial permanente del activo (alta, correcciones con valor anterior/nuevo, cambios de titularidad).
create table public.property_events (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  changes jsonb not null default '{}'::jsonb,
  comment text,
  created_at timestamptz not null default now()
);
create index property_events_property_idx on public.property_events (property_id, created_at desc);

create sequence internal.project_code_seq;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete restrict,
  project_code text not null unique,
  title text not null,
  project_type text not null check (project_type in (
    'obra_nueva', 'remodelacion', 'ampliacion', 'renovacion', 'area_anexa', 'otro'
  )),
  phase text not null default 'autorizacion_inicial' check (phase in (
    'autorizacion_inicial', 'anteproyecto', 'revision_tecnica', 'directorio',
    'planos_tecnicos', 'inicio_obra', 'obra_activa', 'cierre', 'archivo'
  )),
  cde_status text not null default 'wip' check (cde_status in ('wip', 'shared', 'published', 'archive')),
  operational_status text not null default 'en_revision' check (operational_status in (
    'en_revision', 'aprobado', 'pendiente_inspeccion', 'obra_autorizada', 'obra_activa',
    'critica', 'paralizada', 'finalizada', 'archivada'
  )),
  progress_percent numeric(5, 2) not null default 0 check (progress_percent between 0 and 100),
  created_by uuid not null references public.profiles (id) on delete restrict,
  start_date date,
  target_end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_property_idx on public.projects (property_id);
create index projects_state_idx on public.projects (phase, operational_status, cde_status);

create table public.project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  membership_role text not null check (membership_role in (
    'propietario', 'arquitecto', 'contratista', 'revisor', 'control_obras', 'observador'
  )),
  department_id uuid references public.departments (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'active', 'revoked')),
  invited_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (project_id, user_id, membership_role, department_id)
);
create index project_members_user_idx on public.project_members (user_id, status);
create index project_members_project_idx on public.project_members (project_id, status);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  category text not null check (category in (
    'autorizacion', 'legal', 'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
    'secciones', 'curvas_nivel', 'anexos', 'arquitectonico', 'estructural', 'electrico',
    'hidrosanitario', 'climatizacion', 'paisajismo', 'memoria_descriptiva', 'inicio_obra',
    'licencia', 'inspeccion', 'reporte', 'fotografia', 'cad', 'otro'
  )),
  title text not null,
  description text,
  cde_state text not null default 'wip' check (cde_state in ('wip', 'shared', 'published', 'archive')),
  visible_to_owner boolean not null default false,
  current_version_id uuid,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index documents_project_idx on public.documents (project_id, category, cde_state);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  version_number integer not null check (version_number > 0),
  original_filename text not null,
  storage_path text not null unique,
  mime_type text not null,
  file_size_bytes bigint not null check (file_size_bytes >= 0),
  checksum_sha256 text not null,
  cde_state text not null default 'wip' check (cde_state in ('wip', 'shared', 'published', 'archive')),
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  approved_at timestamptz,
  rejected_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  unique (document_id, version_number)
);
create index document_versions_document_idx on public.document_versions (document_id, version_number desc);

alter table public.documents
  add constraint documents_current_version_fk
  foreign key (current_version_id) references public.document_versions (id) on delete set null;

create table public.document_annotations (
  id uuid primary key default gen_random_uuid(),
  document_version_id uuid not null references public.document_versions (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete restrict,
  page_number integer not null default 1 check (page_number > 0),
  annotation_type text not null check (annotation_type in ('comment', 'highlight', 'rectangle', 'note', 'marker')),
  x numeric(10, 4),
  y numeric(10, 4),
  width numeric(10, 4),
  height numeric(10, 4),
  content text,
  visibility text not null default 'internal' check (visibility in ('internal', 'project_members', 'published')),
  status text not null default 'open' check (status in ('open', 'resolved', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index document_annotations_version_idx on public.document_annotations (document_version_id);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  document_version_id uuid not null references public.document_versions (id) on delete cascade,
  department_id uuid not null references public.departments (id) on delete restrict,
  reviewer_id uuid not null references public.profiles (id) on delete restrict,
  workflow_stage text not null check (workflow_stage in (
    'autorizacion', 'anteproyecto', 'planos_tecnicos', 'legal', 'inicio_obra'
  )),
  decision text not null check (decision in ('pendiente', 'comentado', 'devuelto', 'aprobado', 'rechazado')),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_project_idx on public.reviews (project_id, workflow_stage, decision, created_at desc);
create index reviews_version_idx on public.reviews (document_version_id);

create table public.workflow_events (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_role text,
  event_type text not null,
  from_state text,
  to_state text,
  entity_type text,
  entity_id uuid,
  comment text,
  metadata jsonb not null default '{}'::jsonb,
  visible_to_owner boolean not null default false,
  created_at timestamptz not null default now()
);
create index workflow_events_project_idx on public.workflow_events (project_id, created_at desc);

create table public.contractor_requests (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete restrict,
  request_type text not null check (request_type in (
    'inicio_obra', 'inspeccion_topografica', 'inspeccion_tecnica', 'vaciado_hormigon',
    'solicitud_departamento', 'otro'
  )),
  status text not null default 'submitted' check (status in (
    'draft', 'submitted', 'in_review', 'scheduled', 'approved', 'rejected', 'completed', 'cancelled'
  )),
  requested_date date,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contractor_requests_project_idx on public.contractor_requests (project_id, status);

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  request_id uuid references public.contractor_requests (id) on delete set null,
  inspection_type text not null check (inspection_type in (
    'topografica', 'tecnica', 'control_obras', 'electrica', 'hidrosanitaria', 'paisajismo', 'seguridad', 'otra'
  )),
  inspector_id uuid references public.profiles (id) on delete set null,
  scheduled_at timestamptz,
  completed_at timestamptz,
  status text not null default 'requested' check (status in (
    'requested', 'scheduled', 'in_progress', 'completed', 'cancelled'
  )),
  findings text,
  report_document_id uuid references public.documents (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inspections_project_idx on public.inspections (project_id, status);

create table public.logbook_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete restrict,
  entry_date date not null default current_date,
  progress_percent numeric(5, 2) check (progress_percent between 0 and 100),
  title text not null,
  description text not null,
  weather text,
  created_at timestamptz not null default now()
);
create index logbook_project_idx on public.logbook_entries (project_id, entry_date desc);

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete restrict,
  assigned_to uuid references public.profiles (id) on delete set null,
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  title text not null,
  description text not null,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index incidents_project_idx on public.incidents (project_id, status);

create table public.licenses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  license_type text not null check (license_type in ('inicio_obra', 'construccion', 'ocupacion', 'cierre', 'otra')),
  license_number text not null unique,
  status text not null default 'draft' check (status in ('draft', 'issued', 'suspended', 'expired', 'revoked')),
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz,
  expires_at date,
  document_id uuid references public.documents (id) on delete set null,
  created_at timestamptz not null default now()
);
create index licenses_project_idx on public.licenses (project_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  notification_type text not null,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_created_idx on public.audit_events (created_at desc);

-- -----------------------------------------------------------------------------
-- Datos de referencia: departamentos
-- -----------------------------------------------------------------------------

insert into public.departments (slug, name, description) values
  ('arquitectura', 'Arquitectura y Diseño', 'Anteproyecto, planos arquitectónicos y memoria descriptiva.'),
  ('revision_tecnica', 'Revisión Técnica', 'Coordinación y revisión interdisciplinaria.'),
  ('control_obras', 'Control de Obras', 'Seguimiento, inspecciones, licencias y control operativo.'),
  ('legal', 'Legal', 'Validación de propiedad, contratos y documentación legal.'),
  ('electrica', 'Electricidad', 'Revisión de planos y sistemas eléctricos.'),
  ('hidrosanitaria', 'Hidrosanitaria', 'Revisión de redes hidrosanitarias y especificaciones.'),
  ('paisajismo', 'Paisajismo', 'Revisión de diseño exterior y jardinería.'),
  ('mensura', 'Mensura', 'Topografía, deslindes y control geométrico.'),
  ('seguridad', 'Seguridad y Guardianes', 'Accesos, seguridad y coordinación en sitio.');

-- -----------------------------------------------------------------------------
-- Helpers de identidad y autorizacion (esquema app)
-- Todos son SECURITY DEFINER para evitar recursion de RLS.
-- -----------------------------------------------------------------------------

create function app.current_user_id() returns uuid
language sql stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function app.has_role(p_role text) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.user_roles ur
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = app.current_user_id()
      and ur.role_key = p_role
      and ur.is_active
      and p.status = 'active'
  )
$$;

create function app.is_admin() returns boolean
language sql stable security definer set search_path = public, app
as $$ select app.has_role('admin_general') $$;

create function app.is_governance() returns boolean
language sql stable security definer set search_path = public, app
as $$ select app.has_role('gobernanza') $$;

-- Gestion de usuarios, roles y membresias: Gobernanza y Administrador General.
create function app.can_govern() returns boolean
language sql stable security definer set search_path = public, app
as $$ select app.is_admin() or app.is_governance() $$;

-- Membresia activa en el proyecto, con un rol de proyecto concreto.
create function app.has_project_role(p_project_id uuid, p_membership_role text) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.membership_role = p_membership_role
      and pm.status = 'active'
  )
$$;

create function app.can_access_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.status = 'active'
  )
$$;

-- Informacion interna (revisiones, eventos, bitacora, incidencias...): todo miembro salvo el propietario.
create function app.can_see_internal(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.status = 'active'
      and pm.membership_role <> 'propietario'
  )
$$;

-- Control de Obras con membresia en el proyecto, o Administrador General.
create function app.is_control(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or (
    app.has_role('control_obras') and app.has_project_role(p_project_id, 'control_obras')
  )
$$;

create function app.project_phase(p_project_id uuid) returns text
language sql stable security definer set search_path = public, app
as $$ select phase from public.projects where id = p_project_id $$;

create function app.is_property_owner(p_property_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.properties p
    where p.id = p_property_id and p.owner_user_id = app.current_user_id()
  )
$$;

-- Inventario institucional: quien administra, gobierna o controla obras ve todos los activos.
create function app.can_read_inventory() returns boolean
language sql stable security definer set search_path = public, app
as $$ select app.is_admin() or app.is_governance() or app.has_role('control_obras') $$;

create function app.shares_project_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1
    from public.project_members mine
    join public.project_members theirs on theirs.project_id = mine.project_id
    where mine.user_id = app.current_user_id() and mine.status = 'active'
      and theirs.user_id = p_user_id and theirs.status = 'active'
  )
$$;

create function app.can_read_document(p_document_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.documents d
    where d.id = p_document_id
      and app.can_access_project(d.project_id)
      and (app.can_see_internal(d.project_id) or d.visible_to_owner)
  )
$$;

create function app.project_of_version(p_version_id uuid) returns uuid
language sql stable security definer set search_path = public, app
as $$
  select d.project_id
  from public.document_versions dv
  join public.documents d on d.id = dv.document_id
  where dv.id = p_version_id
$$;

-- Quien puede cargar documentos de una categoria en el estado actual del proyecto.
create function app.can_upload_category(p_project_id uuid, p_category text) returns boolean
language plpgsql stable security definer set search_path = public, app
as $$
declare
  v_phase text := app.project_phase(p_project_id);
  v_is_architect boolean := app.has_project_role(p_project_id, 'arquitecto');
  v_is_owner boolean := app.has_project_role(p_project_id, 'propietario');
  v_is_contractor boolean := app.has_project_role(p_project_id, 'contratista');
  v_is_control boolean := app.is_control(p_project_id);
  v_is_reviewer boolean := app.has_project_role(p_project_id, 'revisor');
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
    when p_category in ('anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
                        'secciones', 'curvas_nivel', 'anexos') then
      v_is_architect and v_phase = 'anteproyecto'
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario',
                        'climatizacion', 'paisajismo') then
      v_is_architect and v_phase = 'planos_tecnicos'
    when p_category = 'memoria_descriptiva' then
      v_is_architect and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category = 'inicio_obra' then
      v_is_contractor and v_phase = 'inicio_obra'
    when p_category in ('fotografia', 'reporte', 'inspeccion') then
      (v_is_contractor or v_is_control) and v_phase = 'obra_activa'
    when p_category = 'licencia' then
      v_is_control
    when p_category = 'legal' then
      v_is_reviewer or v_is_control
    when p_category in ('cad', 'otro') then
      (v_is_architect or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'autorizacion_inicial'
    else false
  end;
end;
$$;

-- -----------------------------------------------------------------------------
-- Funciones internas (triggers y utilidades). cde_app no tiene acceso.
-- -----------------------------------------------------------------------------

create function internal.set_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function internal.actor_role(p_project_id uuid) returns text
language sql stable security definer set search_path = public, app
as $$
  select coalesce(
    (select pm.membership_role from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = app.current_user_id() and pm.status = 'active'
      order by pm.created_at limit 1),
    case when app.is_admin() then 'admin_general' when app.is_governance() then 'gobernanza' end,
    case when app.current_user_id() is null then 'system' else 'usuario' end
  )
$$;

create function internal.record_event(
  p_project_id uuid,
  p_event_type text,
  p_from_state text,
  p_to_state text,
  p_entity_type text,
  p_entity_id uuid,
  p_comment text,
  p_metadata jsonb,
  p_visible_to_owner boolean
) returns void
language sql security definer set search_path = public, app, internal
as $$
  insert into public.workflow_events (
    project_id, actor_id, actor_role, event_type, from_state, to_state,
    entity_type, entity_id, comment, metadata, visible_to_owner
  ) values (
    p_project_id, app.current_user_id(), internal.actor_role(p_project_id), p_event_type, p_from_state, p_to_state,
    p_entity_type, p_entity_id, p_comment, coalesce(p_metadata, '{}'::jsonb), p_visible_to_owner
  )
$$;

-- Asigna miembros por rol de usuario (sin duplicar membresias existentes).
create function internal.assign_members(
  p_project_id uuid,
  p_role_keys text[],
  p_membership_role text,
  p_inviter uuid
) returns void
language sql security definer set search_path = public, app, internal
as $$
  insert into public.project_members (project_id, user_id, membership_role, department_id, status, invited_by, approved_by)
  select distinct p_project_id, ur.user_id, p_membership_role, ur.department_id, 'active', p_inviter, p_inviter
  from public.user_roles ur
  join public.profiles p on p.id = ur.user_id and p.status = 'active'
  where ur.is_active
    and ur.role_key = any (p_role_keys)
  on conflict (project_id, user_id, membership_role, department_id) do nothing
$$;

-- Equipo institucional segun la fase: se incorpora conforme avanza el expediente.
create function internal.sync_department_members(p_project_id uuid) returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or v_project.cde_status = 'archive' then
    return;
  end if;

  perform internal.assign_members(p_project_id, array['revision_tecnica', 'legal'], 'revisor', v_project.created_by);
  perform internal.assign_members(p_project_id, array['control_obras'], 'control_obras', v_project.created_by);

  if v_project.phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa', 'cierre') then
    perform internal.assign_members(p_project_id, array['electrica', 'hidrosanitaria', 'paisajismo'], 'revisor', v_project.created_by);
  end if;
  if v_project.phase in ('inicio_obra', 'obra_activa', 'cierre') then
    perform internal.assign_members(p_project_id, array['mensura', 'seguridad'], 'revisor', v_project.created_by);
  end if;
end;
$$;

create function internal.projects_after_insert() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  perform internal.sync_department_members(new.id);
  return new;
end;
$$;

-- Registra cambios de fase/estado/avance como evento y notifica al equipo.
create function internal.projects_after_update() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if old.phase is distinct from new.phase then
    perform internal.sync_department_members(new.id);
  end if;

  if old.phase is not distinct from new.phase
     and old.cde_status is not distinct from new.cde_status
     and old.operational_status is not distinct from new.operational_status
     and old.progress_percent is not distinct from new.progress_percent then
    return new;
  end if;

  perform internal.record_event(
    new.id, 'project_update', old.operational_status, new.operational_status, 'project', new.id,
    null,
    jsonb_build_object(
      'phase_before', old.phase, 'phase_after', new.phase,
      'cde_status_before', old.cde_status, 'cde_status_after', new.cde_status,
      'progress_before', old.progress_percent, 'progress_after', new.progress_percent
    ),
    true
  );

  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.id, 'project_status_update', 'Actualización del expediente',
         format('El expediente %s está en fase %s, estado %s, con avance físico de %s%%.',
                new.project_code, new.phase, new.operational_status, new.progress_percent)
  from public.project_members pm
  where pm.project_id = new.id
    and pm.status = 'active'
    and pm.user_id is distinct from app.current_user_id();

  return new;
end;
$$;

create function internal.logbook_sync_progress() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if new.progress_percent is not null then
    update public.projects
    set progress_percent = greatest(progress_percent, new.progress_percent)
    where id = new.project_id;
  end if;
  return new;
end;
$$;

create function internal.reviews_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_label text := case new.decision
    when 'aprobado' then 'aprobada'
    when 'rechazado' then 'rechazada'
    when 'devuelto' then 'devuelta para corrección'
    when 'comentado' then 'comentada'
    else 'pendiente'
  end;
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.project_id, 'review_decision', 'Actualización de revisión documental',
         format('Una revisión de la etapa %s fue %s.', new.workflow_stage, v_label)
  from public.project_members pm
  where pm.project_id = new.project_id
    and pm.status = 'active'
    and pm.user_id <> new.reviewer_id;
  return new;
end;
$$;

create function internal.contractor_requests_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_label text := case new.status
    when 'submitted' then 'enviada'
    when 'in_review' then 'en revisión'
    when 'scheduled' then 'programada'
    when 'approved' then 'aprobada'
    when 'rejected' then 'rechazada'
    when 'completed' then 'completada'
    when 'cancelled' then 'cancelada'
    else new.status
  end;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct r.user_id, new.project_id, 'contractor_request_status', 'Actualización de solicitud de obra',
         format('La solicitud %s está %s.', new.request_type, v_label)
  from (
    select new.requested_by as user_id
    union
    select pm.user_id from public.project_members pm
      where pm.project_id = new.project_id and pm.status = 'active' and pm.membership_role = 'control_obras'
  ) r
  where r.user_id is not null;
  return new;
end;
$$;

create function internal.incidents_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct r.user_id, new.project_id, 'incident_update',
         case when tg_op = 'INSERT' then 'Nueva incidencia registrada' else 'Actualización de incidencia' end,
         format('%s: %s', new.severity, new.title)
  from (
    select new.reporter_id as user_id
    union select new.assigned_to
    union select pm.user_id from public.project_members pm
      where pm.project_id = new.project_id and pm.status = 'active' and pm.membership_role = 'control_obras'
  ) r
  where r.user_id is not null;
  return new;
end;
$$;

create function internal.licenses_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  select distinct pm.user_id, new.project_id, 'license_update', 'Actualización de licencia',
         format('La licencia %s está en estado %s.', new.license_number, new.status)
  from public.project_members pm
  where pm.project_id = new.project_id
    and pm.status = 'active'
    and pm.membership_role in ('propietario', 'control_obras');
  return new;
end;
$$;

create function internal.audit_governance() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_events (actor_id, project_id, action, entity_type, entity_id, metadata)
  values (
    app.current_user_id(),
    nullif(v_row ->> 'project_id', '')::uuid,
    lower(tg_op),
    tg_table_name,
    (v_row ->> 'id')::uuid,
    jsonb_build_object(
      'new', case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
      'old', case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end
    )
  );
  return coalesce(new, old);
end;
$$;

-- Historial del activo: alta y correcciones con valor anterior/nuevo.
create function internal.properties_history() returns trigger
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
      case when v_changes ? 'owner_user_id' then 'ownership_change' else 'metadata_correction' end,
      v_changes
    );
  end if;
  return new;
end;
$$;

-- Solo la gobernanza puede cambiar estado o correo de un perfil; cada usuario edita su nombre y telefono.
create function internal.profiles_guard() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
begin
  if (new.status is distinct from old.status or new.email is distinct from old.email)
     and app.current_user_id() is not null
     and not app.can_govern() then
    raise exception 'Solo Gobernanza o Administración pueden cambiar el estado o el correo de un perfil'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create function internal.forbid_mutation() returns trigger
language plpgsql
as $$
begin
  raise exception 'La tabla % es de solo anexar: no admite % ', tg_table_name, tg_op using errcode = '42501';
end;
$$;

-- Triggers
create trigger profiles_updated before update on public.profiles for each row execute function internal.set_updated_at();
create trigger properties_updated before update on public.properties for each row execute function internal.set_updated_at();
create trigger projects_updated before update on public.projects for each row execute function internal.set_updated_at();
create trigger project_members_updated before update on public.project_members for each row execute function internal.set_updated_at();
create trigger documents_updated before update on public.documents for each row execute function internal.set_updated_at();
create trigger document_annotations_updated before update on public.document_annotations for each row execute function internal.set_updated_at();
create trigger reviews_updated before update on public.reviews for each row execute function internal.set_updated_at();
create trigger contractor_requests_updated before update on public.contractor_requests for each row execute function internal.set_updated_at();
create trigger inspections_updated before update on public.inspections for each row execute function internal.set_updated_at();
create trigger incidents_updated before update on public.incidents for each row execute function internal.set_updated_at();

create trigger profiles_guard before update on public.profiles for each row execute function internal.profiles_guard();
create trigger properties_history after insert or update on public.properties for each row execute function internal.properties_history();
create trigger projects_after_insert after insert on public.projects for each row execute function internal.projects_after_insert();
create trigger projects_after_update after update on public.projects for each row execute function internal.projects_after_update();
create trigger logbook_sync_progress after insert on public.logbook_entries for each row execute function internal.logbook_sync_progress();
create trigger reviews_notify after insert on public.reviews for each row execute function internal.reviews_notify();
create trigger contractor_requests_notify after insert or update of status on public.contractor_requests for each row execute function internal.contractor_requests_notify();
create trigger incidents_notify after insert or update of status, severity on public.incidents for each row execute function internal.incidents_notify();
create trigger licenses_notify after insert or update of status on public.licenses for each row execute function internal.licenses_notify();

create trigger audit_profiles after update of status on public.profiles for each row execute function internal.audit_governance();
create trigger audit_user_roles after insert or update on public.user_roles for each row execute function internal.audit_governance();
create trigger audit_project_members after insert or update on public.project_members for each row execute function internal.audit_governance();

create trigger audit_events_append_only before update or delete on public.audit_events for each row execute function internal.forbid_mutation();
create trigger workflow_events_append_only before update or delete on public.workflow_events for each row execute function internal.forbid_mutation();
create trigger property_events_append_only before update or delete on public.property_events for each row execute function internal.forbid_mutation();

-- -----------------------------------------------------------------------------
-- Comandos de dominio (esquema app): gates reales del workflow
-- -----------------------------------------------------------------------------

-- Sesion: perfil, roles y membresias del usuario actual.
create function app.me() returns jsonb
language sql stable security definer set search_path = public, app
as $$
  select jsonb_build_object(
    'profile', to_jsonb(p),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ur.id, 'role_key', ur.role_key, 'department_id', ur.department_id,
        'department_slug', d.slug, 'is_active', ur.is_active))
      from public.user_roles ur
      left join public.departments d on d.id = ur.department_id
      where ur.user_id = p.id and ur.is_active
    ), '[]'::jsonb)
  )
  from public.profiles p
  where p.id = app.current_user_id()
$$;

-- Personas disponibles en modo demo (selector sin contrasena). La API solo la expone con CDE_AUTH_MODE=persona.
create function app.list_demo_personas() returns jsonb
language sql stable security definer set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'email', p.email, 'display_name', p.display_name,
    'roles', (select coalesce(jsonb_agg(ur.role_key order by ur.role_key), '[]'::jsonb)
              from public.user_roles ur where ur.user_id = p.id and ur.is_active)
  ) order by p.display_name), '[]'::jsonb)
  from public.profiles p
  where p.is_demo and p.status = 'active'
$$;

-- El propietario abre un expediente sobre un activo propio y designa arquitecto.
create function app.create_project(
  p_property_id uuid,
  p_project_code text,
  p_title text,
  p_project_type text,
  p_architect_email text
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_property public.properties;
  v_architect uuid;
  v_project public.projects;
  v_code text := nullif(trim(p_project_code), '');
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;

  select * into v_property from public.properties where id = p_property_id;
  if v_property.id is null then
    raise exception 'El activo no existe' using errcode = 'CDE04';
  end if;
  if v_property.status = 'archived' then
    raise exception 'El activo está archivado' using errcode = 'CDE01';
  end if;
  if not (v_property.owner_user_id = v_uid or app.is_admin()) then
    raise exception 'Solo el propietario del activo puede abrir un expediente' using errcode = '42501';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'El título del expediente es obligatorio' using errcode = 'CDE01';
  end if;

  select p.id into v_architect
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key = 'arquitecto'
  where lower(p.email) = lower(trim(p_architect_email)) and p.status = 'active'
  limit 1;
  if v_architect is null then
    raise exception 'El arquitecto indicado no es un arquitecto activo de Costasur' using errcode = 'CDE01';
  end if;

  if v_code is null then
    v_code := format('%s-%s-%s', v_property.property_code, to_char(now(), 'YYYY'),
                     lpad(nextval('internal.project_code_seq')::text, 4, '0'));
  end if;

  insert into public.projects (property_id, project_code, title, project_type, created_by)
  values (p_property_id, v_code, trim(p_title), p_project_type, v_uid)
  returning * into v_project;

  insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
  values (v_project.id, coalesce(v_property.owner_user_id, v_uid), 'propietario', 'active', v_uid, v_uid);
  insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
  values (v_project.id, v_architect, 'arquitecto', 'pending', v_uid);

  perform internal.record_event(v_project.id, 'project_created', null, v_project.phase, 'project', v_project.id,
    null, jsonb_build_object('property_id', p_property_id, 'architect_id', v_architect), true);
  return v_project;
end;
$$;

-- Registra un documento nuevo con su version 1. El archivo ya fue guardado por la API
-- en <project>/<document>/<version>_<nombre>; todo ocurre en una sola transaccion.
create function app.register_document(
  p_document_id uuid,
  p_version_id uuid,
  p_project_id uuid,
  p_category text,
  p_title text,
  p_description text,
  p_visible_to_owner boolean,
  p_original_filename text,
  p_mime_type text,
  p_file_size bigint,
  p_checksum text,
  p_storage_path text,
  p_submit boolean default true
) returns jsonb
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_state text := case when p_submit then 'shared' else 'wip' end;
  v_document public.documents;
  v_version public.document_versions;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.can_upload_category(p_project_id, p_category) then
    raise exception 'No puedes cargar documentos de la categoría "%" en este momento del expediente', p_category
      using errcode = '42501';
  end if;
  if p_storage_path not like p_project_id::text || '/' || p_document_id::text || '/%' then
    raise exception 'Ruta de almacenamiento inválida' using errcode = 'CDE01';
  end if;

  insert into public.documents (id, project_id, category, title, description, cde_state, visible_to_owner, created_by)
  values (p_document_id, p_project_id, p_category, trim(p_title), nullif(trim(p_description), ''), v_state,
          coalesce(p_visible_to_owner, false) or p_category = 'autorizacion', v_uid)
  returning * into v_document;

  insert into public.document_versions (
    id, document_id, version_number, original_filename, storage_path, mime_type,
    file_size_bytes, checksum_sha256, cde_state, uploaded_by, submitted_at
  ) values (
    p_version_id, p_document_id, 1, p_original_filename, p_storage_path, p_mime_type,
    p_file_size, p_checksum, v_state, v_uid, case when p_submit then now() end
  ) returning * into v_version;

  update public.documents set current_version_id = v_version.id where id = p_document_id
  returning * into v_document;

  perform internal.record_event(p_project_id, 'document_registered', null, v_state, 'document', p_document_id,
    v_document.title, jsonb_build_object('category', p_category, 'version', 1), v_document.visible_to_owner);
  return jsonb_build_object('document', to_jsonb(v_document), 'version', to_jsonb(v_version));
end;
$$;

-- Nueva version de un documento existente (v2, v3...). La version vigente pasa a ser la nueva.
create function app.add_document_version(
  p_document_id uuid,
  p_version_id uuid,
  p_original_filename text,
  p_mime_type text,
  p_file_size bigint,
  p_checksum text,
  p_storage_path text,
  p_submit boolean default true
) returns jsonb
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_state text := case when p_submit then 'shared' else 'wip' end;
  v_document public.documents;
  v_version public.document_versions;
  v_next integer;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;

  select * into v_document from public.documents where id = p_document_id for update;
  if v_document.id is null then
    raise exception 'El documento no existe' using errcode = 'CDE04';
  end if;
  if v_document.cde_state = 'archive' then
    raise exception 'El documento está archivado' using errcode = 'CDE01';
  end if;
  if not app.can_upload_category(v_document.project_id, v_document.category) then
    raise exception 'No puedes cargar nuevas versiones de este documento en este momento' using errcode = '42501';
  end if;
  if p_storage_path not like v_document.project_id::text || '/' || p_document_id::text || '/%' then
    raise exception 'Ruta de almacenamiento inválida' using errcode = 'CDE01';
  end if;

  select coalesce(max(version_number), 0) + 1 into v_next
  from public.document_versions where document_id = p_document_id;

  insert into public.document_versions (
    id, document_id, version_number, original_filename, storage_path, mime_type,
    file_size_bytes, checksum_sha256, cde_state, uploaded_by, submitted_at
  ) values (
    p_version_id, p_document_id, v_next, p_original_filename, p_storage_path, p_mime_type,
    p_file_size, p_checksum, v_state, v_uid, case when p_submit then now() end
  ) returning * into v_version;

  update public.documents set current_version_id = v_version.id, cde_state = v_state
  where id = p_document_id returning * into v_document;

  perform internal.record_event(v_document.project_id, 'document_version_added', null, v_state, 'document', p_document_id,
    v_document.title, jsonb_build_object('category', v_document.category, 'version', v_next), v_document.visible_to_owner);
  return jsonb_build_object('document', to_jsonb(v_document), 'version', to_jsonb(v_version));
end;
$$;

-- Somete a revision una version guardada como borrador (wip -> shared).
create function app.submit_document_version(p_version_id uuid) returns public.document_versions
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_document public.documents;
  v_version public.document_versions;
begin
  select dv.* into v_version from public.document_versions dv where dv.id = p_version_id for update;
  if v_version.id is null then
    raise exception 'La versión no existe' using errcode = 'CDE04';
  end if;
  select * into v_document from public.documents where id = v_version.document_id;
  if not app.can_upload_category(v_document.project_id, v_document.category) then
    raise exception 'No puedes someter este documento' using errcode = '42501';
  end if;
  if v_document.current_version_id <> v_version.id or v_version.cde_state <> 'wip' then
    raise exception 'Solo la versión vigente en borrador puede someterse a revisión' using errcode = 'CDE01';
  end if;

  update public.document_versions set cde_state = 'shared', submitted_at = now()
  where id = p_version_id returning * into v_version;
  update public.documents set cde_state = 'shared' where id = v_document.id;

  perform internal.record_event(v_document.project_id, 'document_submitted', 'wip', 'shared', 'document', v_document.id,
    v_document.title, jsonb_build_object('version', v_version.version_number), v_document.visible_to_owner);
  return v_version;
end;
$$;

-- Revision documental por etapa. Aprobaciones de Revision Tecnica avanzan la fase;
-- las de disciplinas (electrica, hidrosanitaria, paisajismo) quedan registradas sin avanzar la fase.
create function app.submit_workflow_review(
  p_project_id uuid,
  p_document_version_id uuid,
  p_workflow_stage text,
  p_decision text,
  p_comment text
) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_document public.documents;
  v_version public.document_versions;
  v_member public.project_members;
  v_role text;
  v_decider boolean := false;
  v_discipline_ok boolean := false;
  v_department uuid;
  v_phase text;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_decision not in ('comentado', 'devuelto', 'aprobado', 'rechazado') then
    raise exception 'Decisión inválida' using errcode = 'CDE01';
  end if;
  if p_workflow_stage not in ('autorizacion', 'anteproyecto', 'planos_tecnicos', 'legal', 'inicio_obra') then
    raise exception 'Etapa inválida' using errcode = 'CDE01';
  end if;

  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;

  select dv.* into v_version
  from public.document_versions dv
  join public.documents d on d.id = dv.document_id
  where dv.id = p_document_version_id and d.project_id = p_project_id;
  if v_version.id is null then
    raise exception 'La versión no pertenece al expediente' using errcode = 'CDE04';
  end if;
  select * into v_document from public.documents where id = v_version.document_id;

  if v_document.current_version_id <> v_version.id then
    raise exception 'Solo se puede revisar la versión vigente del documento' using errcode = 'CDE01';
  end if;
  if v_version.cde_state <> 'shared' then
    raise exception 'La versión no está sometida a revisión' using errcode = 'CDE01';
  end if;

  if (p_workflow_stage = 'autorizacion' and v_project.phase <> 'autorizacion_inicial')
     or (p_workflow_stage = 'anteproyecto' and v_project.phase <> 'anteproyecto')
     or (p_workflow_stage = 'planos_tecnicos' and v_project.phase <> 'planos_tecnicos') then
    raise exception 'El expediente no está en la fase correspondiente a esta revisión' using errcode = 'CDE01';
  end if;

  if p_workflow_stage = 'autorizacion' and v_document.category <> 'autorizacion' then
    raise exception 'La revisión de autorización requiere una carta de autorización' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'anteproyecto' and v_document.category not in (
       'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones', 'secciones',
       'curvas_nivel', 'memoria_descriptiva', 'anexos') then
    raise exception 'La revisión de anteproyecto requiere un documento del paquete de anteproyecto' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'planos_tecnicos' and v_document.category not in (
       'arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion',
       'paisajismo', 'memoria_descriptiva') then
    raise exception 'La revisión técnica requiere un plano técnico' using errcode = 'CDE01';
  end if;

  -- Quien revisa: administrador, o miembro "revisor" cuyo rol y departamento correspondan a la etapa.
  if app.is_admin() then
    v_decider := true;
    select id into v_department from public.departments
    where slug = case when p_workflow_stage = 'legal' then 'legal'
                      when p_workflow_stage = 'inicio_obra' then 'control_obras'
                      else 'arquitectura' end;
  else
    for v_member in
      select pm.* from public.project_members pm
      where pm.project_id = p_project_id and pm.user_id = v_uid
        and pm.status = 'active' and pm.membership_role = 'revisor'
    loop
      for v_role in
        select ur.role_key from public.user_roles ur
        where ur.user_id = v_uid and ur.is_active and ur.department_id is not distinct from v_member.department_id
      loop
        if p_workflow_stage in ('autorizacion', 'anteproyecto') and v_role = 'revision_tecnica' then
          v_decider := true; v_department := v_member.department_id;
        elsif p_workflow_stage = 'planos_tecnicos' and v_role = 'revision_tecnica' then
          v_decider := true; v_department := v_member.department_id;
        elsif p_workflow_stage = 'planos_tecnicos' and (
              (v_role = 'electrica' and v_document.category = 'electrico')
           or (v_role = 'hidrosanitaria' and v_document.category = 'hidrosanitario')
           or (v_role = 'paisajismo' and v_document.category = 'paisajismo')) then
          v_discipline_ok := true; v_department := v_member.department_id;
        elsif p_workflow_stage = 'legal' and v_role = 'legal' then
          v_department := v_member.department_id;
          v_discipline_ok := true;
        end if;
      end loop;
    end loop;
  end if;

  if v_department is null or not (v_decider or v_discipline_ok) then
    raise exception 'No estás autorizado para esta revisión' using errcode = '42501';
  end if;

  insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment)
  values (p_project_id, p_document_version_id, v_department, v_uid, p_workflow_stage, p_decision, nullif(trim(p_comment), ''));

  -- Estado de la version y del documento.
  if p_decision = 'aprobado' then
    update public.document_versions set cde_state = 'published', reviewed_at = now(), approved_at = now()
    where id = p_document_version_id;
    update public.documents set cde_state = 'published' where id = v_document.id;
  elsif p_decision in ('devuelto', 'rechazado') then
    update public.document_versions
    set cde_state = 'wip', reviewed_at = now(), rejected_at = now(), rejection_reason = nullif(trim(p_comment), '')
    where id = p_document_version_id;
    update public.documents set cde_state = 'wip' where id = v_document.id;
  else
    update public.document_versions set reviewed_at = now() where id = p_document_version_id;
  end if;

  -- Transicion de fase (solo decisiones de quien decide).
  v_phase := v_project.phase;
  v_status := v_project.operational_status;
  if v_decider and p_decision = 'aprobado' then
    if p_workflow_stage = 'autorizacion' then
      v_phase := 'anteproyecto'; v_status := 'en_revision';
      update public.project_members set status = 'active', approved_by = v_uid
      where project_id = p_project_id and membership_role = 'arquitecto' and status = 'pending';
    elsif p_workflow_stage = 'anteproyecto' then
      v_phase := 'planos_tecnicos'; v_status := 'en_revision';
    elsif p_workflow_stage = 'planos_tecnicos' then
      v_phase := 'inicio_obra'; v_status := 'aprobado';
    end if;
  elsif v_decider and p_decision in ('devuelto', 'rechazado') then
    v_status := 'en_revision';
  end if;

  update public.projects
  set phase = v_phase,
      operational_status = v_status,
      cde_status = case when p_decision = 'aprobado' then 'shared' else cde_status end
  where id = p_project_id
  returning * into v_project;

  perform internal.record_event(p_project_id, 'review_submitted', null, p_decision, 'document', v_document.id,
    nullif(trim(p_comment), ''),
    jsonb_build_object('stage', p_workflow_stage, 'version', v_version.version_number, 'document_title', v_document.title),
    false);
  return v_project;
end;
$$;

-- Solo el propietario autoriza al contratista, y solo cuando los planos tecnicos estan aprobados.
create function app.authorize_contractor(p_project_id uuid, p_contractor_email text)
returns public.project_members
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_contractor uuid;
  v_member public.project_members;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_property_owner(v_project.property_id) or app.has_project_role(p_project_id, 'propietario')) then
    raise exception 'Solo el propietario puede autorizar al contratista' using errcode = '42501';
  end if;
  if v_project.phase <> 'inicio_obra' then
    raise exception 'Los planos técnicos deben estar aprobados antes de autorizar al contratista' using errcode = 'CDE01';
  end if;

  select p.id into v_contractor
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key = 'contratista'
  where lower(p.email) = lower(trim(p_contractor_email)) and p.status = 'active'
  limit 1;
  if v_contractor is null then
    raise exception 'El contratista indicado no es un contratista activo de Costasur' using errcode = 'CDE01';
  end if;

  insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
  values (p_project_id, v_contractor, 'contratista', 'active', v_uid, v_uid)
  on conflict (project_id, user_id, membership_role, department_id)
  do update set status = 'active', approved_by = excluded.approved_by
  returning * into v_member;

  perform internal.record_event(p_project_id, 'contractor_authorized', null, null, 'project_member', v_member.id,
    null, jsonb_build_object('contractor_id', v_contractor), true);
  return v_member;
end;
$$;

-- Solicitudes del contratista autorizado: inicio de obra, inspecciones, vaciados...
create function app.create_contractor_request(
  p_project_id uuid,
  p_request_type text,
  p_requested_date date,
  p_description text
) returns public.contractor_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_project public.projects;
  v_request public.contractor_requests;
begin
  if not app.has_project_role(p_project_id, 'contratista') then
    raise exception 'El contratista no está autorizado en este expediente' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;

  if p_request_type = 'inicio_obra' and v_project.phase <> 'inicio_obra' then
    raise exception 'El expediente no está listo para solicitar el inicio de obra' using errcode = 'CDE01';
  end if;
  if p_request_type <> 'inicio_obra' and v_project.phase <> 'obra_activa' then
    raise exception 'Esta solicitud requiere una obra activa' using errcode = 'CDE01';
  end if;
  if p_request_type = 'inicio_obra' and exists (
       select 1 from public.contractor_requests r
       where r.project_id = p_project_id and r.request_type = 'inicio_obra'
         and r.status in ('submitted', 'in_review')) then
    raise exception 'Ya existe una solicitud de inicio de obra en trámite' using errcode = 'CDE01';
  end if;

  insert into public.contractor_requests (project_id, requested_by, request_type, requested_date, description, status)
  values (p_project_id, v_uid, p_request_type, p_requested_date, nullif(trim(p_description), ''), 'submitted')
  returning * into v_request;

  perform internal.record_event(p_project_id, 'contractor_request_created', null, 'submitted', 'contractor_request',
    v_request.id, nullif(trim(p_description), ''), jsonb_build_object('request_type', p_request_type), false);
  return v_request;
end;
$$;

-- Control de Obras resuelve solicitudes. Aprobar el inicio de obra activa la obra.
create function app.resolve_contractor_request(p_request_id uuid, p_status text, p_comment text)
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

  update public.contractor_requests
  set status = p_status,
      description = case when nullif(trim(p_comment), '') is null then description
                         else concat_ws(E'\n\n', description, trim(p_comment)) end
  where id = p_request_id
  returning * into v_request;

  if p_status = 'approved' and v_request.request_type = 'inicio_obra' then
    update public.projects
    set phase = 'obra_activa', operational_status = 'obra_activa', cde_status = 'shared',
        start_date = coalesce(start_date, current_date)
    where id = v_request.project_id and phase = 'inicio_obra';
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

-- Control de Obras gestiona el estado operativo de la obra activa.
create function app.set_project_status(p_project_id uuid, p_status text, p_comment text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  if p_status not in ('obra_activa', 'critica', 'paralizada', 'finalizada') then
    raise exception 'Estado operativo inválido' using errcode = 'CDE01';
  end if;
  if not app.is_control(p_project_id) then
    raise exception 'Solo Control de Obras puede cambiar el estado operativo' using errcode = '42501';
  end if;

  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if v_project.phase not in ('obra_activa', 'cierre') then
    raise exception 'El estado operativo solo se gestiona durante la obra' using errcode = 'CDE01';
  end if;

  update public.projects
  set operational_status = p_status,
      phase = case when p_status = 'finalizada' then 'cierre' else 'obra_activa' end,
      progress_percent = case when p_status = 'finalizada' then 100 else progress_percent end
  where id = p_project_id
  returning * into v_project;

  perform internal.record_event(p_project_id, 'status_changed', null, p_status, 'project', p_project_id,
    nullif(trim(p_comment), ''), '{}'::jsonb, true);
  return v_project;
end;
$$;

-- -----------------------------------------------------------------------------
-- Seguridad a nivel de fila (RLS) y permisos del rol cde_app
-- -----------------------------------------------------------------------------

alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.properties enable row level security;
alter table public.property_events enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_annotations enable row level security;
alter table public.reviews enable row level security;
alter table public.workflow_events enable row level security;
alter table public.contractor_requests enable row level security;
alter table public.inspections enable row level security;
alter table public.logbook_entries enable row level security;
alter table public.incidents enable row level security;
alter table public.licenses enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_events enable row level security;

-- Lectura
create policy departments_read on public.departments for select to cde_app
  using (true);

create policy profiles_read on public.profiles for select to cde_app
  using (id = (select app.current_user_id()) or app.can_govern() or app.shares_project_with(id));
create policy profiles_update on public.profiles for update to cde_app
  using (id = (select app.current_user_id()) or app.can_govern())
  with check (id = (select app.current_user_id()) or app.can_govern());

create policy user_roles_read on public.user_roles for select to cde_app
  using (user_id = (select app.current_user_id()) or app.can_govern());
create policy user_roles_insert on public.user_roles for insert to cde_app
  with check (app.can_govern());
create policy user_roles_update on public.user_roles for update to cde_app
  using (app.can_govern()) with check (app.can_govern());

create policy properties_read on public.properties for select to cde_app
  using (
    owner_user_id = (select app.current_user_id())
    or app.can_read_inventory()
    or exists (select 1 from public.projects pr where pr.property_id = properties.id and app.can_access_project(pr.id))
  );
create policy properties_insert on public.properties for insert to cde_app
  with check (app.can_govern());
create policy properties_update on public.properties for update to cde_app
  using (app.can_govern()) with check (app.can_govern());

create policy property_events_read on public.property_events for select to cde_app
  using (app.can_govern() or app.can_read_inventory());

create policy projects_read on public.projects for select to cde_app
  using (app.can_access_project(id) or app.is_governance());

create policy project_members_read on public.project_members for select to cde_app
  using (app.can_access_project(project_id) or app.is_governance());
create policy project_members_insert on public.project_members for insert to cde_app
  with check (app.can_govern());
create policy project_members_update on public.project_members for update to cde_app
  using (app.can_govern()) with check (app.can_govern());

create policy documents_read on public.documents for select to cde_app
  using (app.can_access_project(project_id) and (app.can_see_internal(project_id) or visible_to_owner));

create policy document_versions_read on public.document_versions for select to cde_app
  using (app.can_read_document(document_id));

create policy document_annotations_read on public.document_annotations for select to cde_app
  using (
    app.can_read_document((select dv.document_id from public.document_versions dv where dv.id = document_version_id))
    and (visibility = 'published' or app.can_see_internal(app.project_of_version(document_version_id)))
  );
create policy document_annotations_insert on public.document_annotations for insert to cde_app
  with check (
    author_id = (select app.current_user_id())
    and app.can_see_internal(app.project_of_version(document_version_id))
  );
create policy document_annotations_update on public.document_annotations for update to cde_app
  using (author_id = (select app.current_user_id()) or app.is_admin())
  with check (author_id = (select app.current_user_id()) or app.is_admin());

create policy reviews_read on public.reviews for select to cde_app
  using (app.can_see_internal(project_id));

create policy workflow_events_read on public.workflow_events for select to cde_app
  using (app.can_see_internal(project_id) or (visible_to_owner and app.can_access_project(project_id)));

create policy contractor_requests_read on public.contractor_requests for select to cde_app
  using (app.can_see_internal(project_id));

create policy inspections_read on public.inspections for select to cde_app
  using (app.can_see_internal(project_id));
create policy inspections_insert on public.inspections for insert to cde_app
  with check (app.is_control(project_id));
create policy inspections_update on public.inspections for update to cde_app
  using (app.is_control(project_id)) with check (app.is_control(project_id));

create policy logbook_read on public.logbook_entries for select to cde_app
  using (app.can_see_internal(project_id));
create policy logbook_insert on public.logbook_entries for insert to cde_app
  with check (
    author_id = (select app.current_user_id())
    and app.project_phase(project_id) = 'obra_activa'
    and (app.has_project_role(project_id, 'contratista') or app.is_control(project_id))
  );

create policy incidents_read on public.incidents for select to cde_app
  using (app.can_see_internal(project_id));
create policy incidents_insert on public.incidents for insert to cde_app
  with check (reporter_id = (select app.current_user_id()) and app.can_see_internal(project_id));
create policy incidents_update on public.incidents for update to cde_app
  using (app.is_control(project_id)) with check (app.is_control(project_id));

create policy licenses_read on public.licenses for select to cde_app
  using (app.can_access_project(project_id));
create policy licenses_insert on public.licenses for insert to cde_app
  with check (app.is_control(project_id));
create policy licenses_update on public.licenses for update to cde_app
  using (app.is_control(project_id)) with check (app.is_control(project_id));

create policy notifications_read on public.notifications for select to cde_app
  using (user_id = (select app.current_user_id()));
create policy notifications_update on public.notifications for update to cde_app
  using (user_id = (select app.current_user_id())) with check (user_id = (select app.current_user_id()));

create policy audit_events_read on public.audit_events for select to cde_app
  using (app.can_govern());

-- Permisos de tabla: lectura general (filtrada por RLS) y escrituras puntuales.
-- Ninguna tabla concede DELETE: los registros se archivan, no se borran.
grant select on all tables in schema public to cde_app;
grant insert, update on public.user_roles, public.project_members, public.properties to cde_app;
grant update (display_name, phone, status) on public.profiles to cde_app;
grant insert on public.document_annotations, public.logbook_entries, public.incidents to cde_app;
grant insert, update on public.inspections, public.licenses to cde_app;
grant update (status, content, visibility) on public.document_annotations to cde_app;
grant update (status, severity, assigned_to, resolution, resolved_at, title, description) on public.incidents to cde_app;
grant update (read_at) on public.notifications to cde_app;
