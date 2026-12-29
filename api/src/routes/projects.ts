import type {
  MembershipRole,
  ProjectSubmittersResponse,
  Project,
  ProjectDetail,
  ProjectDetailResponse,
  ProjectListItem,
  ProjectResponse,
  ProjectsResponse,
} from "@cde/shared";
import { OPERATIONAL_STATUSES, PROJECT_PHASES, PROJECT_TYPES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { projectDates } from "../lib/sql.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams, requiredText } from "../lib/validation.js";

// Expedientes: lectura con RLS (projects_read) y alta por app.create_project.

const LIST_SQL = `
  select pr.*,
         ${projectDates("pr")},
         pr.created_at::text as cursor_key,
         case when p.id is null then null else jsonb_build_object(
           'id', p.id, 'property_code', p.property_code, 'name', p.name,
           'property_type', p.property_type, 'build_status', p.build_status
         ) end as property
  from public.projects pr
  left join public.properties p on p.id = pr.property_id
  where ($1::text is null or pr.phase = $1)
    and ($2::text is null or pr.operational_status = $2)
    and ($3::uuid is null or pr.property_id = $3)
    and ($4::text is null or (pr.created_at, pr.id) < ($4::text::timestamptz, $5::uuid))
  order by pr.created_at desc, pr.id desc
  limit $6
`;

// Detalle en una sola consulta: activo, miembros con nombre y conteos (todo bajo RLS).
const DETAIL_SQL = `
  select pr.*,
         ${projectDates("pr")},
         (
           select jsonb_build_object(
                    'id', p.id, 'property_code', p.property_code, 'name', p.name,
                    'property_type', p.property_type, 'build_status', p.build_status, 'address', p.address, 'sector', p.sector,
                    'owner_user_id', p.owner_user_id, 'status', p.status)
           from public.properties p
           where p.id = pr.property_id
         ) as property,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', pm.id, 'user_id', pm.user_id,
                    -- Administración General no ve datos personales del propietario (0072).
                    'display_name', case when app.hides_owner_data(pm.user_id) then 'Propietario'
                                         else pf.display_name end,
                    'email', case when app.hides_owner_data(pm.user_id) then null else pf.email end,
                    'membership_role', pm.membership_role,
                    'department_id', pm.department_id, 'department_slug', d.slug,
                    'department_name', d.name, 'status', pm.status, 'created_at', pm.created_at,
                    'can_submit', pm.can_submit
                  ) order by pm.created_at, pm.id)
           from public.project_members pm
           left join public.profiles pf on pf.id = pm.user_id
           left join public.departments d on d.id = pm.department_id
           where pm.project_id = pr.id and pm.status <> 'revoked'
         ), '[]'::jsonb) as members,
         jsonb_build_object(
           'documents', (select count(*) from public.documents x where x.project_id = pr.id),
           'reviews', (select count(*) from public.reviews x where x.project_id = pr.id),
           'pending_requests', (
             select count(*) from public.contractor_requests x
             where x.project_id = pr.id and x.status in ('submitted', 'in_review', 'scheduled')),
           'open_incidents', (
             select count(*) from public.incidents x
             where x.project_id = pr.id and x.status in ('open', 'in_progress')),
           'logbook_entries', (select count(*) from public.logbook_entries x where x.project_id = pr.id),
           'open_inspections', (
             select count(*) from public.inspections x
             where x.project_id = pr.id and x.status in ('requested', 'scheduled', 'in_progress')),
           'active_licenses', (
             select count(*) from public.licenses x where x.project_id = pr.id and x.status = 'issued')
         ) as summary
  from public.projects pr
  where pr.id = $1
`;

const listQuery = pageQuerySchema.extend({
  phase: z.enum(PROJECT_PHASES).optional(),
  status: z.enum(OPERATIONAL_STATUSES).optional(),
  propertyId: z.uuid().optional(),
});

const createSchema = z.object({
  propertyId: z.uuid(),
  title: requiredText(200),
  projectType: z.enum(PROJECT_TYPES),
  architectEmail: z.email().max(254),
  projectCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9-]{1,59}$/, "Código de expediente inválido")
    .optional(),
});

export async function projectRoutes(app: FastifyInstance) {
  app.get("/api/projects", async (request): Promise<ProjectsResponse> => {
    const userId = requireUser(request);
    const { limit, cursor, phase, status, propertyId } = listQuery.parse(request.query);
    const [key, id, take] = keysetParams(decodeCursor(cursor), limit);
    const rows = await withUser(userId, async (db) => {
      const result = await db.query<ProjectListItem & { cursor_key: string }>(LIST_SQL, [
        phase ?? null,
        status ?? null,
        propertyId ?? null,
        key,
        id,
        take,
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { projects: page.items, nextCursor: page.nextCursor };
  });

  app.get("/api/projects/:id", async (request): Promise<ProjectDetailResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const project = await withUser(userId, async (db) => {
      const result = await db.query<ProjectDetail>(DETAIL_SQL, [id]);
      return result.rows[0];
    });
    if (!project) throw new HttpError(404, "El expediente no existe o no es visible");
    return { project };
  });

  app.post("/api/projects", async (request, reply): Promise<ProjectResponse> => {
    const userId = requireUser(request);
    const input = createSchema.parse(request.body);
    const project = await withUser(userId, async (db) => {
      const result = await db
        .query<Project>(
          `select p.*, ${projectDates("p")} from app.create_project($1, $2, $3, $4, $5) p`,
          [
            input.propertyId,
            input.projectCode ?? null,
            input.title,
            input.projectType,
            input.architectEmail,
          ],
        )
        .catch((error: unknown) => {
          if ((error as { code?: string } | null)?.code === "23505") {
            throw new HttpError(409, "Ya existe un expediente con ese código");
          }
          throw error;
        });
      return result.rows[0] as Project;
    });
    reply.code(201);
    return { project };
  });

  // Tramitador (R1.4): el propietario designa a uno o dos miembros que someten.
  app.post(
    "/api/projects/:id/tramitadores",
    async (request): Promise<ProjectSubmittersResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      const input = submittersSchema.parse(request.body);
      const submitters = await withUser(userId, async (db) => {
        const result = await db.query<{ user_id: string; membership_role: MembershipRole }>(
          "select user_id, membership_role from app.set_project_submitters($1, $2::uuid[])",
          [id, input.userIds],
        );
        return result.rows;
      });
      return { submitters };
    },
  );

  // Desistir de un trámite antes del inicio de obra (0078): queda archivado con su motivo.
  app.post("/api/projects/:id/desistir", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { reason } = withdrawSchema.parse(request.body);
    await withUser(userId, (db) => db.query("select app.withdraw_project($1, $2)", [id, reason]));
    return { ok: true };
  });
}

const withdrawSchema = z.object({ reason: requiredText(1000) });

const submittersSchema = z.object({
  userIds: z
    .array(z.uuid())
    .min(1, "Indica al menos un tramitador")
    .max(2, "Máximo dos tramitadores"),
});
