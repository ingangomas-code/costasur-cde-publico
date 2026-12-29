import type { License, LicenseResponse, LicensesResponse } from "@cde/shared";
import { LICENSE_STATUSES, LICENSE_TYPES } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { licenseDates } from "../lib/sql.js";
import { assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { requireUser } from "../lib/request.js";
import { idParams, isoDate, nonEmptyPatch } from "../lib/validation.js";

// Licencias de obra. Las ve todo miembro del expediente, propietario incluido
// (licenses_read); solo Control de Obras emite y gestiona (app.create/update_license).

const LIST_SQL = `
  select l.*, ${licenseDates("l")}, l.created_at::text as cursor_key, pf.display_name as issued_by_name
  from public.licenses l
  left join public.profiles pf on pf.id = l.issued_by
  where l.project_id = $1
    and ($2::text is null or l.status = $2)
    and ($3::text is null or (l.created_at, l.id) < ($3::text::timestamptz, $4::uuid))
  order by l.created_at desc, l.id desc
  limit $5
`;

const listQuery = pageQuerySchema.extend({ status: z.enum(LICENSE_STATUSES).optional() });

const createSchema = z.object({
  licenseType: z.enum(LICENSE_TYPES),
  licenseNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9/._-]{0,59}$/, "Número de licencia inválido"),
  status: z.enum(["draft", "issued"]).default("draft"),
  expiresAt: isoDate.optional(),
  documentId: z.uuid().optional(),
});

const updateSchema = nonEmptyPatch(
  z.object({
    status: z.enum(LICENSE_STATUSES).optional(),
    expiresAt: isoDate.optional(),
    documentId: z.uuid().optional(),
  }),
);

export async function licenseRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/licenses", async (request): Promise<LicensesResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor, status } = listQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<License & { cursor_key: string }>(LIST_SQL, [
        id,
        status ?? null,
        ...keysetParams(decodeCursor(cursor), limit),
      ]);
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { licenses: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/projects/:id/licenses", async (request, reply): Promise<LicenseResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = createSchema.parse(request.body);
    const license = await withUser(userId, async (db) => {
      await assertProjectVisible(db, id);
      const result = await db.query<License>(
        `select l.*, ${licenseDates("l")} from app.create_license($1, $2, $3, $4, $5, $6) l`,
        [
          id,
          input.licenseType,
          input.licenseNumber,
          input.status,
          input.expiresAt ?? null,
          input.documentId ?? null,
        ],
      );
      return result.rows[0] as License;
    });
    reply.code(201);
    return { license };
  });

  app.patch("/api/licenses/:id", async (request): Promise<LicenseResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = updateSchema.parse(request.body);
    const license = await withUser(userId, async (db) => {
      const result = await db.query<License>(
        `select l.*, ${licenseDates("l")} from app.update_license($1, $2, $3, $4) l`,
        [id, input.status ?? null, input.expiresAt ?? null, input.documentId ?? null],
      );
      return result.rows[0] as License;
    });
    return { license };
  });
}
