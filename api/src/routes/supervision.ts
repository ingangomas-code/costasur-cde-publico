import type {
  ProjectSupervisionResponse,
  ProjectWorkRecord,
  DepartmentLoad,
  PersonLoad,
  PhaseLoad,
  SupervisionResponse,
  WorkItem,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Panel de Administración General: el trabajo de los departamentos (revisión de Arquitectura y
// disciplinas, inspecciones de Control de Obras y Mensura), con atrasos y responsables. Las
// funciones app.department_* exigen Administración General (403 al resto, Gobernanza incluida).

const DEPARTMENTS_SQL = `
  select slug, name from public.departments
  where slug in ('arquitectura', 'legal', 'electrica', 'hidrosanitaria', 'paisajismo',
                 'mensura', 'control_obras')
  order by array_position(array['arquitectura', 'legal', 'electrica', 'hidrosanitaria',
                                'paisajismo', 'mensura', 'control_obras'], slug)
`;

const PHASES_SQL = `
  select phase, count(*)::int as projects
  from public.projects
  where phase not in ('archivo')
  group by phase
`;

const PHASE_ORDER = [
  "autorizacion_inicial",
  "anteproyecto",
  "revision_tecnica",
  "directorio",
  "planos_tecnicos",
  "inicio_obra",
  "obra_activa",
  "cierre",
] as const;

export async function supervisionRoutes(app: FastifyInstance) {
  app.get("/api/admin/supervision", async (request): Promise<SupervisionResponse> => {
    const userId = requireUser(request);
    return withUser(userId, async (db) => {
      const items = (await db.query<WorkItem>("select * from app.department_workload()")).rows;
      const throughput = (
        await db.query<{ department_slug: string; done: number; avg_business_days: string | null }>(
          "select * from app.department_throughput(30)",
        )
      ).rows;
      const departments = (await db.query<{ slug: string; name: string }>(DEPARTMENTS_SQL)).rows;
      const phaseRows = (await db.query<{ phase: string; projects: number }>(PHASES_SQL)).rows;

      const byDepartment: DepartmentLoad[] = departments.map((d) => {
        const mine = items.filter((i) => i.department_slug === d.slug);
        const done = throughput.find((t) => t.department_slug === d.slug);
        return {
          slug: d.slug,
          name: d.name,
          pending: mine.length,
          overdue: mine.filter((i) => i.overdue).length,
          done30: done?.done ?? 0,
          avgResponseDays: done?.avg_business_days ? Number(done.avg_business_days) : null,
        };
      });

      const people = new Map<string, PersonLoad>();
      for (const item of items) {
        const key = item.responsible_id ?? `sin-asignar-${item.department_slug}`;
        const person = people.get(key) ?? {
          id: item.responsible_id,
          name: item.responsible_name ?? "Sin responsable asignado",
          department: item.department_name,
          pending: 0,
          overdue: 0,
          oldestDays: 0,
        };
        person.pending += 1;
        if (item.overdue) person.overdue += 1;
        person.oldestDays = Math.max(person.oldestDays, item.business_days);
        people.set(key, person);
      }

      const overdueProjects = new Set(items.filter((i) => i.overdue).map((i) => i.project_id));
      const phases: PhaseLoad[] = PHASE_ORDER.flatMap((phase) => {
        const row = phaseRows.find((r) => r.phase === phase);
        if (!row) return [];
        const withOverdue = new Set(
          items
            .filter((i) => i.project_phase === phase && overdueProjects.has(i.project_id))
            .map((i) => i.project_id),
        ).size;
        return [{ phase, projects: row.projects, withOverdue }];
      });

      return {
        generatedAt: new Date().toISOString(),
        totals: {
          activeProjects: phaseRows.reduce((total, r) => total + r.projects, 0),
          pending: items.length,
          overdue: items.filter((i) => i.overdue).length,
          inspectionsPending: items.filter((i) => i.kind === "inspeccion").length,
        },
        departments: byDepartment,
        people: [...people.values()].sort(
          (a, b) => b.overdue - a.overdue || b.pending - a.pending || a.name.localeCompare(b.name),
        ),
        phases,
        // Todos los trabajos atrasados, del que más espera al que menos (la pantalla pagina).
        items: items.filter((i) => i.overdue).sort((a, b) => b.business_days - a.business_days),
      };
    });
  });

  // Un expediente visto por Administración: el trabajo de los departamentos sobre él.
  app.get(
    "/api/admin/supervision/proyectos/:id",
    async (request): Promise<ProjectSupervisionResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return withUser(userId, async (db) => {
        // La función exige Administración General (403 al resto).
        const pending = (
          await db.query<WorkItem>(
            "select * from app.department_workload() where project_id = $1",
            [id],
          )
        ).rows;
        const project = (await db.query<ProjectSupervisionResponse["project"]>(PROJECT_SQL, [id]))
          .rows[0];
        if (!project) throw new HttpError(404, "El expediente no existe");
        const responsibles = (
          await db.query<{ department_name: string; reviewer_name: string }>(RESPONSIBLES_SQL, [id])
        ).rows;
        const history = (await db.query<ProjectWorkRecord>(HISTORY_SQL, [id])).rows;
        return { project, responsibles, pending, history };
      });
    },
  );
}

const PROJECT_SQL = `
  select pr.id, pr.project_code, pr.title, pr.project_type, pr.procedure_track, pr.phase,
         pr.norm_version, p.property_code, p.sector
  from public.projects pr join public.properties p on p.id = pr.property_id
  where pr.id = $1
`;

const RESPONSIBLES_SQL = `
  select d.name as department_name, pf.display_name as reviewer_name
  from public.project_reviewers r
  join public.departments d on d.id = r.department_id
  join public.profiles pf on pf.id = r.reviewer_id
  where r.project_id = $1 and r.status = 'active'
  order by d.name
`;

const HISTORY_SQL = `
  select * from (
    select 'revision'::text as kind, dep.name as department_name,
           format('Dictamen de «%s»', d.title) as title, pf.display_name as responsible_name,
           r.created_at as at, r.decision as result, r.comment as detail
    from public.reviews r
    join public.document_versions dv on dv.id = r.document_version_id
    join public.documents d on d.id = dv.document_id
    left join public.departments dep on dep.id = r.department_id
    left join public.profiles pf on pf.id = r.reviewer_id
    where d.project_id = $1
    union all
    select 'inspeccion', dep.name, format('Inspección %s', replace(i.inspection_type, '_', ' ')),
           pf.display_name, i.completed_at, 'realizada', i.findings
    from public.inspections i
    join public.departments dep on dep.slug = case i.inspection_type
      when 'topografica' then 'mensura' when 'seguridad' then 'seguridad' else 'control_obras' end
    left join public.profiles pf on pf.id = i.inspector_id
    where i.project_id = $1 and i.status = 'completed'
  ) h
  order by at desc nulls last
  limit 50
`;
