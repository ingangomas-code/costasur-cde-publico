import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";

// Qué falta para cerrar la etapa actual del expediente (anteproyecto o planos técnicos).
// Solo para el equipo interno: al propietario la BD le devuelve null y respondemos 404.
export async function stageRoutes(app: FastifyInstance) {
  app.get("/api/projects/:id/stage-missing", async (request) => {
    const userId = requireUser(request);
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const result = await withUser(
      userId,
      async (db) =>
        (
          await db.query<{ phase: string | null; missing: string[] | null }>(
            `select (select phase from public.projects where id = $1) as phase,
                  app.stage_missing($1) as missing`,
            [id],
          )
        ).rows[0],
    );
    if (!result?.phase || result.missing === null) {
      throw new HttpError(404, "El expediente no existe o no está disponible");
    }
    return { phase: result.phase, missing: result.missing, complete: result.missing.length === 0 };
  });
}
