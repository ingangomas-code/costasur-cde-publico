import type { ProjectSlots } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";

// Espacios documentales (migración 0086). Las reglas viven en las funciones app.*; la carga de
// un archivo en un espacio está en documents.ts (necesita multipart).

const stage = z.enum(["anteproyecto", "planos_tecnicos"]);
const sheetParams = z.object({
  id: z.uuid(),
  stage,
  sheet: z
    .string()
    .regex(/^[a-z0-9_]+$/)
    .max(60),
});
const stageParams = z.object({ id: z.uuid(), stage });
const reasonBody = z.object({ reason: z.string().trim().max(500).nullish() });
const levelBody = z.object({ label: z.string().trim().min(1).max(60) });

export async function slotRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/slots", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(
      userId,
      async (db) =>
        (await db.query<{ s: ProjectSlots }>("select app.project_slots($1) as s", [id])).rows[0]!.s,
    );
  });

  // «No aplica» de un espacio condicional (quien tramita, con el motivo).
  app.post("/api/projects/:id/slots/:stage/:sheet/no-aplica", async (request) => {
    const userId = requireUser(request);
    const params = sheetParams.parse(request.params);
    const { reason } = reasonBody.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      const waiver = (
        await db.query("select to_jsonb(w) as w from app.waive_slot($1, $2, $3, $4) w", [
          params.id,
          params.stage,
          params.sheet,
          reason ?? null,
        ])
      ).rows[0]!.w as Record<string, unknown>;
      return { waiver };
    });
  });

  // Deshacer el «no aplica» (quien tramita, o Arquitectura con el motivo).
  app.post("/api/projects/:id/slots/:stage/:sheet/aplica", async (request) => {
    const userId = requireUser(request);
    const params = sheetParams.parse(request.params);
    const { reason } = reasonBody.parse(request.body ?? {});
    return withUser(userId, async (db) => {
      await db.query("select app.revoke_slot_waiver($1, $2, $3, $4)", [
        params.id,
        params.stage,
        params.sheet,
        reason ?? null,
      ]);
      return { ok: true };
    });
  });

  // «Añadir otro nivel»: un espacio más con su PDF y su DWG.
  app.post("/api/projects/:id/slots/:stage/niveles", async (request, reply) => {
    const userId = requireUser(request);
    const params = stageParams.parse(request.params);
    const { label } = levelBody.parse(request.body ?? {});
    const level = await withUser(
      userId,
      async (db) =>
        (
          await db.query("select to_jsonb(i) as i from app.add_slot_level($1, $2, $3) i", [
            params.id,
            params.stage,
            label,
          ])
        ).rows[0]!.i as Record<string, unknown>,
    );
    reply.code(201);
    return { level };
  });

  // Quitar un nivel añadido mientras está vacío.
  app.post("/api/slot-levels/:id/quitar", async (request) => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    return withUser(userId, async (db) => {
      await db.query("select app.remove_slot_level($1)", [id]);
      return { ok: true };
    });
  });
}
