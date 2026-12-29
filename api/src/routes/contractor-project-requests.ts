import type {
  ContractorProjectRequest,
  ContractorProjectRequestResponse,
  ContractorProjectRequestsResponse,
} from "@cde/shared";
import {
  CONTRACTOR_PROJECT_REQUEST_STATUSES,
  CONTRACTOR_PROJECT_REVIEW_DECISIONS,
  CONTRACTOR_PROJECT_REVIEW_DEPARTMENTS,
  PROJECT_TYPES,
} from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { decodeCursor, keysetParams, pageQuerySchema, toPage } from "../lib/pagination.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams, optionalText, requiredText } from "../lib/validation.js";

// Solicitud de proyecto iniciada por el contratista (migracion 0020). Revision doble:
// Legal (propietario y titularidad) + Control de Obras (contratista y alcance). Con ambas
// aprobaciones la BD abre el expediente sobre el activo existente.

const SELECT_SQL = `
  select r.*,
         r.created_at::text as cursor_key,
         pf.display_name as requested_by_name,
         pr.project_code
  from public.contractor_project_requests r
  left join public.profiles pf on pf.id = r.requested_by
  left join public.projects pr on pr.id = r.project_id
`;

const LIST_SQL = `${SELECT_SQL}
  where ($1::text is null or r.status = $1)
    and ($2::text is null or (r.created_at, r.id) < ($2::text::timestamptz, $3::uuid))
  order by r.created_at desc, r.id desc
  limit $4
`;

const ONE_SQL = `${SELECT_SQL} where r.id = $1`;

const listQuery = pageQuerySchema.extend({
  status: z.enum(CONTRACTOR_PROJECT_REQUEST_STATUSES).optional(),
});

const createSchema = z.object({
  propertyReference: requiredText(60),
  projectTitle: requiredText(200),
  projectType: z.enum(PROJECT_TYPES),
  ownerName: requiredText(200),
  ownerEmail: z.email().max(254),
  architectEmail: z.email().max(254).nullable().optional(),
  companyName: requiredText(200),
  companyPhone: optionalText(40),
  workItems: requiredText(8000),
  estimatedDuration: requiredText(120),
});

const reviewSchema = z.object({
  department: z.enum(CONTRACTOR_PROJECT_REVIEW_DEPARTMENTS),
  decision: z.enum(CONTRACTOR_PROJECT_REVIEW_DECISIONS),
  note: optionalText(4000),
});

type Row = ContractorProjectRequest & { cursor_key: string };

async function loadOne(db: PoolClient, id: string): Promise<ContractorProjectRequest> {
  const result = await db.query<Row>(ONE_SQL, [id]);
  const row = result.rows[0];
  if (!row) throw new HttpError(404, "La solicitud no existe o no es visible");
  const { cursor_key, ...request } = row;
  void cursor_key;
  return request;
}

export async function contractorProjectRequestRoutes(app: FastifyInstance) {
  app.get(
    "/api/contractor-project-requests",
    async (request): Promise<ContractorProjectRequestsResponse> => {
      const userId = requireUser(request);
      const { limit, cursor, status } = listQuery.parse(request.query);
      const rows = await withUser(userId, async (db) => {
        const result = await db.query<Row>(LIST_SQL, [
          status ?? null,
          ...keysetParams(decodeCursor(cursor), limit),
        ]);
        return result.rows;
      });
      const page = toPage(rows, limit);
      return { requests: page.items, nextCursor: page.nextCursor };
    },
  );

  app.get(
    "/api/contractor-project-requests/:id",
    async (request): Promise<ContractorProjectRequestResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      return { request: await withUser(userId, (db) => loadOne(db, id)) };
    },
  );

  app.post(
    "/api/contractor-project-requests",
    async (request, reply): Promise<ContractorProjectRequestResponse> => {
      const userId = requireUser(request);
      const input = createSchema.parse(request.body);
      const created = await withUser(userId, async (db) => {
        const result = await db.query<{ id: string }>(
          "select id from app.create_contractor_project_request($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
          [
            input.propertyReference,
            input.projectTitle,
            input.projectType,
            input.ownerName,
            input.ownerEmail,
            input.architectEmail ?? null,
            input.companyName,
            input.companyPhone ?? null,
            input.workItems,
            input.estimatedDuration,
          ],
        );
        return loadOne(db, result.rows[0]?.id as string);
      });
      reply.code(201);
      return { request: created };
    },
  );

  app.post(
    "/api/contractor-project-requests/:id/review",
    async (request): Promise<ContractorProjectRequestResponse> => {
      const userId = requireUser(request);
      const { id } = idParams.parse(request.params);
      const input = reviewSchema.parse(request.body);
      const reviewed = await withUser(userId, async (db) => {
        await db.query("select 1 from app.review_contractor_project_request($1, $2, $3, $4)", [
          id,
          input.department,
          input.decision,
          input.note ?? null,
        ]);
        return loadOne(db, id);
      });
      return { request: reviewed };
    },
  );
}
