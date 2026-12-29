-- ==================================================================================
-- 0089 - El propietario no recibe los motivos internos de devolución en los espacios
--
-- app.project_slots (0086) devolvía en cada documento el motivo de devolución de la versión
-- vigente (rejection_reason) a cualquiera que viera el documento. Es un comentario interno de la
-- revisión (como los dictámenes, que el propietario no ve): ahora solo lo recibe quien ve lo
-- interno del expediente (app.can_see_internal). Ahora que el visor llega a todos los perfiles,
-- el propietario también consulta los espacios.
-- ==================================================================================

-- Copia de app.project_slots (0086) con el cambio [0089].
create or replace function app.project_slots(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_internal boolean;
  v_submitter boolean;
  v_slots jsonb;
  v_missing jsonb;
  v_stages jsonb;
  v_unassigned jsonb;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_project from public.projects where id = p_project_id;
  v_internal := app.can_see_internal(p_project_id);
  v_submitter := app.is_admin() or app.is_project_submitter(p_project_id);

  with base as (
    select s.*, null::uuid as instance_id, null::text as instance_label
    from public.document_slots s
    where v_project.project_type = any (s.project_types) and not s.repeatable
    union all
    select s.*, i.id, i.label
    from public.document_slots s
    join public.project_slot_instances i
      on i.project_id = p_project_id and i.stage = s.stage and i.sheet_key = s.sheet_key
     and i.archived_at is null
    where v_project.project_type = any (s.project_types) and s.repeatable
  ),
  calc as (
    select b.*,
           internal.slot_stage_state(p_project_id, b.stage) as stage_state,
           internal.slot_rule(b.key, p_project_id) as eff_rule,
           w.reason as waiver_reason, w.waived_at, wp.display_name as waived_by_name,
           main.id as doc_id, main.cde_state as doc_state, mv.version_number as doc_version,
           mv.rejected_at as doc_rejected,
           pdf.version_number as pdf_version,
           coalesce(docs.items, '[]'::jsonb) as documents
    from base b
    left join public.project_slot_waivers w
      on w.project_id = p_project_id and w.stage = b.stage and w.sheet_key = b.sheet_key
     and w.revoked_at is null
    left join public.profiles wp on wp.id = w.waived_by
    left join lateral (
      select d.* from public.documents d
      where d.project_id = p_project_id and d.slot_key = b.key
        and d.slot_instance_id is not distinct from b.instance_id and d.cde_state <> 'archive'
      order by d.created_at desc, d.id desc limit 1
    ) main on true
    left join public.document_versions mv on mv.id = main.current_version_id
    left join lateral (
      select v2.version_number
      from public.documents d2
      join public.document_slots s2 on s2.key = d2.slot_key
      join public.document_versions v2 on v2.id = d2.current_version_id
      where d2.project_id = p_project_id and s2.stage = b.stage and s2.sheet_key = b.sheet_key
        and s2.format = 'pdf' and d2.slot_instance_id is not distinct from b.instance_id
        and d2.cde_state <> 'archive'
      order by d2.created_at desc limit 1
    ) pdf on b.format = 'dwg' and not b.multiple
    left join lateral (
      select jsonb_agg(jsonb_build_object(
               'id', d.id, 'title', d.title, 'cde_state', d.cde_state,
               'version_id', v.id, 'version_number', v.version_number,
               'filename', v.original_filename, 'mime_type', v.mime_type,
               'uploaded_at', v.created_at,
               -- [0089] El motivo de una devolución es un comentario interno de la revisión.
               'rejection_reason', case when v_internal then v.rejection_reason end,
               'open_annotations', case when v_internal then (
                  select count(*) from public.document_annotations a
                  where a.document_version_id = v.id and a.status = 'open') else 0 end)
             order by d.created_at desc, d.id desc) as items
      from public.documents d
      join public.document_versions v on v.id = d.current_version_id
      where d.project_id = p_project_id and d.slot_key = b.key
        and d.slot_instance_id is not distinct from b.instance_id and d.cde_state <> 'archive'
        and (v_internal or d.visible_to_owner)
    ) docs on true
  ),
  shaped as (
    select c.*,
      case
        when c.waiver_reason is not null then 'no_aplica'
        when c.doc_id is null and c.stage_state = 'cerrada' then 'no_exigido'
        when c.doc_id is null and c.eff_rule = 'opcional' then 'opcional'
        when c.doc_id is null then 'falta'
        when c.multiple or c.format in ('ifc', 'imagen') then 'cargado'
        when c.format = 'dwg' and c.pdf_version is not null and c.pdf_version > c.doc_version
          then 'desactualizado'
        when c.format = 'dwg' then 'para_cruce'
        when c.doc_state = 'published' then 'aprobado'
        when c.doc_state = 'shared' then 'en_revision'
        when c.doc_rejected is not null then 'observado'
        else 'borrador'
      end as status,
      coalesce(c.instance_label, c.sheet_label) as label
    from calc c
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'key', s.key, 'stage', s.stage, 'stage_state', s.stage_state, 'group', s.group_key,
      'sheet_key', s.sheet_key, 'label', s.label, 'format', s.format, 'extensions', s.extensions,
      'category', s.category, 'rule', s.eff_rule, 'multiple', s.multiple,
      'repeatable', s.repeatable, 'instance_id', s.instance_id, 'hint', s.hint, 'sort', s.sort,
      'status', s.status,
      'waiver', case when s.waiver_reason is null then null else jsonb_build_object(
        'reason', s.waiver_reason, 'waived_at', s.waived_at, 'waived_by', s.waived_by_name) end,
      'pdf_version', s.pdf_version,
      'documents', s.documents,
      'can_upload', s.stage_state = 'actual' and s.status <> 'no_aplica'
                    and app.can_upload_category(p_project_id, s.category)
    ) order by internal.slot_phase_rank(s.stage),
               array_position(array['principales', 'arquitectonicos', 'ingenierias', 'adicionales'], s.group_key),
               s.sort, s.instance_label), '[]'::jsonb),
    coalesce(jsonb_agg(
      case
        when s.status = 'falta' then format('Falta el %s de %s%s', upper(s.format), s.label,
               case when s.eff_rule = 'condicional' then ' (o márcalo «no aplica»)' else '' end)
        else format('El DWG de %s va por la v%s y el PDF por la v%s', s.label, s.doc_version, s.pdf_version)
      end order by array_position(array['principales', 'arquitectonicos', 'ingenierias', 'adicionales'], s.group_key), s.sort)
      filter (where s.stage_state = 'actual' and not s.multiple
                and ((s.status = 'falta' and s.eff_rule in ('obligatorio', 'condicional'))
                     or s.status = 'desactualizado')), '[]'::jsonb)
  into v_slots, v_missing
  from shaped s;

  select coalesce(jsonb_agg(jsonb_build_object(
           'stage', st.stage,
           'state', internal.slot_stage_state(p_project_id, st.stage),
           'can_waive', internal.slot_stage_state(p_project_id, st.stage) = 'actual' and v_submitter,
           'can_revoke_waiver', internal.slot_stage_state(p_project_id, st.stage) = 'actual'
                                and (v_submitter or internal.is_arquitectura(p_project_id)),
           'can_add_level', internal.slot_stage_state(p_project_id, st.stage) = 'actual' and exists (
              select 1 from public.document_slots r
              where r.stage = st.stage and r.repeatable and v_project.project_type = any (r.project_types)
                and app.can_upload_category(p_project_id, r.category)))
         order by internal.slot_phase_rank(st.stage)), '[]'::jsonb)
  into v_stages
  from (select distinct s.stage from public.document_slots s
        where v_project.project_type = any (s.project_types)) st;

  -- Documentos de las etapas de planos que no ocupan un espacio (cargas anteriores).
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'category', d.category,
                                               'cde_state', d.cde_state)
                            order by d.created_at), '[]'::jsonb)
  into v_unassigned
  from public.documents d
  where d.project_id = p_project_id and d.slot_key is null and d.cde_state <> 'archive'
    and d.category = any (internal.stage_package('anteproyecto') || internal.stage_package('planos_tecnicos'))
    and (v_internal or d.visible_to_owner);

  return jsonb_build_object(
    'project_id', p_project_id,
    'project_type', v_project.project_type,
    'phase', v_project.phase,
    'stages', v_stages,
    'slots', v_slots,
    'missing', v_missing,
    'unassigned', v_unassigned
  );
end;
$$;

