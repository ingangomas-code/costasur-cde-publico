-- ==================================================================================
-- 0073 - Analítica normativa (R4.5)
--
-- Tres paneles para Administración General y Gobernanza, solo con agregados (sin personas):
--   1. Sanciones por sección del Manual §9 y su estado de pago (referencia; el CDE no cobra).
--   2. Cumplimiento por tipología de sector (T1–T4): inspecciones de Mensura realizadas y las
--      «no conformes», sanciones y obras con historia de obra.
--   3. Tiempos del Comité de Diseño al Directorio de Planificación: días entre la recomendación
--      del Comité y la decisión del Directorio (mediana, p75, distribución y según la
--      recomendación).
-- Las cifras se calculan, no se guardan: cambian con el trabajo de los departamentos.
-- ==================================================================================

create function app.normative_analytics() returns jsonb
language plpgsql stable security definer set search_path = public, app, internal, kb
as $$
declare
  v_sanctions jsonb;
  v_typology jsonb;
  v_board jsonb;
begin
  if not app.can_govern() then
    raise exception 'La analítica normativa es de Administración General y Gobernanza' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'section', s.section, 'total', s.total, 'saldadas', s.saldadas,
           'pendientes', s.pendientes, 'cargadas', s.cargadas) order by s.section), '[]'::jsonb)
    into v_sanctions
  from (
    select i.section, count(*) as total,
           count(*) filter (where e.settlement = 'saldada') as saldadas,
           count(*) filter (where e.settlement = 'pendiente') as pendientes,
           count(*) filter (where e.settlement = 'cargada_cuenta') as cargadas
    from public.project_enforcement_actions e
    join kb.infractions i on i.code = e.infraction_code
    where e.status <> 'cancelled'
    group by i.section
  ) s;

  with t as (
    select p.id, p.phase, sr.typology
    from public.projects p
    join public.properties pr on pr.id = p.property_id
    join kb.sector_rules sr on sr.id = pr.sector_id
  ),
  works as (
    select typology, count(*) filter (where phase in ('obra_activa', 'cierre', 'archivo')) as works
    from t group by typology
  ),
  surveys as (
    select t.typology, count(*) as total, count(*) filter (where r.result = 'no_conforme') as failed
    from public.survey_requests r join t on t.id = r.project_id
    where r.status = 'realizada'
    group by t.typology
  ),
  sanctions as (
    select t.typology, count(*) as n
    from public.project_enforcement_actions e join t on t.id = e.project_id
    where e.infraction_code is not null and e.status <> 'cancelled'
    group by t.typology
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'typology', w.typology, 'works', w.works,
           'surveys', coalesce(s.total, 0), 'surveys_failed', coalesce(s.failed, 0),
           'sanctions', coalesce(x.n, 0)) order by w.typology), '[]'::jsonb)
    into v_typology
  from works w
  left join surveys s on s.typology = w.typology
  left join sanctions x on x.typology = w.typology;

  with pairs as (
    select c.decision as recommendation,
           extract(epoch from d.decided_at - c.decided_at) / 86400.0 as days
    from public.project_board_reviews c
    join lateral (
      select d.decided_at from public.project_board_reviews d
      where d.project_id = c.project_id and d.stage = 'directorio' and d.decided_at >= c.decided_at
      order by d.decided_at limit 1
    ) d on true
    where c.stage = 'comite' and c.decided_at is not null
  )
  select jsonb_build_object(
           'count', count(*),
           'median_days', round(percentile_cont(0.5) within group (order by days)::numeric, 1),
           'p75_days', round(percentile_cont(0.75) within group (order by days)::numeric, 1),
           'buckets', jsonb_build_array(
             jsonb_build_object('label', 'Hasta 7 días', 'count', count(*) filter (where days <= 7)),
             jsonb_build_object('label', '8 a 14', 'count', count(*) filter (where days > 7 and days <= 14)),
             jsonb_build_object('label', '15 a 21', 'count', count(*) filter (where days > 14 and days <= 21)),
             jsonb_build_object('label', '22 a 28', 'count', count(*) filter (where days > 21 and days <= 28)),
             jsonb_build_object('label', 'Más de 28', 'count', count(*) filter (where days > 28))),
           'by_recommendation', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'recommendation', r.recommendation, 'count', r.n, 'median_days', r.median)
                    order by r.recommendation)
             from (select recommendation, count(*) as n,
                          round(percentile_cont(0.5) within group (order by days)::numeric, 1) as median
                   from pairs group by recommendation) r), '[]'::jsonb))
    into v_board
  from pairs;

  return jsonb_build_object(
    'sanctions_by_section', v_sanctions,
    'compliance_by_typology', v_typology,
    'committee_to_board', v_board
  );
end;
$$;

revoke all on function app.normative_analytics() from public;
grant execute on function app.normative_analytics() to cde_app;
