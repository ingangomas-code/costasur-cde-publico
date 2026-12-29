// Derivados del visor de planos y modelos (ADR 0014): estado y archivo de cada derivado.
import { RENDITION_KINDS, type RenditionKind, type RenditionsResponse } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";
import { idParams } from "../lib/validation.js";
import { RENDITION_FILES, ensureRenditions } from "../renditions/service.js";
import { storage } from "../storage/index.js";

const kindParams = z.object({ id: z.uuid(), kind: z.enum(RENDITION_KINDS) });

export async function renditionRoutes(app: FastifyInstance) {
  // Estado de la conversión; la pide (o la reintenta) si falta.
  app.get("/api/document-versions/:id/renditions", async (request): Promise<RenditionsResponse> => {
    const userId = requireUser(request);
    const { id } = idParams.parse(request.params);
    const result = await ensureRenditions(userId, id);
    if (!result) throw new HttpError(404, "La versión no existe");
    return result;
  });

  // El derivado listo (DXF, GLB o datos del modelo). Solo si RLS deja leer la versión.
  app.get("/api/document-versions/:id/renditions/:kind", async (request, reply) => {
    const userId = requireUser(request);
    const { id, kind } = kindParams.parse(request.params);
    const row = await withUser(userId, async (db) => {
      const { rows } = await db.query<{ storage_path: string; updated_at: string }>(
        `select storage_path, updated_at::text from public.document_renditions
          where version_id = $1 and kind = $2 and status = 'listo'`,
        [id, kind],
      );
      return rows[0] ?? null;
    });
    if (!row) throw new HttpError(404, "El archivo para el visor no está disponible");
    const info = await storage.stat(row.storage_path);
    if (!info) throw new HttpError(404, "El archivo para el visor no está disponible");
    const file = RENDITION_FILES[kind as RenditionKind];
    reply
      .header("Content-Type", file.mime)
      .header("Content-Length", String(info.size))
      .header("Cache-Control", "private, no-cache")
      .header("ETag", `"${id}-${kind}-${Date.parse(row.updated_at)}"`)
      .header("X-Content-Type-Options", "nosniff");
    return reply.send(storage.stream(row.storage_path));
  });
}
