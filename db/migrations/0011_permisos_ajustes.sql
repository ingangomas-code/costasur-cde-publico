-- =============================================================================
-- Costasur CDE - ajustes de permisos aprobados por el autor (0011)   *** SENSIBLE ***
--
-- Siete ajustes que el informe de la Ola 1 dejó como decisiones abiertas. Mismas
-- firmas app.*; cambian cuerpos, políticas y un trigger.
--
--   1. Propietario: de los documentos visibles solo ve la versión VIGENTE y PUBLICADA.
--      Ya no ve versiones devueltas ni su motivo (rejection_reason).
--   2. Legal solo revisa documentos 'legal' y 'autorizacion'. Su visto bueno a una
--      carta queda registrado, pero la carta la publica Revisión Técnica (si Legal la
--      publicara, Revisión Técnica ya no podría aprobarla y el expediente se atascaría).
--   3. Planos técnicos → inicio de obra: la aprobación final exige que cada plano de
--      disciplina presente (eléctrico, hidrosanitario, paisajismo) tenga su versión
--      vigente aprobada por su departamento. Si falta alguno: CDE01 y la fase no cambia.
--   4. Contratista: solo ve documentos publicados y los que él sube; nunca informes de
--      inspección ajenos. De los ajenos, solo la versión vigente publicada.
--   5. resolve_contractor_request valida transiciones: rechazada, completada o
--      cancelada es definitiva; no se repite el mismo estado.
--   6. app.project_phase y app.project_of_version devuelven null a quien no tiene
--      acceso al expediente / al documento.
--   7. properties.property_code es inmutable (trigger, CDE01 con mensaje claro).
-- =============================================================================

-- --- 1 y 4. Visibilidad documental ----------------------------------------------

-- Acceso documental completo: administrador o miembro activo que no sea propietario ni
-- contratista (arquitecto, revisores de departamento, Control de Obras).
create or replace function app.sees_all_documents(p_project_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select app.is_admin() or exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = app.current_user_id()
      and pm.status = 'active'
      and pm.membership_role not in ('propietario', 'contratista')
  )
$$;

create or replace function app.can_read_document(p_document_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1 from public.documents d
    where d.id = p_document_id
      and app.can_access_project(d.project_id)
      and (
        app.sees_all_documents(d.project_id)
        -- Propietario: lo marcado como visible para él.
        or (d.visible_to_owner and app.has_project_role(d.project_id, 'propietario'))
        -- Contratista: lo que él sube y lo publicado, salvo informes de inspección.
        or (
          app.has_project_role(d.project_id, 'contratista')
          and (
            d.created_by = app.current_user_id()
            or (d.cde_state = 'published' and d.category <> 'inspeccion')
          )
        )
      )
  )
$$;

-- Versión concreta: el acceso completo ve todo el historial; el propietario y el
-- contratista solo la versión vigente publicada (el contratista, todas las de sus documentos).
create or replace function app.can_read_version(p_version_id uuid) returns boolean
language sql stable security definer set search_path = public, app
as $$
  select exists (
    select 1
    from public.document_versions v
    join public.documents d on d.id = v.document_id
    where v.id = p_version_id
      and app.can_read_document(d.id)
      and (
        app.sees_all_documents(d.project_id)
        or (v.id = d.current_version_id and v.cde_state = 'published')
        or (d.created_by = app.current_user_id() and app.has_project_role(d.project_id, 'contratista'))
      )
  )
$$;

drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to cde_app
  using (app.can_read_document(id));

drop policy if exists document_versions_read on public.document_versions;
create policy document_versions_read on public.document_versions for select to cde_app
  using (app.can_read_version(id));

-- Anotaciones: sobre versiones legibles; las internas solo para el acceso completo y su
-- autor; las de "miembros del proyecto" también para el contratista.
drop policy if exists document_annotations_read on public.document_annotations;
create policy document_annotations_read on public.document_annotations for select to cde_app
  using (
    app.can_read_version(document_version_id)
    and (
      visibility = 'published'
      or author_id = (select app.current_user_id())
      or app.sees_all_documents(app.project_of_version(document_version_id))
      or (
        visibility = 'project_members'
        and app.has_project_role(app.project_of_version(document_version_id), 'contratista')
      )
    )
  );

-- --- 6. Helpers que ya no revelan datos de expedientes ajenos ---------------------

-- La fase la conoce quien ve el expediente (también Gobernanza) y quien tiene una
-- membresía pendiente (el arquitecto designado sube la carta antes de ser activado).
create or replace function app.project_phase(p_project_id uuid) returns text
language sql stable security definer set search_path = public, app
as $$
  select pr.phase
  from public.projects pr
  where pr.id = p_project_id
    and (
      app.can_access_project(pr.id)
      or app.is_governance()
      or exists (
        select 1 from public.project_members pm
        where pm.project_id = pr.id
          and pm.user_id = app.current_user_id()
          and pm.status = 'pending'
      )
    )
