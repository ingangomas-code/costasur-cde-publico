-- =============================================================================
-- Costasur CDE - gates de etapa completos (0012)   *** SENSIBLE (aprobado por el autor) ***
--
-- Corrige los hallazgos de la revisión de robustez:
--   F1/F6  Una etapa (anteproyecto, planos técnicos) solo se cierra cuando su paquete
--          está completo: requisitos mínimos por etapa y tipo de obra (tabla
--          stage_requirements, editable por Gobernanza) o, en anteproyecto, un
--          «anteproyecto completo» publicado.
--   F2     No se cierra la etapa con documentos del paquete devueltos o pendientes.
--   F3     Devolver o rechazar exige motivo.
--   F4     Revisión Técnica puede comentar o devolver un plano de disciplina ya aprobado
--          por su departamento (antes se bloqueaba el expediente).
-- Aprobar un documento y cerrar una etapa pasan a ser cosas distintas: cada aprobación
-- publica su documento y la etapa avanza sola cuando está completa (evento visible).
-- =============================================================================

create table public.stage_requirements (
  id uuid primary key default gen_random_uuid(),
  workflow_stage text not null check (workflow_stage in ('anteproyecto', 'planos_tecnicos')),
  -- null = aplica a todos los tipos de obra
  project_type text check (project_type in (
    'obra_nueva', 'remodelacion', 'ampliacion', 'renovacion', 'area_anexa', 'otro'
  )),
  category text not null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (workflow_stage, project_type, category)
);

-- Mínimo provisional, a validar con Costasur (Gobernanza puede ampliarlo).
insert into public.stage_requirements (workflow_stage, project_type, category) values
  ('anteproyecto', null, 'planta_nivel'),
  ('anteproyecto', 'obra_nueva', 'planta_conjunto'),
  ('anteproyecto', 'obra_nueva', 'elevaciones'),
  ('anteproyecto', 'obra_nueva', 'secciones'),
  ('anteproyecto', 'ampliacion', 'planta_conjunto'),
  ('anteproyecto', 'ampliacion', 'elevaciones'),
  ('anteproyecto', 'ampliacion', 'secciones'),
  ('planos_tecnicos', null, 'arquitectonico');

alter table public.stage_requirements enable row level security;
create policy stage_requirements_read on public.stage_requirements for select to cde_app
  using (true);
create policy stage_requirements_insert on public.stage_requirements for insert to cde_app
  with check (app.can_govern());
create policy stage_requirements_update on public.stage_requirements for update to cde_app
  using (app.can_govern()) with check (app.can_govern());
grant select, insert, update on public.stage_requirements to cde_app;
create trigger audit_stage_requirements after insert or update on public.stage_requirements
  for each row execute function internal.audit_governance();

-- Qué impide cerrar una etapa (vacío = completa). Textos legibles para la interfaz.
create function internal.stage_missing(p_project_id uuid, p_stage text) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
  v_full_package boolean := false;
begin
  select project_type into v_type from public.projects where id = p_project_id;
  v_package := case p_stage
    when 'anteproyecto' then array['anteproyecto', 'planta_conjunto', 'planta_nivel', 'elevaciones',
                                   'secciones', 'curvas_nivel', 'memoria_descriptiva', 'anexos']
    else array['arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion',
               'paisajismo', 'memoria_descriptiva']
  end;

  -- F2: ningún documento del paquete devuelto o pendiente de revisión.
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case d.cde_state when 'wip' then 'devuelto o en borrador' else 'pendiente de revisión' end)
           order by d.title)
    from public.documents d
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
  ), '{}');

  -- F1/F6: requisitos mínimos. En anteproyecto, un «anteproyecto completo» publicado los cubre.
  if p_stage = 'anteproyecto' then
    v_full_package := exists (
      select 1 from public.documents d
      where d.project_id = p_project_id and d.category = 'anteproyecto' and d.cde_state = 'published'
    );
  end if;
  if not v_full_package then
    v_missing := v_missing || coalesce((
      select array_agg(format('Falta documento publicado de la categoría %s', sr.category) order by sr.category)
      from public.stage_requirements sr
      where sr.workflow_stage = p_stage
        and (sr.project_type is null or sr.project_type = v_type)
        and not exists (
          select 1 from public.documents d
          where d.project_id = p_project_id and d.category = sr.category and d.cde_state = 'published'
        )
    ), '{}');
  end if;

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

-- Consulta para la interfaz: qué falta para cerrar la etapa actual (solo equipo interno).
create function app.stage_missing(p_project_id uuid) returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_phase text;
begin
  if not app.can_see_internal(p_project_id) then
    return null;
  end if;
  select phase into v_phase from public.projects where id = p_project_id;
  if v_phase not in ('anteproyecto', 'planos_tecnicos') then
    return '{}';
  end if;
  return internal.stage_missing(p_project_id, v_phase);
end;
$$;

-- Cierra la etapa si está completa: anteproyecto -> planos técnicos -> inicio de obra.
create function internal.try_advance_stage(p_project_id uuid, p_stage text) returns public.projects
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
begin
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.phase <> p_stage then
    return v_project;
  end if;
  if coalesce(array_length(internal.stage_missing(p_project_id, p_stage), 1), 0) > 0 then
    return v_project;
  end if;
  update public.projects
  set phase = case p_stage when 'anteproyecto' then 'planos_tecnicos' else 'inicio_obra' end,
      operational_status = case p_stage when 'anteproyecto' then 'en_revision' else 'aprobado' end
  where id = p_project_id
  returning * into v_project;
  perform internal.record_event(p_project_id, 'stage_completed', p_stage, v_project.phase, 'project',
    p_project_id, null, jsonb_build_object('stage', p_stage), true);
  return v_project;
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
      v_phase := 'anteproyecto'; v_status := 'en_revision';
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
