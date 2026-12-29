import type { EnforcementAction } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Sanciones con el catálogo de las 38 infracciones (R3.5, migración 0068, ADR 0011). El monto
// es de referencia, la reincidencia (×2) y el plazo (5 días hábiles) los calcula la BD. El
// listado del expediente sigue en GET /api/projects/:id/enforcement-actions.

const issueSchema = z.object({
  code: z.string().regex(/^M-\d+\.\d+-\d{2}$/),
  recipientId: z.uuid(),
  quantity: z.number().positive().max(100000).nullish(),
  note: z.string().trim().max(2000).nullish(),
  activityId: z.uuid().nullish(),
});
const settleSchema = z.object({ note: z.string().trim().max(1000).nullish() });

async function load(db: pg.PoolClient, id: string): Promise<EnforcementAction> {
  return (
    await db.query<{ item: EnforcementAction }>(
      `select to_jsonb(e) || jsonb_build_object('recipient_name', rp.display_name) as item
         from public.project_enforcement_actions e
         left join public.profiles rp on rp.id = e.recipient_id where e.id = $1`,
      [id],
    )
  ).rows[0]!.item;
}

export async function infractionRoutes(app: FastifyInstance) {
  app.post("/api/projects/:id/sanciones", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = issueSchema.parse(request.body);
    const action = await withUser(userId, async (db) => {
      const created = (
        await db.query<{ id: string }>(
          "select id from app.issue_infraction($1, $2, $3, $4, $5, $6)",
          [
            id,
            input.code,
            input.recipientId,
            input.quantity ?? null,
            input.note ?? null,
            input.activityId ?? null,
          ],
        )
      ).rows[0]!;
      return load(db, created.id);
    });
    return reply.code(201).send({ action });
  });

  app.post("/api/sanciones/:id/saldar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = settleSchema.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      await db.query("select app.settle_infraction($1, $2)", [id, note ?? null]);
      return { action: await load(db, id) };
    });
  });
}
