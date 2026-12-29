import { MAJOR_TYPES, type ModificationState } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Modificaciones con obra iniciada y cambio a trámite mayor (R3.4, migración 0067). Las
// reglas viven en app.open_modification, app.reject_modification y app.escalate_to_major.

const reasonSchema = z.object({ reason: z.string().trim().min(1).max(2000) });
const noteSchema = z.object({ note: z.string().trim().min(1).max(1000) });
const escalateSchema = z.object({
  projectType: z.enum(MAJOR_TYPES),
  reason: z.string().trim().min(1).max(2000),
});

async function state(db: pg.PoolClient, projectId: string): Promise<ModificationState> {
  return (
    await db.query<{ s: ModificationState }>("select app.modification_status($1) as s", [projectId])
  ).rows[0]!.s;
}

async function onModification(db: pg.PoolClient, sql: string, params: unknown[]) {
  const projectId = (await db.query<{ project_id: string }>(sql, params)).rows[0]!.project_id;
  return state(db, projectId);
}

export async function modificationRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/modificaciones", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) => state(db, id));
  });

  // Un botón y un motivo: abre la revisión de Planificación sin detener la obra.
  app.post("/api/projects/:id/modificaciones", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { reason } = reasonSchema.parse(request.body);
    const result = await withUser(userId, (db) =>
      onModification(db, "select project_id from app.open_modification($1, $2)", [id, reason]),
    );
    return reply.code(201).send(result);
  });

  app.post("/api/modificaciones/:id/retirar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, (db) =>
      onModification(db, "select project_id from app.withdraw_modification($1)", [id]),
    );
  });

  app.post("/api/modificaciones/:id/rechazar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const { note } = noteSchema.parse(request.body);
    return withUser(userId, (db) =>
      onModification(db, "select project_id from app.reject_modification($1, $2)", [id, note]),
    );
  });

  // Mantenimiento → trámite mayor (vuelve a anteproyecto).
  app.post("/api/projects/:id/tramite-mayor", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const input = escalateSchema.parse(request.body);
    return withUser(userId, async (db) => {
      const project = (
        await db.query<{ id: string; phase: string; project_type: string }>(
          "select id, phase, project_type from app.escalate_to_major($1, $2, $3)",
          [id, input.projectType, input.reason],
        )
      ).rows[0]!;
      return { project };
    });
  });
}
