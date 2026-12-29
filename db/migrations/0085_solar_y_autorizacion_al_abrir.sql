-- ==================================================================================
-- 0085 - Solar solo con obra nueva o limpieza, y abrir el proyecto ya es la autorización
--        (decisiones del autor, 28/11/2026)
--
-- 1. Un solar sin construir solo admite obra nueva o limpieza del solar (vía de mantenimiento).
--    Remodelación, anexo, ampliación, demolición, paisajismo o paneles no tienen sentido en un
--    solar vacío. La verja perimetral va con los planos aprobados de la obra nueva.
-- 2. Cuando el propietario abre el proyecto desde su perfil y pone el correo del arquitecto o
--    del contratista, eso es la autorización (evidencia «cde»): no hay un segundo paso. El CDE
--    genera la carta de autorización con esos datos (app.authorization_letter). El profesional
--    acepta el encargo con un clic (o lo rechaza) y entonces el expediente avanza.
-- 3. Si el propietario no usa el sistema, el arquitecto o el contratista piden la apertura desde
--    su perfil (solicitud de apertura, antes solo del contratista) y suben la carta firmada; la
--    valida Arquitectura (R2.1).
-- ==================================================================================

-- ------------------------------------------------------- 1. Solar: obra nueva o limpieza
create or replace function internal.projects_one_new_build()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_code text;
begin
  if new.phase = 'archivo' then
    return new;
  end if;
  -- [0085] En un solar sin construir solo cabe la obra nueva o la limpieza del solar.
  if (select build_status from public.properties where id = new.property_id) = 'solar'
     and new.project_type in ('remodelacion', 'anexo', 'demolicion', 'paisajismo', 'paneles_solares') then
    raise exception 'Un solar sin construir solo admite obra nueva o limpieza del solar. La verja perimetral va con los planos aprobados de la obra nueva.'
      using errcode = 'CDE01';
  end if;
  select project_code into v_code
    from public.projects
   where property_id = new.property_id and phase <> 'archivo' and id <> new.id
   order by created_at
   limit 1;
  if v_code is not null then
    raise exception 'La propiedad ya tiene el expediente % abierto. Pida cambios, ampliaciones o permisos desde «Solicitudes» de ese expediente.', v_code
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------- 2. Abrir el proyecto = autorización
-- Profesional activo por su correo: arquitecto o contratista (si tiene los dos roles, arquitecto).
create function internal.professional_by_email(p_email text)
returns table (user_id uuid, membership_role text)
language sql stable security definer set search_path = public
as $$
  select p.id, case when bool_or(ur.role_key = 'arquitecto') then 'arquitecto' else 'contratista' end
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id and ur.is_active and ur.role_key in ('arquitecto', 'contratista')
  where lower(p.email) = lower(trim(p_email)) and p.status = 'active'
  group by p.id
  limit 1
$$;

