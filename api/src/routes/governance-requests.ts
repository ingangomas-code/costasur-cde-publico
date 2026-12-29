import { GOVERNANCE_REQUEST_TYPES, ROLE_KEYS } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import {
  decodeCursor,
  idParam,
  item,
  items,
  pageFields,
  paginate,
  run,
} from "./docs-gov-helpers.js";

type Json = Record<string, unknown> & { id: string };

const STATUSES = ["submitted", "in_review", "approved", "rejected", "cancelled"] as const;

const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  type: z.enum(GOVERNANCE_REQUEST_TYPES).optional(),
  ...pageFields,
});

const createBody = z.object({
  requestType: z.enum(GOVERNANCE_REQUEST_TYPES),
  targetUserId: z.uuid().optional(),
  targetEmail: z.email().max(254).optional(),
  targetDisplayName: z.string().trim().min(1).max(160).optional(),
  targetRole: z.enum(ROLE_KEYS).optional(),
  departmentId: z.uuid().optional(),
  propertyId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  notes: z.string().trim().max(2000).optional(),
});

const resolveBody = z.object({
  status: z.enum(["in_review", "approved", "rejected"]),
  decisionNote: z.string().trim().max(2000).optional(),
});
const cancelBody = z.object({ note: z.string().trim().max(2000).optional() }).default({});

// Solicitud con nombres legibles (si RLS deja ver los perfiles y el activo).
const REQUEST_JSON = `
  to_jsonb(r) || jsonb_build_object(
    'requested_by_name', rb.display_name,
    'target_user_name', tu.display_name,
    'property_code', pr.property_code,
    'project_code', pj.project_code
  )`;
const REQUEST_JOINS = `
  left join public.profiles rb on rb.id = r.requested_by
  left join public.profiles tu on tu.id = r.target_user_id
  left join public.properties pr on pr.id = r.property_id
  left join public.projects pj on pj.id = r.project_id`;

function loadRequest(db: pg.PoolClient, id: string) {
  return item<Json>(
    db,
    `select ${REQUEST_JSON} as item from public.governance_requests r ${REQUEST_JOINS} where r.id = $1`,
    [id],
  );
}

// Solicitudes de gobernanza: alta de usuario, asignación de rol y transferencia de titularidad.
export async function governanceRequestRoutes(app: FastifyInstance) {
  app.get("/api/governance/requests", async (request) => {
    const userId = requireUser(request);
    const query = listQuery.parse(request.query);
    const cursor = decodeCursor(query.cursor);
    const rows = await run(userId, (db) =>
      items<Json & { created_at: string }>(
        db,
        `select ${REQUEST_JSON} as item
         from public.governance_requests r ${REQUEST_JOINS}
         where ($1::text is null or r.status = $1)
           and ($2::text is null or r.request_type = $2)
           and ($3::timestamptz is null or (r.created_at, r.id) < ($3::timestamptz, $4::uuid))
         order by r.created_at desc, r.id desc
         limit $5`,
        [
          query.status ?? null,
          query.type ?? null,
          cursor?.k ?? null,
          cursor?.id ?? null,
          query.limit + 1,
        ],
      ),
    );
    const page = paginate(rows, query.limit, (row) => row.created_at);
    return { requests: page.items, nextCursor: page.nextCursor };
  });

  app.get("/api/governance/requests/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const found = await run(userId, (db) => loadRequest(db, id));
    if (!found) throw new HttpError(404, "La solicitud no existe");
    return { request: found };
  });

  app.post("/api/governance/requests", async (request, reply) => {
    const userId = requireUser(request);
    const body = createBody.parse(request.body);
    const created = await run(userId, async (db) => {
      const { rows } = await db.query<{ id: string }>(
        `select id from app.create_governance_request($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          body.requestType,
          body.targetUserId ?? null,
          body.targetEmail ?? null,
          body.targetDisplayName ?? null,
          body.targetRole ?? null,
          body.departmentId ?? null,
          body.propertyId ?? null,
          body.projectId ?? null,
          body.notes ?? null,
        ],
      );
      return loadRequest(db, rows[0]!.id);
    });
    reply.code(201);
    return { request: created };
  });

  // SENSIBLE: aprobar ejecuta el cambio (crea el usuario, concede el rol o transfiere el activo).
  app.post("/api/governance/requests/:id/resolve", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = resolveBody.parse(request.body);
    const resolved = await run(userId, async (db) => {
      await db.query("select 1 from app.resolve_governance_request($1, $2, $3)", [
        id,
        body.status,
        body.decisionNote ?? null,
      ]);
      return loadRequest(db, id);
    });
    return { request: resolved };
  });

  app.post("/api/governance/requests/:id/cancel", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const body = cancelBody.parse(request.body ?? {});
    const cancelled = await run(userId, async (db) => {
      await db.query("select 1 from app.cancel_governance_request($1, $2)", [
        id,
        body.note ?? null,
      ]);
      return loadRequest(db, id);
    });
    return { request: cancelled };
  });
}