$$;

create or replace function app.project_of_version(p_version_id uuid) returns uuid
language sql stable security definer set search_path = public, app
as $$
  select d.project_id
  from public.document_versions dv
  join public.documents d on d.id = dv.document_id
  where dv.id = p_version_id
    and app.can_read_version(dv.id)
$$;

-- --- 7. El código del activo es permanente ----------------------------------------

create function internal.properties_code_immutable() returns trigger
language plpgsql
as $$
begin
  if new.property_code is distinct from old.property_code then
    raise exception 'El código del activo % es permanente y no puede cambiarse (se pidió %)',
      old.property_code, new.property_code
      using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger properties_code_immutable before update of property_code on public.properties
  for each row execute function internal.properties_code_immutable();

-- --- 2 y 3. Revisión documental ---------------------------------------------------

create or replace function app.submit_workflow_review(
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
  v_discipline_dept text;
  v_publishes boolean;
  v_missing text;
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
  -- [0011] Legal solo revisa documentos legales y cartas de autorización.
  if p_workflow_stage = 'legal' and v_document.category not in ('legal', 'autorizacion') then
    raise exception 'La revisión legal solo aplica a documentos legales o cartas de autorización'
      using errcode = 'CDE01';
  end if;

  -- Departamento de la disciplina cuando el documento es un plano de disciplina.
  v_discipline_dept := case when p_workflow_stage = 'planos_tecnicos' then
    case v_document.category
      when 'electrico' then 'electrica'
      when 'hidrosanitario' then 'hidrosanitaria'
      when 'paisajismo' then 'paisajismo'
    end
  end;

  -- Quien revisa: administrador, o miembro "revisor" cuyo rol y departamento correspondan a la etapa.
  if app.is_admin() then
    -- [0011] El administrador revisa un plano de disciplina en nombre de su departamento
    -- (cuenta como la aprobación de esa disciplina y no avanza la fase).
    v_decider := v_discipline_dept is null;
    v_discipline_ok := v_discipline_dept is not null;
    select id into v_department from public.departments
    where slug = case when v_discipline_dept is not null then v_discipline_dept
                      when p_workflow_stage = 'legal' then 'legal'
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

  -- [0011] Planos técnicos → inicio de obra: cada plano de disciplina presente debe tener
  -- su versión vigente aprobada por su departamento antes de la aprobación final.
  if v_decider and p_decision = 'aprobado' and p_workflow_stage = 'planos_tecnicos' then
    select string_agg(format('%s (%s)', d.title, dep.name), '; ' order by d.title)
    into v_missing
    from public.documents d
    join public.departments dep on dep.slug = case d.category
      when 'electrico' then 'electrica'
      when 'hidrosanitario' then 'hidrosanitaria'
      when 'paisajismo' then 'paisajismo'
    end
    where d.project_id = p_project_id
      and d.cde_state <> 'archive'
      and not exists (
        select 1 from public.reviews r
        where r.document_version_id = d.current_version_id
          and r.workflow_stage = 'planos_tecnicos'
          and r.decision = 'aprobado'
          and r.department_id = dep.id
      );
    if v_missing is not null then
      raise exception 'Faltan aprobaciones de disciplina antes de aprobar los planos técnicos: %', v_missing
        using errcode = 'CDE01';
    end if;
  end if;

  -- [0011] Publica quien tiene la última palabra sobre el documento. El visto bueno de Legal
  -- a una carta de autorización queda registrado, pero la carta la publica Revisión Técnica.
  v_publishes := v_decider or (v_discipline_ok and v_document.category <> 'autorizacion');

  insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment)
  values (p_project_id, p_document_version_id, v_department, v_uid, p_workflow_stage, p_decision, nullif(trim(p_comment), ''));

  -- Estado de la version y del documento.
  if p_decision = 'aprobado' and v_publishes then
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

-- --- 5. Transiciones de las solicitudes del contratista ---------------------------

create or replace function app.resolve_contractor_request(p_request_id uuid, p_status text, p_comment text)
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

  -- [0011] Transiciones válidas. Rechazada, completada o cancelada es definitiva.
  if not (
    (v_request.status = 'submitted' and p_status in ('in_review', 'scheduled', 'approved', 'rejected', 'cancelled'))
    or (v_request.status = 'in_review' and p_status in ('scheduled', 'approved', 'rejected', 'cancelled'))
    or (v_request.status = 'scheduled' and p_status in ('in_review', 'approved', 'rejected', 'completed', 'cancelled'))
    or (v_request.status = 'approved' and p_status in ('scheduled', 'completed'))
  ) then
    raise exception 'La solicitud está %: no puede pasar a %', v_request.status, p_status
      using errcode = 'CDE01';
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
