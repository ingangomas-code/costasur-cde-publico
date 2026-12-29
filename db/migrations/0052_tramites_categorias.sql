-- =============================================================================
-- 0052 · Tipos de trámite, vía de trámite y categorías documentales (R1.3, R1.6)
--
-- * project_type (Registro de Obra 01.05): obra_nueva · remodelacion · anexo ·
--   demolicion · mantenimiento · paisajismo · paneles_solares. Ya no existe
--   «obra menor» (decisión del autor y de Costasur).
--   ampliacion / renovacion → remodelacion; area_anexa → anexo; otro → mantenimiento.
-- * procedure_track (derivada): mayor (3 fases) · paneles · registro. Una sola vía de
--   entrada; el tipo decide qué fases recorre tras la autorización del propietario:
--     mayor    → anteproyecto → planos técnicos → inicio de obra
--     paneles  → planos técnicos (Eléctrica) → inicio de obra
--     registro → inicio de obra (registro directo con Control de Obras)
-- * Categorías nuevas del Formulario 01.01 §5, del Registro 01.05 y del cierre.
--   Paisajismo y «otro» se pueden subir en anteproyecto sin frenar la etapa (R2.6).
-- * internal.stage_missing y app.submit_workflow_review se copian de 0012 (generador: los
--   paquetes salen de internal.stage_package). Único cambio de lógica: el Formulario de
--   Entrega es siempre obligatorio; un «anteproyecto completo» publicado cubre los demás
--   requisitos del anteproyecto, nunca el formulario (decisión del autor, 21/11/2026).
-- =============================================================================

-- Tipos de trámite ------------------------------------------------------------
alter table public.projects drop constraint projects_project_type_check;
alter table public.stage_requirements drop constraint stage_requirements_project_type_check;
alter table public.contractor_project_requests drop constraint contractor_project_requests_project_type_check;

update public.projects set project_type = case project_type
  when 'ampliacion' then 'remodelacion'
  when 'renovacion' then 'remodelacion'
  when 'area_anexa' then 'anexo'
  when 'otro' then 'mantenimiento'
  else project_type end;
update public.contractor_project_requests set project_type = case project_type
  when 'ampliacion' then 'remodelacion'
  when 'renovacion' then 'remodelacion'
  when 'area_anexa' then 'anexo'
  when 'otro' then 'mantenimiento'
  else project_type end;
delete from public.stage_requirements
 where project_type in ('ampliacion', 'renovacion', 'area_anexa', 'otro');

alter table public.projects add constraint projects_project_type_check check (project_type in (
  'obra_nueva', 'remodelacion', 'anexo', 'demolicion', 'mantenimiento', 'paisajismo', 'paneles_solares'
));
alter table public.stage_requirements add constraint stage_requirements_project_type_check
  check (project_type in (
    'obra_nueva', 'remodelacion', 'anexo', 'demolicion', 'mantenimiento', 'paisajismo', 'paneles_solares'
  ));
alter table public.contractor_project_requests add constraint contractor_project_requests_project_type_check
  check (project_type in (
    'obra_nueva', 'remodelacion', 'anexo', 'demolicion', 'mantenimiento', 'paisajismo', 'paneles_solares'
  ));

create function internal.procedure_track(p_project_type text) returns text
language sql immutable parallel safe
as $$
  select case
    when p_project_type in ('obra_nueva', 'remodelacion', 'anexo') then 'mayor'
    when p_project_type = 'paneles_solares' then 'paneles'
    else 'registro'
  end
$$;

alter table public.projects add column procedure_track text
  generated always as (internal.procedure_track(project_type)) stored;

-- Fase que sigue a la autorización del propietario según la vía.
create function internal.phase_after_authorization(p_project_type text) returns text
language sql immutable parallel safe
as $$
  select case internal.procedure_track(p_project_type)
    when 'mayor' then 'anteproyecto'
    when 'paneles' then 'planos_tecnicos'
    else 'inicio_obra'
  end
$$;

