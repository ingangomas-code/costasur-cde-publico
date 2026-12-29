-- ==================================================================================
-- 0087 - Los requisitos de cada etapa salen de los espacios (paso 3b, ADR 0019)
--
-- Con la pantalla de tres columnas del arquitecto ya se pueden cargar los DWG, marcar
-- «no aplica» y añadir niveles, así que la aprobación pasa a regirse por los espacios:
--
-- 1. Para cerrar anteproyecto o planos técnicos hace falta cada espacio obligatorio, y cada
--    espacio «si aplica» cargado o marcado «no aplica». Los niveles añadidos son obligatorios.
--    Sustituye a stage_requirements (por categoría), que queda solo como histórico.
-- 2. Sale el «anteproyecto completo» en un solo PDF: ya no cubre las demás hojas. Lo cargado
--    así sigue en el expediente y en su historial.
-- 3. Se sella el PDF, y solo con el DWG de la misma hoja cargado y al día (su versión no por
--    detrás de la del PDF). El DWG es para verificación y cruce: no se revisa ni se sella.
-- 4. El DWG del levantamiento de linderos queda opcional (el PDF sigue obligatorio en un punto
--    de villa, como en 0081).
-- ==================================================================================

update public.document_slots set required_when = null, rule = 'opcional'
where key = 'ante_linderos_dwg';

-- Qué falta de los espacios de una etapa (frases cortas, en el orden del catálogo).
create function internal.slots_missing(p_project_id uuid, p_stage text) returns text[]
language sql stable security definer set search_path = public, internal
as $$
  with cand as (
    select s.*, i.id as instance_id, i.label as instance_label,
           internal.slot_rule(s.key, p_project_id) as eff_rule
    from public.document_slots s
    join public.projects p on p.id = p_project_id and p.project_type = any (s.project_types)
    left join public.project_slot_instances i
      on s.repeatable and i.project_id = p_project_id and i.stage = s.stage
     and i.sheet_key = s.sheet_key and i.archived_at is null
    where s.stage = p_stage and not s.multiple and (not s.repeatable or i.id is not null)
  ),
  live as (
    select c.*, d.id as doc_id, v.version_number as doc_version,
           (select v2.version_number
              from public.documents d2
              join public.document_slots s2 on s2.key = d2.slot_key
              join public.document_versions v2 on v2.id = d2.current_version_id
             where d2.project_id = p_project_id and s2.stage = c.stage and s2.sheet_key = c.sheet_key
               and s2.format = 'pdf' and d2.slot_instance_id is not distinct from c.instance_id
               and d2.cde_state <> 'archive'
             order by d2.created_at desc limit 1) as pdf_version
    from cand c
    left join public.documents d
      on d.id = internal.slot_live_document(p_project_id, c.key, c.instance_id)
    left join public.document_versions v on v.id = d.current_version_id
    where c.eff_rule in ('obligatorio', 'condicional')
      and not internal.slot_waived(p_project_id, c.stage, c.sheet_key)
  )
  select coalesce(array_agg(msg order by sort, instance_label), '{}')
  from (
    select l.sort, l.instance_label,
           case
             when l.doc_id is null then
               format('Falta el %s de %s%s', upper(l.format),
                      coalesce(l.instance_label, l.sheet_label),
                      case when l.eff_rule = 'condicional' then ' (o márcalo «no aplica»)' else '' end)
             else
               format('El DWG de %s va por la v%s y el PDF por la v%s', coalesce(l.instance_label, l.sheet_label),
                      l.doc_version, l.pdf_version)
           end as msg
    from live l
    where l.doc_id is null
       or (l.format = 'dwg' and l.pdf_version is not null and l.pdf_version > l.doc_version)
  ) m
$$;

-- Copia de internal.stage_missing (0086) con los cambios [0087]: requisitos desde los espacios
-- y sin el «anteproyecto completo».
create or replace function internal.stage_missing(p_project_id uuid, p_stage text)
returns text[]
language plpgsql stable security definer set search_path = public, app, internal
as $$
declare
  v_type text;
  v_package text[];
  v_missing text[] := '{}';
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
      and not internal.is_cross_slot(d.slot_key)
  ), '{}');

  -- [0087] Cada espacio obligatorio, y cada «si aplica» cargado o marcado «no aplica».
  v_missing := v_missing || internal.slots_missing(p_project_id, p_stage);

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

-- Se sella el PDF solo con el DWG de su hoja cargado y al día.
create function internal.seal_requires_cross() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
declare
  v_doc public.documents;
  v_slot public.document_slots;
  v_dwg_key text;
  v_dwg uuid;
  v_dwg_version integer;
  v_label text;
