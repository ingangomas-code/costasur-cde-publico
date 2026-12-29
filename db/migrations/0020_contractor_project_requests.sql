-- =============================================================================
-- 0020 - Solicitud de proyecto iniciada por el contratista (Agente B)
--
-- Porta la regla de las migraciones 037/038 del MVP anterior, redisenada:
--   * El contratista con rol activo propone un expediente sobre un activo existente
--     (codigo del activo + datos del propietario + alcance de los trabajos).
--   * Revision doble e independiente: Legal valida los datos del propietario y la
--     titularidad del activo; Control de Obras valida al contratista y el alcance.
--   * Solo con ambas aprobaciones se abre el expediente, siempre sobre el activo
--     existente (nunca se crea ni duplica un activo).
--   * El expediente nace en autorizacion_inicial y sigue TODOS los gates normales:
--     el contratista queda designado (membresia "pending") y solo se activa cuando
--     el propietario lo autoriza con app.authorize_contractor tras aprobar los planos.
--   * Sin INSERT/UPDATE directos para cde_app: todo pasa por funciones app.*.
--     Auditoria y notificaciones por trigger.
--   * Adjuntos (formulario de inicio, partidas): pendientes; los documentos del CDE
--     exigen expediente y pertenecen al modulo de documentos.
-- =============================================================================

create table public.contractor_project_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.profiles (id) on delete restrict,
  property_reference text not null,
  project_title text not null,
  project_type text not null check (project_type in (
    'obra_nueva', 'remodelacion', 'ampliacion', 'renovacion', 'area_anexa', 'otro'
  )),
  owner_name text not null,
  owner_email text not null,
  architect_email text,
  company_name text not null,
  company_phone text,
  work_items text not null,
  estimated_duration text not null,
  status text not null default 'submitted' check (status in ('submitted', 'in_review', 'approved', 'rejected')),
  legal_status text not null default 'pending' check (legal_status in ('pending', 'in_review', 'approved', 'rejected')),
  legal_note text,
  legal_reviewed_by uuid references public.profiles (id) on delete restrict,
  legal_reviewed_at timestamptz,
  control_status text not null default 'pending' check (control_status in ('pending', 'in_review', 'approved', 'rejected')),
  control_note text,
  control_reviewed_by uuid references public.profiles (id) on delete restrict,
  control_reviewed_at timestamptz,
  -- Resueltos por Legal al aprobar (activo existente y su titular).
  property_id uuid references public.properties (id) on delete restrict,
  owner_user_id uuid references public.profiles (id) on delete restrict,
  -- Expediente abierto al completarse la doble aprobacion.
  project_id uuid references public.projects (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contractor_project_requests_requester_idx
  on public.contractor_project_requests (requested_by, created_at desc);
create index contractor_project_requests_status_idx
  on public.contractor_project_requests (status, created_at desc);
create index contractor_project_requests_legal_reviewer_idx
  on public.contractor_project_requests (legal_reviewed_by);
create index contractor_project_requests_control_reviewer_idx
  on public.contractor_project_requests (control_reviewed_by);
create index contractor_project_requests_property_idx
  on public.contractor_project_requests (property_id);
create index contractor_project_requests_owner_idx
  on public.contractor_project_requests (owner_user_id);
create index contractor_project_requests_project_idx
  on public.contractor_project_requests (project_id);
-- Una sola solicitud en tramite por activo.
create unique index contractor_project_requests_open_property_key
  on public.contractor_project_requests (lower(property_reference))
  where status in ('submitted', 'in_review');

-- -----------------------------------------------------------------------------
-- Triggers: updated_at, auditoria y notificaciones
-- -----------------------------------------------------------------------------

create function internal.contractor_project_requests_notify() returns trigger
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_label text;
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, project_id, notification_type, title, body)
    select distinct ur.user_id, null::uuid, 'contractor_project_request',
           'Nueva solicitud de proyecto de contratista',
           format('Solicitud «%s» sobre %s pendiente de revisión de Legal y Control de Obras.',
                  new.project_title, new.property_reference)
    from public.user_roles ur
    join public.profiles p on p.id = ur.user_id and p.status = 'active'
    where ur.is_active
      and ur.role_key in ('legal', 'control_obras')
      and ur.user_id <> new.requested_by;
    return new;
  end if;

  if old.legal_status is distinct from new.legal_status
     or old.control_status is distinct from new.control_status then
    v_label := case new.status
      when 'approved' then 'aprobada: se abrió el expediente'
      when 'rejected' then 'rechazada'
      else 'en revisión'
    end;
    insert into public.notifications (user_id, project_id, notification_type, title, body)
    values (
      new.requested_by, new.project_id, 'contractor_project_request_review',
      'Actualización de tu solicitud de proyecto',
      format('La solicitud «%s» está %s (Legal: %s, Control de Obras: %s).',
             new.project_title, v_label, new.legal_status, new.control_status)
    );
  end if;

  if old.status is distinct from new.status and new.status = 'approved' and new.owner_user_id is not null then
    insert into public.notifications (user_id, project_id, notification_type, title, body)
    values (
      new.owner_user_id, new.project_id, 'contractor_project_approved',
      'Nuevo expediente sobre tu propiedad',
      format('Se abrió el expediente «%s» a partir de la solicitud de %s, validada por Legal y Control de Obras.',
             new.project_title, new.company_name)
    );
  end if;
  return new;