-- Categorías documentales -------------------------------------------------------
alter table public.documents drop constraint documents_category_check;
alter table public.documents add constraint documents_category_check check (category in (
  'autorizacion', 'legal', 'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
  'secciones', 'curvas_nivel', 'anexos', 'arquitectonico', 'estructural', 'electrico',
  'hidrosanitario', 'climatizacion', 'paisajismo', 'memoria_descriptiva', 'inicio_obra',
  'licencia', 'inspeccion', 'reporte', 'fotografia', 'cad', 'otro',
  -- Formulario de Entrega 01.01 §5
  'formulario_entrega', 'calculo_areas', 'planta_techos', 'materiales_fachada', 'perspectivas',
  'equipos_auxiliares', 'contexto_colindantes',
  -- Directorio, Registro de Obra 01.05, paneles, mensura y cierre
  'carta_directorio', 'registro_obra', 'cronograma', 'contrato_energia', 'levantamiento_limites',
  'acta_terminacion', 'as_built'
));

-- Paquete de cada etapa: lo que se revisa en ella y lo que, pendiente, impide cerrarla.
-- Paisajismo y «otro» no forman parte del paquete de anteproyecto: se suben sin frenar.
create function internal.stage_package(p_stage text) returns text[]
language sql immutable parallel safe
as $$
  select case p_stage
    when 'anteproyecto' then array[
      'anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones', 'secciones', 'curvas_nivel',
      'memoria_descriptiva', 'anexos', 'formulario_entrega', 'calculo_areas', 'planta_techos',
      'materiales_fachada', 'perspectivas', 'equipos_auxiliares', 'contexto_colindantes'
    ]
    when 'planos_tecnicos' then array[
      'arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion', 'paisajismo',
      'memoria_descriptiva', 'contrato_energia'
    ]
    else '{}'::text[]
  end
$$;

-- Requisitos mínimos por tipo (provisionales, a validar con Costasur) -----------
-- Planos técnicos: arquitectónico solo en la vía mayor; paneles exige contrato y eléctrico.
delete from public.stage_requirements
 where workflow_stage = 'planos_tecnicos' and project_type is null and category = 'arquitectonico';
insert into public.stage_requirements (workflow_stage, project_type, category) values
  ('anteproyecto', null, 'formulario_entrega'),
  ('anteproyecto', null, 'calculo_areas'),
  ('anteproyecto', 'remodelacion', 'planta_conjunto'),
  ('anteproyecto', 'remodelacion', 'elevaciones'),
  ('anteproyecto', 'remodelacion', 'secciones'),
  ('anteproyecto', 'anexo', 'planta_conjunto'),
  ('anteproyecto', 'anexo', 'elevaciones'),
  ('planos_tecnicos', 'obra_nueva', 'arquitectonico'),
  ('planos_tecnicos', 'remodelacion', 'arquitectonico'),
  ('planos_tecnicos', 'anexo', 'arquitectonico'),
  ('planos_tecnicos', 'paneles_solares', 'contrato_energia'),
  ('planos_tecnicos', 'paneles_solares', 'electrico')
on conflict do nothing;

create or replace function internal.stage_missing(p_project_id uuid, p_stage text) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
  v_full_package boolean := false;
begin
  select project_type into v_type from public.projects where id = p_project_id;
  v_package := internal.stage_package(p_stage);

  -- F2: ningún documento del paquete devuelto o pendiente de revisión.
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case d.cde_state when 'wip' then 'devuelto o en borrador' else 'pendiente de revisión' end)
           order by d.title)
    from public.documents d
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
  ), '{}');

  -- F1/F6: requisitos mínimos. En anteproyecto, un «anteproyecto completo» publicado cubre los
  -- demás requisitos, pero el Formulario de Entrega se exige siempre.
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
        where d.project_id = p_project_id and d.category = sr.category and d.cde_state = 'published'
      )
  ), '{}');

  -- Disciplinas: cada plano eléctrico, hidrosanitario o de paisajismo aprobado por su departamento.
  if p_stage = 'planos_tecnicos' then
    v_missing := v_missing || coalesce((
      select array_agg(format('%s: falta aprobación de %s', d.title, dep.name) order by d.title)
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
        )
    ), '{}');
  end if;
  return v_missing;
