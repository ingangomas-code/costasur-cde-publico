import type { Incident, IncidentResponse, IncidentsResponse } from "@cde/shared";
import { INCIDENT_SEVERITIES, INCIDENT_STATUSES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { assertInternalAccess, assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { requireUser } from "../lib/request.js";
import { idParams, nonEmptyPatch, optionalText, requiredText } from "../lib/validation.js";

// Incidencias: cualquier miembro interno reporta (app.report_incident); Control de Obras
// gestiona estado, severidad, asignacion y resolucion (app.update_incident).

const LIST_SQL = `
  select i.*,
         i.created_at::text as cursor_key,
         rp.display_name as reporter_name,
         asg.display_name as assigned_to_name
  from public.incidents i
  left join public.profiles rp on rp.id = i.reporter_id
  left join public.profiles asg on asg.id = i.assigned_to
  where i.project_id = $1
    and ($2::text is null or i.status = $2)
    and ($3::text is null or i.severity = $3)
    and ($4::text is null or (i.created_at, i.id) < ($4::text::timestamptz, $5::uuid))
  order by i.created_at desc, i.id desc
  limit $6
`;

const listQuery = pageQuerySchema.extend({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
});

const createSchema = z.object({
  severity: z.enum(INCIDENT_SEVERITIES).default("medium"),
  title: requiredText(200),
  description: requiredText(8000),
});

const updateSchema = nonEmptyPatch(
  z.object({
    status: z.enum(INCIDENT_STATUSES).optional(),
    severity: z.enum(INCIDENT_SEVERITIES).optional(),
    assignedTo: z.uuid().optional(),
    resolution: optionalText(8000),
  }),
);

export async function incidentRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/incidents", async (request): Promise<IncidentsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor, status, severity } = listQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertInternalAccess(db, id);
      const result = await db.query<Incident & { cursor_key: string }>(LIST_SQL, [
        id,
        status ?? null,
        severity ?? null,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { incidents: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/projects/:id/incidents", async (request, reply): Promise<IncidentResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = createSchema.parse(request.body);
    const incident = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<Incident>("select * from app.report_incident($1, $2, $3, $4)", [
        id,
        input.severity,
        input.title,
        input.description,
      ]);
      return result.rows[0] as Incident;
    });
    reply.code(201);
    return { incident };
  });

  app.patch("/api/incidents/:id", async (request): Promise<IncidentResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = updateSchema.parse(request.body);
    const incident = await withUser(userId, async (db) => {
      const result = await db.query<Incident>(
        "select * from app.update_incident($1, $2, $3, $4, $5)",
        [
          id,
          input.status ?? null,
          input.severity ?? null,
          input.assignedTo ?? null,
          input.resolution ?? null,
        ],
      );
      return result.rows[0] as Incident;
    });
    return { incident };
  });
}