begin
  if new.cde_state <> 'published' or old.cde_state = 'published' then
    return new;
  end if;
  select * into v_doc from public.documents where id = new.document_id;
  select * into v_slot from public.document_slots where key = v_doc.slot_key;
  if v_slot.key is null or v_slot.format <> 'pdf' or v_slot.multiple then
    return new;
  end if;
  select s.key into v_dwg_key from public.document_slots s
  where s.stage = v_slot.stage and s.sheet_key = v_slot.sheet_key and s.format = 'dwg' and not s.multiple;
  if v_dwg_key is null then
    return new;
  end if;
  v_label := coalesce((select label from public.project_slot_instances where id = v_doc.slot_instance_id),
                      v_slot.sheet_label);
  v_dwg := internal.slot_live_document(v_doc.project_id, v_dwg_key, v_doc.slot_instance_id);
  if v_dwg is null then
    raise exception 'Falta el DWG de %: es para verificación y cruce y tiene que estar cargado para sellar el PDF', v_label
      using errcode = 'CDE01';
  end if;
  select v.version_number into v_dwg_version
  from public.documents d join public.document_versions v on v.id = d.current_version_id
  where d.id = v_dwg;
  if v_dwg_version < new.version_number then
    raise exception 'El DWG de % va por la v% y el PDF por la v%: súbelo al día para sellar', v_label,
      v_dwg_version, new.version_number using errcode = 'CDE01';
  end if;
  return new;
end;
$$;

create trigger document_versions_seal_cross before update of cde_state on public.document_versions
  for each row execute function internal.seal_requires_cross();

-- Copia de internal.try_close_modification (0084) con un cambio [0087]: el DWG de cruce no se
-- aprueba, así que no cuenta para cerrar la modificación (la cierran sus PDF aprobados).
create or replace function internal.try_close_modification(p_project_id uuid)
returns void
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_mod public.project_modifications;
begin
  for v_mod in
    select * from public.project_modifications
    where project_id = p_project_id and status = 'abierta'
    order by opened_at
  loop
    if not exists (select 1 from internal.modification_documents(v_mod) m
                   join public.documents d on d.id = m.document_id
                   where not internal.is_cross_slot(d.slot_key)) then
      continue;
    end if;
    if exists (select 1 from internal.modification_documents(v_mod) m
               join public.documents d on d.id = m.document_id
               where m.cde_state <> 'published' and not internal.is_cross_slot(d.slot_key)) then
      continue;
    end if;
    update public.project_modifications
       set status = 'aprobada', decided_by = app.current_user_id(), decided_at = now()
     where id = v_mod.id;
    perform internal.record_event(p_project_id, 'modification_approved', 'abierta', 'aprobada',
      'project_modification', v_mod.id, null, '{}'::jsonb, true);
    perform internal.notify_project(p_project_id, array['propietario', 'arquitecto', 'contratista', 'control_obras'],
      'modification', 'Modificación aprobada',
      'Las nuevas versiones de los planos quedaron aprobadas y son las vigentes en obra.');
  end loop;
end;
$$;

-- [0087] El espacio se asigna ANTES de guardar la versión. Un DWG de cruce queda compartido
-- con el equipo pero nunca «sometido a revisión»: no avisa «Documento por revisar» ni cuenta
-- en las bandejas e indicadores de los departamentos (que miran submitted_at).
create or replace function internal.document_slot_on_version() returns trigger
language plpgsql security definer set search_path = public, internal
as $$
declare
  v_doc public.documents;
  v_key text;
  v_instance uuid;
  v_extensions text[];
begin
  select * into v_doc from public.documents where id = new.document_id;
  if new.version_number = 1 and v_doc.slot_key is null then
    v_key := nullif(current_setting('app.slot_key', true), '');
    if v_key is not null then
      v_instance := nullif(current_setting('app.slot_instance_id', true), '')::uuid;
      perform set_config('app.slot_key', '', true);
      perform set_config('app.slot_instance_id', '', true);
      perform internal.assign_slot(v_doc.id, v_key, v_instance, new.original_filename);
    else
      v_key := internal.guess_slot(v_doc.id, new.original_filename);
      if v_key is not null then
        update public.documents set slot_key = v_key where id = v_doc.id;
      end if;
    end if;
    select slot_key into v_key from public.documents where id = v_doc.id;
  elsif v_doc.slot_key is not null then
    v_key := v_doc.slot_key;
    select extensions into v_extensions from public.document_slots where key = v_key;
    if not (internal.file_extension(new.original_filename) = any (v_extensions)) then
      raise exception 'Este espacio solo admite: %', upper(array_to_string(v_extensions, ', '))
        using errcode = 'CDE01';
    end if;
  end if;
  if internal.is_cross_slot(v_key) then
    new.submitted_at := null;
  end if;
  return new;
end;
$$;

drop trigger document_versions_slot on public.document_versions;
create trigger document_versions_slot before insert on public.document_versions
  for each row execute function internal.document_slot_on_version();
