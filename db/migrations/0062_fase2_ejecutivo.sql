-- =============================================================================
-- 0062 · Fase 2: proyecto ejecutivo y técnico (R2.4)
--
-- * Estructurales APROBADOS, no solo depositados (corrección del autor): en la vía mayor
--   (obra nueva, remodelación, anexo) son requisito de planos técnicos y cuentan cuando
--   quedan publicados, es decir, cuando el Departamento de Diseño (Arquitectura, Revisión
--   Técnica) los aprueba. Eléctricos, sanitarios y paisajismo, por su departamento (0012).
-- * Coherencia con el anteproyecto: quien tramita declara el programa de áreas del proyecto
--   ejecutivo (huella y construcción total). Se compara con el Formulario de Entrega sometido
--   en el anteproyecto; si cambia más que el umbral (kb.settings 'fase2', 10 % provisional),
--   el expediente vuelve a anteproyecto. Planos técnicos no cierra sin esa declaración.
-- * Permisos de instituciones dominicanas: checklist del propietario (lista provisional en
--   kb.settings 'fase2'). Es evidencia, no un gate: Costasur no emite esos permisos.
--
-- stage_missing (0052) y can_upload_category (0053) se copian por generador con solo esos
-- cambios (scratchpad gen_0062.py).
-- =============================================================================

-- Estructurales requeridos en la vía mayor ---------------------------------------------
insert into public.stage_requirements (workflow_stage, project_type, category)
select 'planos_tecnicos', t, 'estructural'
from unnest(array['obra_nueva', 'remodelacion', 'anexo']) t
where not exists (
  select 1 from public.stage_requirements sr
  where sr.workflow_stage = 'planos_tecnicos' and sr.project_type = t and sr.category = 'estructural'
);

-- Programa de áreas del proyecto ejecutivo -----------------------------------------------
create table public.project_executive_areas (
  project_id uuid primary key references public.projects (id) on delete restrict,
  huella_m2 numeric(10, 2) not null check (huella_m2 > 0),
  construccion_total_m2 numeric(10, 2) not null check (construccion_total_m2 > 0),
  -- Lo sometido en el anteproyecto (null si el expediente no tiene formulario digital).
  baseline_huella_m2 numeric(10, 2),
  baseline_construccion_total_m2 numeric(10, 2),
  variation_pct numeric(6, 1),
  threshold_pct numeric(5, 1) not null,
  accepted boolean not null,
  declared_by uuid references public.profiles (id) on delete set null,
  declared_at timestamptz not null default now()
);
create index project_executive_areas_declared_by_idx on public.project_executive_areas (declared_by);

alter table public.project_executive_areas enable row level security;
create policy project_executive_areas_read on public.project_executive_areas for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_executive_areas to cde_app;

-- Permisos de instituciones dominicanas ---------------------------------------------------
create table public.project_permits (
  project_id uuid not null references public.projects (id) on delete restrict,
  permit_key text not null check (permit_key ~ '^[a-z_]{2,40}$'),
  status text not null check (status in ('presentado', 'no_aplica')),
  document_id uuid references public.documents (id) on delete restrict,
  note text,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (project_id, permit_key),
  constraint project_permits_evidence check (
    (status = 'presentado' and document_id is not null)
    or (status = 'no_aplica' and nullif(trim(note), '') is not null)
  )
);
create index project_permits_document_idx on public.project_permits (document_id);
create index project_permits_updated_by_idx on public.project_permits (updated_by);

alter table public.project_permits enable row level security;
create policy project_permits_read on public.project_permits for select to cde_app
  using (app.can_access_project(project_id));
grant select on public.project_permits to cde_app;

-- Categorías documentales (copia de 0052 con permiso_institucional) ----------------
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
  'acta_terminacion', 'as_built',
  -- R2.4: constancia de permisos de instituciones dominicanas (la sube el propietario)
  'permiso_institucional'
));

-- Qué falta para cerrar una etapa (copia de 0052 con el programa de áreas) ----------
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

  -- R2.4: coherencia con el anteproyecto. En la vía mayor, planos técnicos no cierra sin el
  -- programa de áreas del proyecto ejecutivo declarado y dentro del umbral.
  if p_stage = 'planos_tecnicos'
     and (select procedure_track from public.projects where id = p_project_id) = 'mayor'
     and not exists (select 1 from public.project_executive_areas a
                      where a.project_id = p_project_id and a.accepted) then
    v_missing := v_missing || 'Falta el programa de áreas del proyecto ejecutivo (coherencia con el anteproyecto)'::text;
  end if;
  return v_missing;