end;
$$;

create trigger contractor_project_requests_updated
  before update on public.contractor_project_requests
  for each row execute function internal.set_updated_at();
create trigger contractor_project_requests_notify
  after insert or update on public.contractor_project_requests
  for each row execute function internal.contractor_project_requests_notify();
create trigger audit_contractor_project_requests
  after insert or update on public.contractor_project_requests
  for each row execute function internal.audit_governance();

-- -----------------------------------------------------------------------------
-- Comandos (esquema app)
-- -----------------------------------------------------------------------------

-- El contratista con rol activo propone un expediente sobre un activo existente.
create function app.create_contractor_project_request(
  p_property_reference text,
  p_project_title text,
  p_project_type text,
  p_owner_name text,
  p_owner_email text,
  p_architect_email text,
  p_company_name text,
  p_company_phone text,
  p_work_items text,
  p_estimated_duration text
) returns public.contractor_project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_request public.contractor_project_requests;
  v_architect_email text := nullif(lower(trim(p_architect_email)), '');
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not app.has_role('contratista') then
    raise exception 'Solo un contratista activo puede solicitar un proyecto' using errcode = '42501';
  end if;
  if p_project_type is null or p_project_type not in (
       'obra_nueva', 'remodelacion', 'ampliacion', 'renovacion', 'area_anexa', 'otro') then
    raise exception 'Tipo de proyecto inválido' using errcode = 'CDE01';
  end if;
  if nullif(trim(p_property_reference), '') is null
     or nullif(trim(p_project_title), '') is null
     or nullif(trim(p_owner_name), '') is null
     or nullif(trim(p_owner_email), '') is null
     or nullif(trim(p_company_name), '') is null
     or nullif(trim(p_work_items), '') is null
     or nullif(trim(p_estimated_duration), '') is null then
    raise exception 'Completa todos los campos obligatorios de la solicitud' using errcode = 'CDE01';
  end if;
  if v_architect_email is not null and not exists (
       select 1 from public.profiles p
       join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key = 'arquitecto'
       where lower(p.email) = v_architect_email and p.status = 'active') then
    raise exception 'El arquitecto indicado no es un arquitecto activo de Costasur' using errcode = 'CDE01';
  end if;
  if exists (
       select 1 from public.contractor_project_requests r
       where lower(r.property_reference) = lower(trim(p_property_reference))
         and r.status in ('submitted', 'in_review')) then
    raise exception 'Ya existe una solicitud de proyecto en trámite para ese activo' using errcode = 'CDE01';
  end if;

  insert into public.contractor_project_requests (
    requested_by, property_reference, project_title, project_type, owner_name, owner_email,
    architect_email, company_name, company_phone, work_items, estimated_duration
  ) values (
    v_uid, upper(trim(p_property_reference)), trim(p_project_title), p_project_type, trim(p_owner_name),
    lower(trim(p_owner_email)), v_architect_email, trim(p_company_name), nullif(trim(p_company_phone), ''),
    trim(p_work_items), trim(p_estimated_duration)
  ) returning * into v_request;
  return v_request;
end;
$$;

