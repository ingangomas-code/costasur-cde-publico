import type {
  MetricsOverview,
  MetricsOverviewResponse,
  ProgressHistoryResponse,
  ProjectProgressSeries,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";

// Panel de metricas: conteos y avance FISICO medio, calculados con RLS (cada rol ve
// solo lo suyo). Nada financiero. El propietario no tiene panel: entra a Mis Propiedades.

const OWNER_ONLY_SQL = `
  select app.has_role('propietario')
     and not exists (
       select 1 from public.user_roles ur
       where ur.user_id = app.current_user_id() and ur.is_active and ur.role_key <> 'propietario'
     ) as owner_only
`;

const OVERVIEW_SQL = `
  with vp as materialized (
    select phase, operational_status, progress_percent from public.projects
  ),
  vprop as materialized (
    select property_type, build_status from public.properties
  )
  select jsonb_build_object(
    'properties', jsonb_build_object(
      'total', (select count(*) from vprop),
      'byType', coalesce((
        select jsonb_object_agg(property_type, n)
        from (select property_type, count(*) as n from vprop group by property_type) t
      ), '{}'::jsonb),
      'byBuildStatus', coalesce((
        select jsonb_object_agg(build_status, n)
        from (select build_status, count(*) as n from vprop group by build_status) t
      ), '{}'::jsonb)
    ),
    'projects', jsonb_build_object(
      'total', (select count(*) from vp),
      'byPhase', coalesce((
        select jsonb_object_agg(phase, n)
        from (select phase, count(*) as n from vp group by phase) t
      ), '{}'::jsonb),
      'byStatus', coalesce((
        select jsonb_object_agg(operational_status, n)
        from (select operational_status, count(*) as n from vp group by operational_status) t
      ), '{}'::jsonb)
    ),
    'works', jsonb_build_object(
      'active', (select count(*) from vp where phase = 'obra_activa'),
      'averagePhysicalProgress', (
        select round(avg(progress_percent), 1)::float8 from vp where phase = 'obra_activa')
    ),
    'incidents', jsonb_build_object(
      'open', (select count(*) from public.incidents where status in ('open', 'in_progress')),
      'critical', (
        select count(*) from public.incidents
        where status in ('open', 'in_progress') and severity = 'critical')
    ),
    'contractorRequests', jsonb_build_object(
      'pending', (
        select count(*) from public.contractor_requests where status in ('submitted', 'in_review'))
    ),
    'inspections', jsonb_build_object(
      'pending', (
        select count(*) from public.inspections
        where status in ('requested', 'scheduled', 'in_progress'))
    ),
    'contractorProjectRequests', jsonb_build_object(
      'pending', (
        select count(*) from public.contractor_project_requests
        where status in ('submitted', 'in_review'))
    )
  ) as overview
`;

// Curva de avance fisico por expediente desde la bitacora (con RLS: logbook_entries solo es
// visible para el equipo interno). Avance acumulado = maximo registrado hasta cada fecha.
const PROGRESS_HISTORY_SQL = `
  with entries as (
    select le.project_id, le.entry_date,
           max(le.progress_percent) over (
             partition by le.project_id order by le.entry_date
             rows between unbounded preceding and current row
           ) as progress
    from public.logbook_entries le
    where le.progress_percent is not null
  ),
  daily as (
    select project_id, entry_date, max(progress) as progress
    from entries group by project_id, entry_date
  ),
  ranked as (
    select p.id, p.project_code, p.title, p.phase, p.operational_status, p.updated_at
    from public.projects p
    where exists (select 1 from daily d where d.project_id = p.id)
    order by (p.phase = 'obra_activa') desc, p.updated_at desc
    limit $1
  )
  select r.id as "projectId", r.project_code as "projectCode", r.title, r.phase,
         r.operational_status as "operationalStatus",
         jsonb_agg(jsonb_build_object('date', d.entry_date::text, 'progress', d.progress::float8)
                   order by d.entry_date) as points
  from ranked r
  join daily d on d.project_id = r.id
  group by r.id, r.project_code, r.title, r.phase, r.operational_status, r.updated_at
  order by (r.phase = 'obra_activa') desc, r.updated_at desc
`;

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(20).default(8) });

export async function metricsRoutes(app: FastifyInstance) {
  app.get("/api/metrics/progress-history", async (request): Promise<ProgressHistoryResponse> => {
    const userId = requireUser(request);
    const { limit } = historyQuery.parse(request.query);
    const series = await withUser(userId, async (db) => {
      const gate = await db.query<{ owner_only: boolean }>(OWNER_ONLY_SQL);
      if (gate.rows[0]?.owner_only) {
        throw new HttpError(403, "El propietario no tiene panel de métricas: usa Mis Propiedades");
      }
      return (await db.query<ProjectProgressSeries>(PROGRESS_HISTORY_SQL, [limit])).rows;
    });
    return { series };
  });

  app.get("/api/metrics/overview", async (request): Promise<MetricsOverviewResponse> => {
    const userId = requireUser(request);
    const overview = await withUser(userId, async (db) => {
      const gate = await db.query<{ owner_only: boolean }>(OWNER_ONLY_SQL);
      if (gate.rows[0]?.owner_only) {
        throw new HttpError(403, "El propietario no tiene panel de métricas: usa Mis Propiedades");
      }
      const result = await db.query<{ overview: MetricsOverview }>(OVERVIEW_SQL);
      return result.rows[0]?.overview as MetricsOverview;
    });
    return { overview };
  });
}
