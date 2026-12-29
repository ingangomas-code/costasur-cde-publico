import type { Inspection, InspectionResponse, InspectionsResponse } from "@cde/shared";
import { INSPECTION_STATUSES, INSPECTION_TYPES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { assertInternalAccess, assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { requireUser } from "../lib/request.js";
import { idParams, isoDateTime, nonEmptyPatch, optionalText } from "../lib/validation.js";

// Inspecciones: Control de Obras programa (app.schedule_inspection) y actualiza o
// completa con hallazgos (app.update_inspection). Lectura interna con RLS.

const LIST_SQL = `
  select i.*, i.created_at::text as cursor_key, pf.display_name as inspector_name
  from public.inspections i
  left join public.profiles pf on pf.id = i.inspector_id
  where i.project_id = $1
    and ($2::text is null or i.status = $2)
    and ($3::text is null or (i.created_at, i.id) < ($3::text::timestamptz, $4::uuid))
  order by i.created_at desc, i.id desc
  limit $5
`;

const listQuery = pageQuerySchema.extend({ status: z.enum(INSPECTION_STATUSES).optional() });

const createSchema = z.object({
  inspectionType: z.enum(INSPECTION_TYPES),
  scheduledAt: isoDateTime.optional(),
  inspectorId: z.uuid().optional(),
  requestId: z.uuid().optional(),
});

const updateSchema = nonEmptyPatch(
  z.object({
    status: z.enum(INSPECTION_STATUSES).optional(),
    scheduledAt: isoDateTime.optional(),
    inspectorId: z.uuid().optional(),
    findings: optionalText(8000),
    reportDocumentId: z.uuid().optional(),
  }),
);

export async function inspectionRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/inspections", async (request): Promise<InspectionsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor, status } = listQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertInternalAccess(db, id);
      const result = await db.query<Inspection & { cursor_key: string }>(LIST_SQL, [
        id,
        status ?? null,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { inspections: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/projects/:id/inspections", async (request, reply): Promise<InspectionResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = createSchema.parse(request.body);
    const inspection = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<Inspection>(
        "select * from app.schedule_inspection($1, $2, $3, $4, $5)",
        [
          id,
          input.inspectionType,
          input.scheduledAt ?? null,
          input.inspectorId ?? null,
          input.requestId ?? null,
        ],
      );
      return result.rows[0] as Inspection;
    });
    reply.code(201);
    return { inspection };
  });

  app.patch("/api/inspections/:id", async (request): Promise<InspectionResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = updateSchema.parse(request.body);
    const inspection = await withUser(userId, async (db) => {
      const result = await db.query<Inspection>(
        "select * from app.update_inspection($1, $2, $3, $4, $5, $6)",
        [
          id,
          input.status ?? null,
          input.scheduledAt ?? null,
          input.inspectorId ?? null,
          input.findings ?? null,
          input.reportDocumentId ?? null,
        ],
      );
      return result.rows[0] as Inspection;
    });
    return { inspection };
  });
}