end;
$$;

-- Quién sube cada categoría (copia de 0053 con las constancias de permisos) --------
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
  -- Tramitador: quien somete los paquetes de anteproyecto y planos técnicos (R1.4).
  v_is_submitter boolean := app.is_project_submitter(p_project_id);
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
      v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category = any (internal.stage_package('anteproyecto')) then
      v_is_submitter and v_phase = 'anteproyecto'
    when p_category = 'paisajismo' then
      v_is_submitter and v_phase in ('anteproyecto', 'planos_tecnicos')
    when p_category in ('arquitectonico', 'estructural', 'electrico', 'hidrosanitario', 'climatizacion') then
      v_is_submitter and v_phase = 'planos_tecnicos'
    when p_category = 'contrato_energia' then
      v_is_submitter and v_phase = 'planos_tecnicos'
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
    -- R2.4: constancias de permisos de instituciones dominicanas: evidencia del propietario.
    when p_category = 'permiso_institucional' then
      (v_is_owner or v_is_submitter) and v_phase in ('planos_tecnicos', 'inicio_obra', 'obra_activa')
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

-- -----------------------------------------------------------------------------------
-- Coherencia del programa de áreas con el anteproyecto
-- -----------------------------------------------------------------------------------
create function internal.phase2_setting(p_path text[]) returns text
language sql stable security definer set search_path = kb
as $$ select value #>> p_path from kb.settings where key = 'fase2' $$;

create function app.declare_executive_areas(
  p_project_id uuid, p_huella_m2 numeric, p_construccion_total_m2 numeric
) returns public.project_executive_areas
language plpgsql security definer set search_path = public, app, internal
as $$
declare
  v_project public.projects;
  v_form public.delivery_forms;
  v_threshold numeric := coalesce(internal.phase2_setting(array['umbral_coherencia_programa_pct'])::numeric, 10);
  v_base_h numeric;
  v_base_c numeric;
  v_var numeric;
  v_row public.project_executive_areas;
begin
  if app.current_user_id() is null then
    raise exception 'Se requiere una sesión activa' using errcode = '42501';
  end if;
  select * into v_project from public.projects where id = p_project_id for update;
  if v_project.id is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not app.is_project_submitter(p_project_id) then
    raise exception 'Solo quien tramita declara el programa de áreas' using errcode = '42501';
  end if;
  if v_project.phase <> 'planos_tecnicos' then
    raise exception 'El programa de áreas se declara en planos técnicos' using errcode = 'CDE01';
  end if;
  if p_huella_m2 is null or p_huella_m2 <= 0 or p_construccion_total_m2 is null or p_construccion_total_m2 <= 0 then
    raise exception 'Indique la huella y la construcción total (m²)' using errcode = '22023';
  end if;

  -- Base: el Formulario de Entrega sometido en el anteproyecto.
  select * into v_form from public.delivery_forms
   where project_id = p_project_id and submitted_at is not null;
  v_base_h := internal.form_num(v_form.data, 'huella_m2');
  v_base_c := internal.form_num(v_form.data, 'construccion_total_m2');
  if v_base_h is not null and v_base_c is not null and v_base_h > 0 and v_base_c > 0 then
    v_var := round(greatest(abs(p_huella_m2 - v_base_h) / v_base_h,
                            abs(p_construccion_total_m2 - v_base_c) / v_base_c) * 100, 1);
  end if;

  insert into public.project_executive_areas (
    project_id, huella_m2, construccion_total_m2, baseline_huella_m2, baseline_construccion_total_m2,
    variation_pct, threshold_pct, accepted, declared_by
  ) values (
    p_project_id, p_huella_m2, p_construccion_total_m2, v_base_h, v_base_c,
    v_var, v_threshold, coalesce(v_var <= v_threshold, true), app.current_user_id()
  )
  on conflict (project_id) do update
    set huella_m2 = excluded.huella_m2,
        construccion_total_m2 = excluded.construccion_total_m2,
        baseline_huella_m2 = excluded.baseline_huella_m2,
        baseline_construccion_total_m2 = excluded.baseline_construccion_total_m2,
        variation_pct = excluded.variation_pct,
        threshold_pct = excluded.threshold_pct,
        accepted = excluded.accepted,
        declared_by = excluded.declared_by,
        declared_at = now()
  returning * into v_row;

  if not v_row.accepted then
    -- El programa cambió demasiado: vuelve a anteproyecto, con el formulario por someter
    -- de nuevo (con las áreas nuevas) y otra vez por el Comité y el Directorio.
    update public.projects set phase = 'anteproyecto', operational_status = 'en_revision'
     where id = p_project_id;
    update public.delivery_forms set submitted_at = null, submitted_by = null, takeoff = null
     where project_id = p_project_id;
    perform internal.record_event(p_project_id, 'coherence_returned', 'planos_tecnicos', 'anteproyecto',
      'project', p_project_id,
      format('El programa de áreas cambió %s %% (umbral %s %%): vuelve a anteproyecto.', v_var, v_threshold),
      jsonb_build_object('variation_pct', v_var, 'threshold_pct', v_threshold), true);
  else
    perform internal.record_event(p_project_id, 'executive_areas_declared', null, null,
      'project', p_project_id, null,
      jsonb_build_object('variation_pct', v_var, 'threshold_pct', v_threshold), false);
    -- Puede ser lo último que faltaba para cerrar la etapa.
    perform internal.try_advance_stage(p_project_id, 'planos_tecnicos');
  end if;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------------