end;
$$;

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
  if p_decision in ('devuelto', 'rechazado') and nullif(trim(p_comment), '') is null then
    raise exception 'Indica el motivo de la devolución o del rechazo' using errcode = 'CDE01';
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
  if v_version.cde_state <> 'shared'
     and not (
       v_version.cde_state = 'published'
       and p_workflow_stage = 'planos_tecnicos'
       and v_document.category in ('electrico', 'hidrosanitario', 'paisajismo')
       and p_decision <> 'aprobado'
     ) then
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
  if p_workflow_stage = 'anteproyecto'
     and not (v_document.category = any (internal.stage_package('anteproyecto'))) then
    raise exception 'La revisión de anteproyecto requiere un documento del paquete de anteproyecto' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'planos_tecnicos'
     and not (v_document.category = any (internal.stage_package('planos_tecnicos'))) then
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
  -- Los planos de disciplina los aprueba su departamento; Revisión Técnica puede comentarlos
  -- o devolverlos (F4), pero no aprobarlos en su lugar.
  if v_decider and v_discipline_dept is not null and p_decision = 'aprobado' then
    raise exception 'El plano % lo aprueba su departamento; Revisión Técnica puede comentarlo o devolverlo',
      v_document.title using errcode = 'CDE01';
  end if;

  -- [0011] Planos técnicos → inicio de obra: cada plano de disciplina presente debe tener
  -- su versión vigente aprobada por su departamento antes de la aprobación final.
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
      v_phase := internal.phase_after_authorization(v_project.project_type);
      v_status := case when v_phase = 'inicio_obra' then 'aprobado' else 'en_revision' end;
      update public.project_members set status = 'active', approved_by = v_uid
      where project_id = p_project_id and membership_role = 'arquitecto' and status = 'pending';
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

  -- La etapa se cierra sola cuando está completa (requisitos, sin pendientes, disciplinas).
  if p_decision = 'aprobado' and p_workflow_stage in ('anteproyecto', 'planos_tecnicos') then
    v_project := internal.try_advance_stage(p_project_id, p_workflow_stage);
  end if;

  perform internal.record_event(p_project_id, 'review_submitted', null, p_decision, 'document', v_document.id,
    nullif(trim(p_comment), ''),
    jsonb_build_object('stage', p_workflow_stage, 'version', v_version.version_number, 'document_title', v_document.title),
    false);
  return v_project;
end;
$$;

-- Solicitud de proyecto del contratista (0020): copia literal con los tipos nuevos.
create or replace function app.create_contractor_project_request(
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

-- Quién sube cada categoría y en qué fase ------------------------------------------
-- Mismo criterio que 0001 para las categorías existentes, con estos cambios:
--   * el paquete de anteproyecto sale de internal.stage_package('anteproyecto');
--   * paisajismo también se puede subir en anteproyecto (opcional, R2.6);
--   * categorías nuevas del Registro de Obra, paneles, mensura y cierre.
create or replace function app.can_upload_category(p_project_id uuid, p_category text) returns boolean
language plpgsql stable security definer set search_path = public, app, internal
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
    when p_category = 'memoria_descriptiva' then
      v_is_architect and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_architect and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      v_is_architect and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      v_is_architect and v_phase = 'planos_tecnicos'
    when p_category = 'contrato_energia' then
      (v_is_architect or v_is_contractor or v_is_owner) and v_phase = 'planos_tecnicos'
    when p_category = 'inicio_obra' then
      v_is_contractor and v_phase = 'inicio_obra'
    when p_category in ('registro_obra', 'cronograma') then
      (v_is_contractor or v_is_owner or v_is_control) and v_phase in ('inicio_obra', 'obra_activa')
    when p_category in ('fotografia', 'reporte', 'inspeccion') then
      (v_is_contractor or v_is_control) and v_phase = 'obra_activa'
    when p_category = 'levantamiento_limites' then
      (v_is_architect or v_is_control or v_is_reviewer) and v_phase <> 'archivo'
    when p_category in ('acta_terminacion', 'as_built') then
      (v_is_contractor or v_is_control) and v_phase in ('obra_activa', 'cierre')
    when p_category = 'licencia' then
      v_is_control
    when p_category = 'legal' then
      v_is_reviewer or v_is_control
    -- La carta del Directorio la emite Administración (D1): solo admin, ya cubierto arriba.
    when p_category = 'carta_directorio' then
      false
    when p_category in ('cad', 'otro') then
      (v_is_architect or v_is_contractor or v_is_control or v_is_reviewer)
      and v_phase <> 'autorizacion_inicial'
    else false
  end;
end;
$$;
