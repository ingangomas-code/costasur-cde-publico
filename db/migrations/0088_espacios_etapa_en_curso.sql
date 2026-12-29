-- ==================================================================================
-- 0088 - Espacios documentales: solo se carga en la etapa en curso, y un DWG de cruce
--        nunca queda «sometido a revisión» (auditoría del 29/11/2026, ADR 0019)
--
-- 1. app.slot_target (la usa la API antes de registrar o versionar en un espacio) rechaza los
--    espacios de una etapa cerrada o futura. Hasta ahora solo lo filtraba la categoría, y cuatro
--    categorías existen en las dos etapas (paisajismo, cad, memoria_descriptiva y modelo_bim):
--    desde la API se podía cargar en planos técnicos un espacio del anteproyecto (o al revés).
--    Con una modificación abierta, planos técnicos vuelve a estar «en curso» (0086).
-- 2. Un DWG de cruce no se revisa ni se sella. 0087 deja submitted_at vacío al guardarlo, pero
--    someter después una versión en borrador (app.submit_document_version) lo rellenaba: el DWG
--    entraba en las bandejas y avisaba «Documento por revisar». Ahora queda compartido, sin
--    someter, venga por donde venga la actualización.
-- ==================================================================================

-- Copia de app.slot_target (0086) con el cambio [0088]: solo la etapa en curso.
create or replace function app.slot_target(p_project_id uuid, p_slot_key text, p_instance_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_slot public.document_slots;
  v_type text;
  v_instance public.project_slot_instances;
  v_label text;
begin
  if not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  select * into v_slot from public.document_slots where key = p_slot_key;
  if v_slot.key is null then
    raise exception 'El espacio no existe' using errcode = 'CDE04';
  end if;
  select project_type into v_type from public.projects where id = p_project_id;
  if not (v_type = any (v_slot.project_types)) then
    raise exception 'Ese espacio no corresponde a este tipo de trámite' using errcode = 'CDE01';
  end if;
  -- [0088] Solo se carga en la etapa en curso (anteproyecto o planos técnicos, o planos técnicos
  -- con una modificación abierta).
  if internal.slot_stage_state(p_project_id, v_slot.stage) <> 'actual' then
    raise exception 'Ese espacio es de una etapa que no está en curso: no admite cargas'
      using errcode = 'CDE01';
  end if;
  v_label := v_slot.sheet_label;
  if v_slot.repeatable then
    select * into v_instance from public.project_slot_instances
    where id = p_instance_id and project_id = p_project_id and stage = v_slot.stage
      and sheet_key = v_slot.sheet_key and archived_at is null;
    if v_instance.id is null then
      raise exception 'Indica el nivel añadido al que va el archivo' using errcode = 'CDE01';
    end if;
    v_label := case when lower(v_instance.label) like 'planta%' then v_instance.label
                    else 'Planta ' || v_instance.label end;
  end if;
  return jsonb_build_object(
    'document_id', case when v_slot.multiple then null
                        else internal.slot_live_document(p_project_id, v_slot.key, p_instance_id) end,
    'category', v_slot.category,
    'format', v_slot.format,
    'title', v_label || case v_slot.format when 'pdf' then ' · PDF' when 'dwg' then ' · DWG'
                                           when 'ifc' then ' · IFC' else '' end
  );
end;
$$;

-- Un DWG de cruce queda compartido pero nunca sometido: ni al guardarse (0087) ni al someter un
-- borrador después. Sin submitted_at no avisa «Documento por revisar» ni cuenta en las bandejas.
create function internal.cross_never_submitted() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
begin
  if new.submitted_at is not null
     and internal.is_cross_slot((select d.slot_key from public.documents d where d.id = new.document_id)) then
    new.submitted_at := null;
  end if;
  return new;
end;
$$;

create trigger document_versions_cross_never_submitted
  before update of submitted_at on public.document_versions
  for each row execute function internal.cross_never_submitted();