-- Permisos de instituciones dominicanas (checklist del propietario)
-- -----------------------------------------------------------------------------------
create function app.project_permits(p_project_id uuid)
returns table (permit_key text, name text, institution text, note text, status text,
               document_id uuid, document_title text, comment text, updated_at timestamptz)
language sql stable security definer set search_path = public, app, internal, kb
as $$
  select c ->> 'clave', c ->> 'nombre', c ->> 'institucion', c ->> 'nota',
         coalesce(p.status, 'pendiente'), p.document_id, d.title, p.note, p.updated_at
  from kb.settings s
  cross join lateral jsonb_array_elements(s.value -> 'permisos_institucionales') with ordinality as x(c, ord)
  left join public.project_permits p on p.project_id = p_project_id and p.permit_key = c ->> 'clave'
  left join public.documents d on d.id = p.document_id
  where s.key = 'fase2' and app.can_access_project(p_project_id)
  order by x.ord
$$;

create function app.set_project_permit(
  p_project_id uuid, p_permit_key text, p_status text, p_document_id uuid, p_note text
) returns public.project_permits
language plpgsql security definer set search_path = public, app, internal, kb
as $$
declare
  v_row public.project_permits;
begin
  if app.current_user_id() is null or not app.can_access_project(p_project_id) then
    raise exception 'El expediente no existe' using errcode = 'CDE04';
  end if;
  if not (app.has_project_role(p_project_id, 'propietario') or app.is_admin()) then
    raise exception 'Los permisos los presenta el propietario' using errcode = '42501';
  end if;
  if app.project_phase(p_project_id) not in ('planos_tecnicos', 'inicio_obra', 'obra_activa') then
    raise exception 'Los permisos se presentan desde planos técnicos' using errcode = 'CDE01';
  end if;
  if not exists (
    select 1 from kb.settings s, jsonb_array_elements(s.value -> 'permisos_institucionales') c
    where s.key = 'fase2' and c ->> 'clave' = p_permit_key
  ) then
    raise exception 'Permiso desconocido: %', p_permit_key using errcode = '22023';
  end if;
  if p_status not in ('presentado', 'no_aplica') then
    raise exception 'El permiso se presenta o no aplica' using errcode = '22023';
  end if;
  if p_status = 'presentado' and not exists (
    select 1 from public.documents d
    where d.id = p_document_id and d.project_id = p_project_id
      and d.category = 'permiso_institucional' and d.cde_state <> 'archive'
  ) then
    raise exception 'Adjunte la constancia del permiso' using errcode = 'CDE01';
  end if;
  if p_status = 'no_aplica' and nullif(trim(p_note), '') is null then
    raise exception 'Explique por qué no aplica' using errcode = 'CDE01';
  end if;

  insert into public.project_permits (project_id, permit_key, status, document_id, note, updated_by)
  values (p_project_id, p_permit_key, p_status,
          case when p_status = 'presentado' then p_document_id end,
          nullif(trim(p_note), ''), app.current_user_id())
  on conflict (project_id, permit_key) do update
    set status = excluded.status, document_id = excluded.document_id, note = excluded.note,
        updated_by = excluded.updated_by, updated_at = now()
  returning * into v_row;
  perform internal.record_event(p_project_id, 'permit_updated', null, p_status, 'project', p_project_id,
    nullif(trim(p_note), ''), jsonb_build_object('permit', p_permit_key), true);
  return v_row;
end;
$$;
