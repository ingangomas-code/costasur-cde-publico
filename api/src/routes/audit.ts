import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../lib/request.js";
import {
  assertGovernor,
  decodeCursor,
  items,
  pageFields,
  paginate,
  run,
} from "./docs-gov-helpers.js";

const auditQuery = z.object({
  entityType: z
    .string()
    .regex(/^[a-z_]{1,64}$/)
    .optional(),
  entityId: z.uuid().optional(),
  projectId: z.uuid().optional(),
  actorId: z.uuid().optional(),
  ...pageFields,
});

// Auditoría append-only (la escriben los triggers). Solo Gobernanza y Administración.
export async function auditRoutes(app: FastifyInstance) {
  app.get("/api/audit", async (request) => {
    const userId = requireUser(request);
    const query = auditQuery.parse(request.query);
    const cursor = decodeCursor(query.cursor);
    const rows = await run(userId, async (db) => {
      await assertGovernor(db);
      return items<{ id: string; created_at: string }>(
        db,
        `select to_jsonb(e) || jsonb_build_object('actor_name', a.display_name) as item
         from public.audit_events e
         left join public.profiles a on a.id = e.actor_id
         where ($1::text is null or e.entity_type = $1)
           and ($2::uuid is null or e.entity_id = $2)
           and ($3::uuid is null or e.project_id = $3)
           and ($4::uuid is null or e.actor_id = $4)
           and ($5::timestamptz is null or (e.created_at, e.id) < ($5::timestamptz, $6::uuid))
         order by e.created_at desc, e.id desc
         limit $7`,
        [
          query.entityType ?? null,
          query.entityId ?? null,
          query.projectId ?? null,
          query.actorId ?? null,
          cursor?.k ?? null,
          cursor?.id ?? null,
          query.limit + 1,
        ],
      );
    });
    const page = paginate(rows, query.limit, (row) => row.created_at);
    return { events: page.items, nextCursor: page.nextCursor };
  });
}
