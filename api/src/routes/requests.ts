import type {
  ContractorRequest,
  ContractorRequestInboxItem,
  ContractorRequestInboxResponse,
  ContractorRequestResponse,
  ContractorRequestsResponse,
} from "@cde/shared";
import {
  CONTRACTOR_REQUEST_STATUSES,
  CONTRACTOR_REQUEST_TYPES,
  RESOLVE_REQUEST_STATUSES,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { requestDates } from "../lib/sql.js";
import { assertInternalAccess, assertProjectVisible } from "../lib/access.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams, isoDate, optionalText } from "../lib/validation.js";

// Solicitudes del contratista autorizado (inicio de obra, inspecciones, vaciados...).
// Alta: app.create_contractor_request. Resolucion: app.resolve_contractor_request (Control).

const PROJECT_REQUESTS_SQL = `
  select r.*, ${requestDates("r")}, r.created_at::text as cursor_key, pf.display_name as requested_by_name
  from public.contractor_requests r
  left join public.profiles pf on pf.id = r.requested_by
  where r.project_id = $1
    and ($2::text is null or r.status = $2)
    and ($3::text is null or (r.created_at, r.id) < ($3::text::timestamptz, $4::uuid))
  order by r.created_at desc, r.id desc
  limit $5
`;

const INBOX_SQL = `
  select r.*,
         ${requestDates("r")},
         r.created_at::text as cursor_key,
         pf.display_name as requested_by_name,
         pr.project_code,
         pr.title as project_title,
         pr.phase as project_phase
  from public.contractor_requests r
  join public.projects pr on pr.id = r.project_id
  left join public.profiles pf on pf.id = r.requested_by
  where ($1::text is null or r.status = $1)
    and ($2::uuid is null or r.project_id = $2)
    and ($3::text is null or (r.created_at, r.id) < ($3::text::timestamptz, $4::uuid))
  order by r.created_at desc, r.id desc
  limit $5
`;

const listQuery = pageQuerySchema.extend({
  status: z.enum(CONTRACTOR_REQUEST_STATUSES).optional(),
});
const inboxQuery = listQuery.extend({ projectId: z.uuid().optional() });

const createSchema = z.object({
  requestType: z.enum(CONTRACTOR_REQUEST_TYPES),
  requestedDate: isoDate.optional(),
  description: optionalText(4000),
});

const resolveSchema = z.object({
  status: z.enum(RESOLVE_REQUEST_STATUSES),
  comment: optionalText(4000),
});

export async function requestRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/requests", async (request): Promise<ContractorRequestsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { limit, cursor, status } = listQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      await assertInternalAccess(db, id);
      const result = await db.query<ContractorRequest & { cursor_key: string }>(
        PROJECT_REQUESTS_SQL,
        [id, status ?? null, ...keysetParams(decodeCursor(cursor), limit)],
      );
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { requests: page.items, nextCursor: page.nextCursor };
  });

  app.post(
    "/api/projects/:id/requests",
    async (request, reply): Promise<ContractorRequestResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      const input = createSchema.parse(request.body);
      const created = await withUser(userId, async (db) => {
        await assertProjectVisible(db, id);
        const result = await db.query<ContractorRequest>(
          `select r.*, ${requestDates("r")} from app.create_contractor_request($1, $2, $3, $4) r`,
          [id, input.requestType, input.requestedDate ?? null, input.description ?? null],
        );
        return result.rows[0] as ContractorRequest;
      });
      reply.code(201);
      return { request: created };
    },
  );

  // Bandeja de Control de Obras: todas las solicitudes de sus expedientes (RLS).
  app.get("/api/requests", async (request): Promise<ContractorRequestInboxResponse> => {
    const userId = requireUser(request);
    const { limit, cursor, status, projectId } = inboxQuery.parse(request.query);
    const rows = await withUser(userId, async (db) => {
      const access = await db.query<{ ok: boolean }>(
        "select app.is_admin() or app.has_role('control_obras') as ok",
      );
      if (!access.rows[0]?.ok) {
        throw new HttpError(403, "La bandeja de solicitudes es de Control de Obras");
      }
      const result = await db.query<ContractorRequestInboxItem & { cursor_key: string }>(
        INBOX_SQL,
        [status ?? null, projectId ?? null, ...keysetParams(decodeCursor(cursor), limit)],
      );
      return result.rows;
    });
    const page = toPage(rows, limit);
    return { requests: page.items, nextCursor: page.nextCursor };
  });

  app.post("/api/requests/:id/resolve", async (request): Promise<ContractorRequestResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = resolveSchema.parse(request.body);
    const resolved = await withUser(userId, async (db) => {
      const result = await db.query<ContractorRequest>(
        `select r.*, ${requestDates("r")} from app.resolve_contractor_request($1, $2, $3) r`,
        [id, input.status, input.comment ?? null],
      );
      return result.rows[0] as ContractorRequest;
    });
    return { request: resolved };
  });
}
