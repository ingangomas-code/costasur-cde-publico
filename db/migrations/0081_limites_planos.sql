-- ==================================================================================
-- 0081 - Validación de límites (pruebas manuales del 22/11/2026, «Para revisar con el autor»)
--
--   1. La tarjeta trae el plano de Mensura y el de quien tramita (para «Ver plano» y para subir
--      una versión nueva del mismo documento en vez de crear otro cada vez).
--   2. La solicitud la retira quien la pidió (o Administración); antes también cualquier revisor
--      de Arquitectura, que veía acciones de quien tramita.
--   3. Con una validación de límites en el expediente, los levantamientos no generan además un
--      «Revisar · Mensura · 10 días» en la cola ni el aviso de documento por revisar: se
--      atienden en la validación (propuesta del autor, pendiente de confirmar con Costasur).
-- ==================================================================================

create or replace function app.boundary_status(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
declare
  v_project public.projects;
  v_villa boolean;
  v_active public.boundary_validations;
  v_applicant boolean;
  v_since timestamptz;
begin
  select * into v_project from public.projects where id = p_project_id;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select pr.property_type = 'punto_de_villa' into v_villa from public.properties pr where pr.id = v_project.property_id;
  v_active := internal.boundary_active(p_project_id);
  v_applicant := internal.is_boundary_applicant(p_project_id);
  v_since := greatest(v_active.limit_confirmed_at, coalesce(v_active.evaluated_at, '-infinity'),
                      coalesce(v_active.annex_decided_at, '-infinity'));
  return jsonb_build_object(
    'villa_point', coalesce(v_villa, false),
    'required', internal.boundary_required(p_project_id),
    'confirmed', exists (select 1 from public.boundary_validations b
                         where b.project_id = p_project_id and b.status = 'confirmada'),
    'has_survey_plan', internal.boundary_plan_since(p_project_id, '-infinity', false),
    -- [0081] Los planos, para verlos desde la tarjeta y subir versiones nuevas (no otro documento).
    'survey_document_id', (
      select d.id from public.documents d
       where d.project_id = p_project_id and d.category = 'levantamiento_limites' and d.cde_state <> 'archive'
         and exists (select 1 from public.user_roles ur where ur.user_id = d.created_by
                      and ur.role_key = 'mensura' and ur.is_active)
       order by d.updated_at desc limit 1),
    'proposal_document_id', (
      select d.id from public.documents d
       where d.project_id = p_project_id and d.category = 'levantamiento_limites' and d.cde_state <> 'archive'
         and not exists (select 1 from public.user_roles ur where ur.user_id = d.created_by
                          and ur.role_key = 'mensura' and ur.is_active)
       order by d.updated_at desc limit 1),
    'proposal_plan_ready', v_active.limit_confirmed_at is not null
                           and internal.boundary_plan_since(p_project_id, v_since, true),
    'can', jsonb_build_object(
      'request', v_active.id is null and v_project.phase not in ('cierre', 'archivo')
                 and (v_applicant or internal.is_design_reviewer(p_project_id) or app.is_control(p_project_id)),
      'confirm_limit', coalesce(v_active.status = 'solicitada', false) and internal.is_survey_team(p_project_id),
      'submit_proposal', coalesce(v_active.status = 'limite_confirmado', false) and v_applicant,
      'evaluate', coalesce(v_active.status = 'propuesta_sometida', false)
                  and internal.is_design_reviewer(p_project_id),
      'decide_annex', coalesce(v_active.status = 'evaluacion_anexa', false) and app.is_admin(),
      -- [0081] La retira quien la pidió (o Administración), no cualquier revisor.
      'withdraw', coalesce(v_active.status in ('solicitada', 'limite_confirmado'), false)
                  and (coalesce(v_active.requested_by = app.current_user_id(), false) or app.is_admin())
    ),
    'active', case when v_active.id is null then null else to_jsonb(v_active) end,
    'history', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id desc)
      from public.boundary_validations b
      where b.project_id = p_project_id and b.status in ('confirmada', 'retirada')), '[]'::jsonb)
  );
end;
$function$;

create or replace function app.withdraw_boundary_validation(p_validation_id uuid, p_note text)
 RETURNS boundary_validations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
declare
  v_row public.boundary_validations;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_row from public.boundary_validations where id = p_validation_id for update;
  if v_row.id is null or not app.can_access_project(v_row.project_id) then
    raise exception 'La validación no existe' using errcode = 'CDE04';
  end if;
  if not (v_row.requested_by = app.current_user_id() or app.is_admin()) then
    raise exception 'La retira quien la pidió' using errcode = '42501';
  end if;
  if v_row.status not in ('solicitada', 'limite_confirmado') then
    raise exception 'Con una propuesta en evaluación no se retira' using errcode = 'CDE01';
  end if;
  update public.boundary_validations
     set status = 'retirada', closed_at = now(), confirmation_note = nullif(btrim(p_note), '')
   where id = v_row.id
  returning * into v_row;
  perform internal.record_event(v_row.project_id, 'boundary_withdrawn', null, 'retirada',
    'boundary_validation', v_row.id, v_row.confirmation_note, '{}'::jsonb, true);
  return v_row;
