-- ==================================================================================
-- 0077 - «Para cerrar la etapa» sin duplicados (pruebas manuales del 22/11/2026, sección C)
--
-- Antes, un mismo plano salía hasta tres veces: «pendiente de revisión», «falta documento
-- publicado de la categoría…» y «falta aprobación de…» (en paneles, el eléctrico tres veces).
-- Ahora cada documento sale una sola vez con lo que le falta:
--   - en revisión o devuelto: «X: pendiente de revisión de <departamento>» o «devuelto…»;
--   - publicado sin la aprobación de su disciplina: «X: falta aprobación de <departamento>»;
--   - y el requisito mínimo («falta documento…») solo si no hay NINGÚN documento de esa categoría.
-- ==================================================================================

create or replace function internal.stage_missing(p_project_id uuid, p_stage text)
returns text[]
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

  -- F2: ningún documento del paquete devuelto o pendiente de revisión (con quién lo revisa).
  v_missing := v_missing || coalesce((
    select array_agg(format('%s: %s', d.title,
             case d.cde_state
               when 'wip' then 'devuelto o en borrador'
               else 'pendiente de revisión' || coalesce(' de ' || dep.name, '')
             end)
           order by d.title)
    from public.documents d
    left join public.departments dep on dep.slug = internal.review_department(d.category)
    where d.project_id = p_project_id and d.category = any (v_package) and d.cde_state in ('wip', 'shared')
  ), '{}');

  -- F1/F6: requisitos mínimos. Solo si no hay ningún documento de esa categoría (si lo hay y
  -- está en revisión, ya figura arriba). En anteproyecto, un «anteproyecto completo» publicado
  -- cubre los demás requisitos, pero el Formulario de Entrega se exige siempre.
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

  -- Disciplinas: cada plano eléctrico, hidrosanitario o de paisajismo PUBLICADO necesita la
  -- aprobación de su departamento (los que están en revisión ya figuran arriba).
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

  -- R2.4: coherencia con el anteproyecto (vía mayor).
  if p_stage = 'planos_tecnicos'
     and (select procedure_track from public.projects where id = p_project_id) = 'mayor'
     and not exists (select 1 from public.project_executive_areas a
                      where a.project_id = p_project_id and a.accepted) then
    v_missing := v_missing || 'Falta el programa de áreas del proyecto ejecutivo (coherencia con el anteproyecto)'::text;
  end if;
  -- [0070] Paneles: la ficha de instalación sometida (criterios del Manual §X.2).
  if p_stage = 'planos_tecnicos' and v_type = 'paneles_solares'
     and not exists (select 1 from public.solar_panel_specs s
                     where s.project_id = p_project_id and s.submitted_at is not null) then
    v_missing := v_missing || 'Falta la ficha de instalación de paneles'::text;
  end if;
  -- [0071] Validación de límites del título.
  v_missing := v_missing || internal.boundary_missing(p_project_id, p_stage);
  return v_missing;
end;
$$;
