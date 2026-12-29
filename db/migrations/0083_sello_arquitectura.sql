-- ==================================================================================
-- 0083 - Solo Arquitectura y Diseño sella los planos (decisión del autor, 25/11/2026)
--
-- Antes, Electricidad, Hidrosanitaria y Paisajismo aprobaban su plano y con eso quedaba
-- «Aprobado» (publicado), sin pasar por Arquitectura. Ahora:
--   1. El departamento de la disciplina da su DICTAMEN: favorable (aprobado), con comentarios,
--      devuelto o rechazado. El favorable queda registrado, pero el plano sigue en revisión.
--   2. Arquitectura y Diseño (Revisión Técnica) es la única que lo SELLA (publica), y solo con
--      el dictamen favorable vigente de la disciplina sobre esa misma versión.
--   3. El administrador, sobre un plano de disciplina, actúa por el departamento que falta:
--      sin dictamen favorable, dictamina por la disciplina; con él, sella por Arquitectura.
--   4. «Cierre de etapa» dice en qué punto está cada plano de disciplina: pendiente de revisión
--      de su departamento, o con dictamen favorable y pendiente del sello de Arquitectura.
-- Legal sigue aprobando sus documentos legales (no son planos).
-- ==================================================================================

-- Departamento que dictamina cada plano de disciplina (null para el resto).
create function internal.discipline_department(p_category text) returns text
language sql immutable parallel safe
as $$
  select case p_category
    when 'electrico' then 'electrica'
    when 'hidrosanitario' then 'hidrosanitaria'
    when 'paisajismo' then 'paisajismo'
  end
$$;

-- ¿El último dictamen del departamento sobre esta versión es favorable?
create function internal.discipline_favorable(p_version_id uuid, p_department_slug text)
returns boolean
language sql stable security definer set search_path = public, internal
as $$
  select coalesce((
    select r.decision = 'aprobado'
    from public.reviews r
    join public.departments dep on dep.id = r.department_id
    where r.document_version_id = p_version_id
      and dep.slug = p_department_slug
      and r.workflow_stage in ('planos_tecnicos', 'modificacion')
    order by r.created_at desc, r.id desc
    limit 1
  ), false)
$$;

-- Revisión de un documento del expediente (copia de 0067 con el sello único de Arquitectura).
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
  if p_workflow_stage not in ('autorizacion', 'anteproyecto', 'planos_tecnicos', 'legal', 'inicio_obra', 'modificacion') then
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
  -- Un plano de disciplina ya sellado todavía se puede comentar o devolver (F4).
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
     or (p_workflow_stage = 'planos_tecnicos' and v_project.phase <> 'planos_tecnicos')
     or (p_workflow_stage = 'modificacion' and not internal.modifying(p_project_id)) then
    raise exception 'El expediente no está en la fase correspondiente a esta revisión' using errcode = 'CDE01';
  end if;

  if p_workflow_stage = 'autorizacion' and v_document.category <> 'autorizacion' then
    raise exception 'La revisión de autorización requiere una carta de autorización' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'anteproyecto'
     and not (v_document.category = any (internal.stage_package('anteproyecto'))) then
    raise exception 'La revisión de anteproyecto requiere un documento del paquete de anteproyecto' using errcode = 'CDE01';
  end if;
  if p_workflow_stage in ('planos_tecnicos', 'modificacion')
     and not (v_document.category = any (internal.stage_package('planos_tecnicos'))) then
    raise exception 'La revisión técnica requiere un plano técnico' using errcode = 'CDE01';
  end if;
  if p_workflow_stage = 'legal' and v_document.category not in ('legal', 'autorizacion') then
    raise exception 'La revisión legal solo aplica a documentos legales o cartas de autorización'
      using errcode = 'CDE01';
  end if;

  v_discipline_dept := case when p_workflow_stage in ('planos_tecnicos', 'modificacion')
    then internal.discipline_department(v_document.category) end;

  if app.is_admin() then
    -- [0083] Sobre un plano de disciplina, el administrador actúa por quien falta: sin dictamen
    -- favorable, por el departamento; con él, por Arquitectura (sella).
    if v_discipline_dept is not null
       and not (p_decision = 'aprobado'
                and internal.discipline_favorable(p_document_version_id, v_discipline_dept)) then
      v_discipline_ok := true;
    else
      v_decider := true;
    end if;
    select id into v_department from public.departments
    where slug = case when v_discipline_ok then v_discipline_dept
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
        if p_workflow_stage in ('autorizacion', 'anteproyecto', 'planos_tecnicos', 'modificacion')
           and v_role = 'revision_tecnica' then
          v_decider := true; v_department := v_member.department_id;
        elsif p_workflow_stage in ('planos_tecnicos', 'modificacion') and (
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
  -- [0083] Arquitectura sella un plano de disciplina solo con el dictamen favorable vigente de
  -- su departamento sobre esta versión.
  if v_decider and v_discipline_dept is not null and p_decision = 'aprobado'
     and not internal.discipline_favorable(p_document_version_id, v_discipline_dept) then
    raise exception 'Falta el dictamen favorable de %; Arquitectura sella el plano después',
      (select name from public.departments where slug = v_discipline_dept) using errcode = 'CDE01';
  end if;

  -- [0083] Solo publica (sella) Arquitectura; Legal publica sus documentos legales. El dictamen
  -- de una disciplina queda registrado y el plano sigue en revisión.
  v_publishes := v_decider
    or (v_discipline_ok and v_discipline_dept is null and v_document.category <> 'autorizacion');

  insert into public.reviews (project_id, document_version_id, department_id, reviewer_id, workflow_stage, decision, comment)
  values (p_project_id, p_document_version_id, v_department, v_uid, p_workflow_stage, p_decision, nullif(trim(p_comment), ''));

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

  if p_decision = 'aprobado' and p_workflow_stage in ('anteproyecto', 'planos_tecnicos') then
    v_project := internal.try_advance_stage(p_project_id, p_workflow_stage);
  end if;
  if p_decision = 'aprobado' and p_workflow_stage = 'modificacion' then
    perform internal.try_close_modification(p_project_id);
  end if;

  perform internal.record_event(p_project_id, 'review_submitted', null, p_decision, 'document', v_document.id,
    nullif(trim(p_comment), ''),
    jsonb_build_object('stage', p_workflow_stage, 'version', v_version.version_number, 'document_title', v_document.title),
    false);
  return v_project;
end;
$$;

-- «Cierre de etapa» (copia de 0077): cada plano sale una vez con lo que le falta.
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