end;
$function$;

create or replace function internal.department_workload_all()
 RETURNS TABLE(kind text, department_slug text, department_name text, project_id uuid, project_code text, project_phase text, property_code text, sector text, title text, responsible_id uuid, responsible_name text, since timestamp with time zone, business_days integer, limit_days integer, overdue boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
begin
  return query
  with items as (
    -- Documentos sometidos esperando dictamen del departamento.
    select 'revision'::text as kind, internal.review_department(d.category) as dept,
           d.project_id, format('Revisar «%s»', d.title) as title,
           null::uuid as assignee, dv.submitted_at as since, internal.work_limit('revision_documental') as lim,
           internal.business_days(dv.submitted_at) > internal.work_limit('revision_documental') as late
    from public.documents d
    join public.document_versions dv on dv.id = d.current_version_id
    join public.projects pr on pr.id = d.project_id
    where dv.cde_state = 'shared' and pr.phase not in ('archivo', 'cierre')
      and dv.submitted_at is not null
      -- [0081] Con una validación de límites en el expediente, los levantamientos se atienden en
      -- esa validación (Mensura confirma el límite, Arquitectura evalúa): no son dictamen aparte.
      and not (d.category = 'levantamiento_limites'
               and exists (select 1 from public.boundary_validations bv where bv.project_id = d.project_id))
      -- [0079] El cronograma de una prórroga lo decide el Directorio con la prórroga, no Control.
      and not exists (select 1 from public.license_extensions le where le.schedule_document_id = d.id)
    union all
    -- Inspecciones solicitadas o programadas sin completar.
    select 'inspeccion', internal.inspection_department(i.inspection_type), i.project_id,
           format('Inspección %s', replace(i.inspection_type, '_', ' ')),
           i.inspector_id, coalesce(i.scheduled_at, i.created_at), internal.work_limit('inspeccion'),
           -- Programada: atrasada si pasó la fecha sin hacerse. Solicitada: si pasan 10 días
           -- hábiles sin programarla (Manual 2026 §6).
           coalesce(case when i.status = 'requested' or i.scheduled_at is null
                then internal.business_days(i.created_at) > internal.work_limit('inspeccion')
                else i.scheduled_at < now() - interval '1 day' end, false)
    from public.inspections i
    where i.status in ('requested', 'scheduled', 'in_progress')
    union all
    -- Solicitudes del contratista esperando respuesta de Control de Obras.
    select 'solicitud', 'control_obras', cr.project_id,
           format('Responder solicitud de %s', replace(cr.request_type, '_', ' ')),
           null::uuid, cr.created_at, internal.work_limit('solicitud_contratista'),
           internal.business_days(cr.created_at) > internal.work_limit('solicitud_contratista')
    from public.contractor_requests cr
    where cr.status in ('submitted', 'in_review')
  )
  select i.kind, i.dept, dep.name, i.project_id, pr.project_code, pr.phase,
         prop.property_code, prop.sector, i.title,
         coalesce(i.assignee, rv.reviewer_id), p.display_name, i.since,
         internal.business_days(i.since), i.lim, i.late
  from items i
  join public.projects pr on pr.id = i.project_id
  join public.properties prop on prop.id = pr.property_id
  join public.departments dep on dep.slug = i.dept
  left join public.project_reviewers rv
    on rv.project_id = i.project_id and rv.department_id = dep.id and rv.status = 'active'
  left join public.profiles p on p.id = coalesce(i.assignee, rv.reviewer_id)
  -- [0078] Un expediente archivado (también por desistimiento) no deja trabajo pendiente.
  where pr.phase <> 'archivo'
  order by i.late desc, internal.business_days(i.since) - i.lim desc, i.since;
end;
$function$;

create or replace function internal.document_submitted_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'internal'
AS $function$
declare
  v_doc public.documents;
  v_slug text;
  v_dept text;
  v_code text;
begin
  if new.submitted_at is null or (tg_op = 'UPDATE' and old.submitted_at is not null) then
    return new;
  end if;
  select * into v_doc from public.documents where id = new.document_id;
  v_slug := internal.review_department(v_doc.category);
  -- [0081] Los levantamientos de una validación de límites ya avisan por su propio flujo.
  if v_doc.category = 'levantamiento_limites'
     and exists (select 1 from public.boundary_validations bv where bv.project_id = v_doc.project_id) then
    return new;
  end if;
  if v_slug is null then
    return new;
  end if;
  perform internal.ensure_department_members(v_doc.project_id, v_slug);
  select name into v_dept from public.departments where slug = v_slug;
  select project_code into v_code from public.projects where id = v_doc.project_id;
  perform internal.notify_users(
    array(select user_id from internal.department_staff(v_slug)),
    v_doc.project_id, 'document_submitted',
    format('Documento por revisar · %s', v_dept),
    format('%s: «%s» (v%s) espera la revisión de %s. Plazo: %s días hábiles.',
           v_code, v_doc.title, new.version_number, v_dept,
           internal.work_limit('revision_documental')));
  return new;
end;
$function$;