-- Revision doble: Legal (propietario y titularidad) y Control de Obras (contratista y alcance).
-- Con ambas aprobaciones se abre el expediente sobre el activo existente.
create function app.review_contractor_project_request(
  p_request_id uuid,
  p_department text,
  p_decision text,
  p_note text
) returns public.contractor_project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_request public.contractor_project_requests;
  v_property public.properties;
  v_owner uuid;
  v_architect uuid;
  v_project public.projects;
  v_note text := nullif(trim(p_note), '');
  v_legal text;
  v_control text;
  v_status text;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if p_department is null or p_department not in ('legal', 'control_obras') then
    raise exception 'Departamento de revisión inválido' using errcode = 'CDE01';
  end if;
  if p_decision is null or p_decision not in ('in_review', 'approved', 'rejected') then
    raise exception 'Decisión inválida' using errcode = 'CDE01';
  end if;

  select * into v_request from public.contractor_project_requests where id = p_request_id for update;
  if v_request.id is null then
    raise exception 'La solicitud no existe' using errcode = 'CDE04';
  end if;
  if not (app.is_admin() or app.has_role(p_department)) then
    raise exception 'No estás autorizado para revisar esta solicitud por ese departamento' using errcode = '42501';
  end if;
  if v_request.status in ('approved', 'rejected') then
    raise exception 'La solicitud ya fue resuelta' using errcode = 'CDE01';
  end if;
  if (p_department = 'legal' and v_request.legal_status in ('approved', 'rejected'))
     or (p_department = 'control_obras' and v_request.control_status in ('approved', 'rejected')) then
    raise exception 'Este departamento ya emitió su decisión' using errcode = 'CDE01';
  end if;
  if p_decision = 'rejected' and v_note is null then
    raise exception 'Indica el motivo del rechazo' using errcode = 'CDE01';
  end if;

  v_legal := case when p_department = 'legal' then p_decision else v_request.legal_status end;
  v_control := case when p_department = 'control_obras' then p_decision else v_request.control_status end;

  -- Legal solo aprueba si el activo existe, esta vigente y pertenece al propietario indicado.
  if p_department = 'legal' and p_decision = 'approved' then
    select p.id into v_owner
    from public.profiles p
    where lower(p.email) = v_request.owner_email and p.status = 'active';
    select * into v_property
    from public.properties p
    where lower(p.property_code) = lower(v_request.property_reference) and p.status <> 'archived';
    if v_owner is null or v_property.id is null or v_property.owner_user_id is distinct from v_owner then
      raise exception 'Legal no puede aprobar: el activo no existe, está archivado o no pertenece al propietario indicado'
        using errcode = 'CDE01';
    end if;
  else
    v_owner := v_request.owner_user_id;
    select * into v_property from public.properties where id = v_request.property_id;
  end if;

  v_status := case
    when v_legal = 'rejected' or v_control = 'rejected' then 'rejected'
    when v_legal = 'approved' and v_control = 'approved' then 'approved'
    else 'in_review'
  end;

  if v_status = 'approved' then
    insert into public.projects (property_id, project_code, title, project_type, created_by)
    values (
      v_property.id,
      format('%s-%s-%s', v_property.property_code, to_char(now(), 'YYYY'),
             lpad(nextval('internal.project_code_seq')::text, 4, '0')),
      v_request.project_title,
      v_request.project_type,
      v_request.requested_by
    ) returning * into v_project;

    insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
    values (v_project.id, v_owner, 'propietario', 'active', v_request.requested_by, v_uid);
    -- Designado, no autorizado: el propietario lo activa con app.authorize_contractor en inicio_obra.
    insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
    values (v_project.id, v_request.requested_by, 'contratista', 'pending', v_request.requested_by);

    if v_request.architect_email is not null then
      select p.id into v_architect
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key = 'arquitecto'
      where lower(p.email) = v_request.architect_email and p.status = 'active'
      limit 1;
      if v_architect is not null then
        insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
        values (v_project.id, v_architect, 'arquitecto', 'pending', v_request.requested_by);
      end if;
    end if;

    perform internal.record_event(v_project.id, 'project_created', null, v_project.phase, 'project', v_project.id,
      'Expediente abierto desde una solicitud de contratista validada por Legal y Control de Obras.',
      jsonb_build_object('source', 'contractor_project_request', 'request_id', v_request.id,
                         'property_id', v_property.id, 'architect_id', v_architect),
      true);
  end if;

  update public.contractor_project_requests
  set legal_status = v_legal,
      legal_note = case when p_department = 'legal' then v_note else legal_note end,
      legal_reviewed_by = case when p_department = 'legal' then v_uid else legal_reviewed_by end,
      legal_reviewed_at = case when p_department = 'legal' then now() else legal_reviewed_at end,
      control_status = v_control,
      control_note = case when p_department = 'control_obras' then v_note else control_note end,
      control_reviewed_by = case when p_department = 'control_obras' then v_uid else control_reviewed_by end,
      control_reviewed_at = case when p_department = 'control_obras' then now() else control_reviewed_at end,
      property_id = coalesce(v_property.id, property_id),
      owner_user_id = coalesce(v_owner, owner_user_id),
      project_id = coalesce(v_project.id, project_id),
      status = v_status
  where id = p_request_id
  returning * into v_request;
  return v_request;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS: lectura para quien solicita, Legal, Control de Obras y Administracion.
-- Ninguna escritura directa: solo las funciones anteriores.
-- -----------------------------------------------------------------------------

alter table public.contractor_project_requests enable row level security;

create policy contractor_project_requests_read on public.contractor_project_requests for select to cde_app
  using (
    requested_by = (select app.current_user_id())
    or app.is_admin()
    or app.has_role('legal')
    or app.has_role('control_obras')
  );

revoke all on public.contractor_project_requests from cde_app;
grant select on public.contractor_project_requests to cde_app;