create or replace function app.create_project(
  p_property_id uuid, p_project_code text, p_title text, p_project_type text, p_architect_email text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_property public.properties;
  v_professional uuid;
  v_role text;
  v_project public.projects;
  v_code text := nullif(trim(p_project_code), '');
  v_owner uuid;
  v_auth uuid;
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
  if not (coalesce(v_property.owner_user_id = v_uid, false) or app.is_admin()) then
    raise exception 'Solo el propietario del activo puede abrir un expediente' using errcode = '42501';
  end if;
  if nullif(trim(p_title), '') is null then
    raise exception 'El título del expediente es obligatorio' using errcode = 'CDE01';
  end if;

  -- [0085] El profesional puede ser el arquitecto o el contratista.
  select user_id, membership_role into v_professional, v_role from internal.professional_by_email(p_architect_email);
  if v_professional is null then
    raise exception 'El correo indicado no es de un arquitecto o contratista activo de Costasur' using errcode = 'CDE01';
  end if;

  if v_code is null then
    v_code := format('%s-%s-%s', v_property.property_code, to_char(now(), 'YYYY'),
                     lpad(nextval('internal.project_code_seq')::text, 4, '0'));
  end if;

  insert into public.projects (property_id, project_code, title, project_type, created_by)
  values (p_property_id, v_code, trim(p_title), p_project_type, v_uid)
  returning * into v_project;

  v_owner := coalesce(v_property.owner_user_id, v_uid);
  insert into public.project_members (project_id, user_id, membership_role, status, invited_by, approved_by)
  values (v_project.id, v_owner, 'propietario', 'active', v_uid, v_uid);
  insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
  values (v_project.id, v_professional, v_role, 'pending', v_uid);

  perform internal.record_event(v_project.id, 'project_created', null, v_project.phase, 'project', v_project.id,
    null, jsonb_build_object('property_id', p_property_id, 'architect_id', v_professional,
                             'professional_role', v_role), true);

  -- La autorización nace con el expediente (el propietario lo abrió en el CDE): queda pendiente
  -- solo de que el profesional acepte el encargo.
  insert into public.project_authorizations
    (project_id, evidence_type, professional_id, scope, submitter_ids, status, created_by)
  values (v_project.id, 'cde', v_professional, 'todo', array[v_professional], 'pendiente', v_uid)
  returning id into v_auth;
  perform internal.record_event(v_project.id, 'authorization_generated', null, 'pendiente', 'project', v_project.id,
    'Autorización del propietario generada en el CDE al abrir el proyecto.',
    jsonb_build_object('authorization_id', v_auth, 'professional_id', v_professional), true);
  insert into public.notifications (user_id, project_id, notification_type, title, body)
  values (v_professional, v_project.id, 'authorization', 'Nuevo encargo',
          format('El propietario de %s le autorizó como %s en %s. Acepte el encargo en la ficha del expediente.',
                 v_property.name, v_role, v_project.project_code));
  return v_project;
end;
$$;

-- El encargo pendiente de la persona en sesión (si lo hay).
create function internal.pending_assignment(p_project_id uuid)
returns public.project_authorizations
language sql stable security definer set search_path = public, app
as $$
  select a.* from public.project_authorizations a
  join public.project_members pm on pm.project_id = a.project_id and pm.user_id = a.professional_id
   and pm.membership_role in ('arquitecto', 'contratista') and pm.status = 'pending'
  where a.project_id = p_project_id and a.evidence_type = 'cde' and a.status = 'pendiente'
    and a.professional_id = app.current_user_id()
  order by a.created_at desc
  limit 1
$$;

-- Acceso a la carta y al estado: participantes del expediente o el profesional con el encargo.
create function internal.can_see_assignment(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = public, app, internal
as $$
  select app.can_access_project(p_project_id) or (internal.pending_assignment(p_project_id)).id is not null
$$;

-- Estado del encargo para la ficha (el propietario espera; el profesional acepta o rechaza).
create function app.assignment_status(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_auth public.project_authorizations;
begin
  if not internal.can_see_assignment(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_auth from public.project_authorizations
   where project_id = p_project_id and evidence_type = 'cde'
   order by created_at desc limit 1;
  return jsonb_build_object(
    'has_letter', v_auth.id is not null and v_auth.status in ('pendiente', 'vigente'),
    'status', v_auth.status,
    'professional_name', (select display_name from public.profiles where id = v_auth.professional_id),
    'professional_role', (select pm.membership_role from public.project_members pm
                           where pm.project_id = p_project_id and pm.user_id = v_auth.professional_id
                             and pm.membership_role in ('arquitecto', 'contratista') limit 1),
    'created_at', v_auth.created_at,
    'confirmed_at', v_auth.confirmed_at,
    'pending_for_me', (internal.pending_assignment(p_project_id)).id is not null
  );
end;
$$;

-- Datos de la carta de autorización generada en el CDE (PDF en la API).
create function app.authorization_letter(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_auth public.project_authorizations;
  v_owner uuid;
begin
  if not internal.can_see_assignment(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_auth from public.project_authorizations
   where project_id = p_project_id and evidence_type = 'cde' and status in ('pendiente', 'vigente')
   order by created_at desc limit 1;
  if v_auth.id is null then
    raise exception 'Este expediente no tiene una autorización generada en el CDE' using errcode = 'CDE04';
  end if;
  select pm.user_id into v_owner from public.project_members pm
   where pm.project_id = p_project_id and pm.membership_role = 'propietario' and pm.status = 'active' limit 1;
  return (
    select jsonb_build_object(
      'project_code', pr.project_code,
      'project_title', pr.title,
      'project_type', pr.project_type,
      'property_code', p.property_code,
      'property_name', p.name,
      'sector', p.sector,
      -- Administración General no ve datos personales del propietario (ADR 0012).
      'owner_name', case when app.hides_owner_data(v_owner) then null
                         else (select display_name from public.profiles where id = v_owner) end,
      'professional_name', pf.display_name,
      'professional_email', pf.email,
      'professional_role', (select pm.membership_role from public.project_members pm
                             where pm.project_id = pr.id and pm.user_id = v_auth.professional_id
                               and pm.membership_role in ('arquitecto', 'contratista') limit 1),
      'professional_license', v_auth.professional_license,
      'scope', v_auth.scope,
      'authorized_on', v_auth.authorized_on,
      'created_at', v_auth.created_at,
      'status', v_auth.status,
      'confirmed_at', v_auth.confirmed_at)
    from public.projects pr
    join public.properties p on p.id = pr.property_id
    join public.profiles pf on pf.id = v_auth.professional_id
    where pr.id = p_project_id
  );
end;
$$;

-- ------------------------------------------------------- 3. Apertura pedida por el profesional
-- La solicitud de apertura (antes solo del contratista) también la hace el arquitecto. La
-- revisión de Legal y Control de Obras confirma la propiedad y el titular; después, la carta
-- firmada que sube el profesional la valida Arquitectura (R2.1).
create or replace function app.create_contractor_project_request(
  p_property_reference text, p_project_title text, p_project_type text, p_owner_name text,
  p_owner_email text, p_architect_email text, p_company_name text, p_company_phone text,
  p_work_items text, p_estimated_duration text)
returns public.contractor_project_requests
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_uid uuid := app.current_user_id();
  v_request public.contractor_project_requests;
  v_architect_email text := nullif(lower(trim(p_architect_email)), '');
  v_build text;
begin
  if v_uid is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  if not (app.has_role('contratista') or app.has_role('arquitecto')) then
    raise exception 'Solo un arquitecto o un contratista activo puede pedir la apertura de un proyecto' using errcode = '42501';
  end if;
  if p_project_type is null or p_project_type not in (
       'obra_nueva', 'remodelacion', 'anexo', 'demolicion', 'mantenimiento', 'paisajismo',
       'paneles_solares') then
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
  -- [0085] Un solar sin construir solo admite obra nueva o limpieza.
  select build_status into v_build from public.properties
   where lower(property_code) = lower(trim(p_property_reference));
  if v_build = 'solar' and p_project_type not in ('obra_nueva', 'mantenimiento') then
    raise exception 'Un solar sin construir solo admite obra nueva o limpieza del solar' using errcode = 'CDE01';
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

-- Al aprobarla, quien la pidió entra con su rol (arquitecto o contratista).
CREATE OR REPLACE FUNCTION app.review_contractor_project_request(p_request_id uuid, p_department text, p_decision text, p_note text)
 RETURNS contractor_project_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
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
    -- Designado, no autorizado: lo activa la carta firmada que valida Arquitectura (R2.1) o el
    -- propietario. [0085] Quien la pidió entra con su rol: arquitecto o contratista.
    insert into public.project_members (project_id, user_id, membership_role, status, invited_by)
    values (v_project.id, v_request.requested_by,
            case when exists (select 1 from public.user_roles ur where ur.user_id = v_request.requested_by
                                and ur.is_active and ur.role_key = 'contratista') then 'contratista'
                 else 'arquitecto' end,
            'pending', v_request.requested_by);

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
      'Expediente abierto desde una solicitud de apertura validada por Legal y Control de Obras.',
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
$function$;

-- ------------------------------------------------------- Encargos pendientes del profesional
-- Con el encargo pendiente el profesional aún no es miembro activo: ve sus encargos y la carta,
-- y puede aceptarlos o rechazarlos, pero no el resto del expediente.
create function app.my_pending_assignments()
returns jsonb
language sql stable security definer set search_path = public, app, internal
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'project_id', pr.id, 'project_code', pr.project_code, 'project_title', pr.title,
           'project_type', pr.project_type, 'property_code', p.property_code, 'property_name', p.name,
           'role', pm.membership_role, 'created_at', a.created_at)
           order by a.created_at desc), '[]'::jsonb)
  from public.project_authorizations a
  join public.projects pr on pr.id = a.project_id and pr.phase <> 'archivo'
  join public.properties p on p.id = pr.property_id
  join public.project_members pm on pm.project_id = a.project_id and pm.user_id = a.professional_id
   and pm.membership_role in ('arquitecto', 'contratista') and pm.status = 'pending'
  where a.evidence_type = 'cde' and a.status = 'pendiente' and a.professional_id = app.current_user_id()
$$;

-- El profesional acepta el encargo: la autorización queda vigente y el expediente avanza.
create function app.accept_assignment(p_project_id uuid, p_license text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_auth public.project_authorizations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  v_auth := internal.pending_assignment(p_project_id);
  if v_project.id is null or v_auth.id is null then
    raise exception 'No tiene un encargo pendiente en este expediente' using errcode = 'CDE04';
  end if;
  if nullif(trim(p_license), '') is not null then
    update public.project_authorizations set professional_license = trim(p_license) where id = v_auth.id;
  end if;
  perform internal.record_event(p_project_id, 'assignment_accepted', 'pendiente', 'vigente', 'project', p_project_id,
    null, jsonb_build_object('professional_id', v_auth.professional_id), true);
  perform internal.notify_project(p_project_id, array['propietario'], 'authorization', 'Encargo aceptado',
    format('%s: su profesional aceptó el encargo.', v_project.project_code));
  return internal.apply_authorization(v_auth.id, v_project.phase = 'autorizacion_inicial');
end;
$$;

-- El profesional rechaza el encargo: deja de estar en el expediente; el propietario nombra a otro.
create function app.decline_assignment(p_project_id uuid, p_note text)
returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_auth public.project_authorizations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  v_auth := internal.pending_assignment(p_project_id);
  if v_project.id is null or v_auth.id is null then
    raise exception 'No tiene un encargo pendiente en este expediente' using errcode = 'CDE04';
  end if;
  update public.project_authorizations set status = 'rechazada' where id = v_auth.id;
  update public.project_members set status = 'revoked'
   where project_id = p_project_id and user_id = v_auth.professional_id
     and membership_role in ('arquitecto', 'contratista') and status = 'pending';
  perform internal.record_event(p_project_id, 'assignment_declined', 'pendiente', 'rechazada', 'project', p_project_id,
    nullif(btrim(p_note), ''), jsonb_build_object('professional_id', v_auth.professional_id), true);
  perform internal.notify_project(p_project_id, array['propietario'], 'authorization', 'Encargo rechazado',
    format('%s: el profesional no aceptó el encargo%s. Puede desistir del trámite y abrirlo con otro profesional.',
           v_project.project_code, coalesce(': ' || nullif(btrim(p_note), ''), '')));
  return v_project;
end;
$$;

revoke all on function app.accept_assignment(uuid, text) from public;
revoke all on function app.decline_assignment(uuid, text) from public;
revoke all on function app.assignment_status(uuid) from public;
revoke all on function app.authorization_letter(uuid) from public;
revoke all on function app.my_pending_assignments() from public;
grant execute on function app.accept_assignment(uuid, text) to cde_app;
grant execute on function app.decline_assignment(uuid, text) to cde_app;
grant execute on function app.assignment_status(uuid) to cde_app;
grant execute on function app.authorization_letter(uuid) to cde_app;
grant execute on function app.my_pending_assignments() to cde_app;
