import { createHash } from "node:crypto";
import type { SealVerification } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { config } from "../config.js";
import { withUser } from "../db.js";
import { HttpError, requireUser } from "../lib/request.js";
import { SealError, sealPdf } from "../lib/seal-pdf.js";
import { contentDisposition, storage } from "../storage/index.js";
import { idParam } from "./docs-gov-helpers.js";

// Juego ejecutivo sellado con QR (R2.5, migración 0063). Las reglas (qué se sella y cuándo)
// viven en app.seal_document_version; la verificación pública en app.verify_seal.

const tokenParam = z.object({ token: z.string() });
const TOKEN = /^[0-9a-f]{32}$/;

async function readAll(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of storage.stream(key)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function sealRoutes(app: FastifyInstance) {
  // Descarga el plano vigente con el sello, la marca de simulación y el QR de verificación.
  app.get("/api/document-versions/:id/sellado", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const meta = await withUser(userId, async (db) => {
      const seal = (
        await db.query<{
          token: string;
          checksum_sha256: string;
          project_code: string;
          document_title: string;
          version_number: number;
        }>(
          `select token, checksum_sha256, project_code, document_title, version_number
             from app.seal_document_version($1)`,
          [id],
        )
      ).rows[0]!;
      const file = (
        await db.query<{ storage_path: string; original_filename: string }>(
          "select storage_path, original_filename from public.document_versions where id = $1",
          [id],
        )
      ).rows[0]!;
      return { ...seal, ...file };
    });

    if (!(await storage.stat(meta.storage_path))) {
      throw new HttpError(404, "El archivo no está disponible");
    }
    const bytes = await readAll(meta.storage_path);
    // Se sella exactamente lo aprobado: si el archivo no coincide con su huella, no se sella.
    if (createHash("sha256").update(bytes).digest("hex") !== meta.checksum_sha256) {
      request.log.warn({ versionId: id }, "huella del archivo distinta a la registrada");
      throw new HttpError(
        409,
        "El archivo no coincide con la huella registrada: no se puede sellar",
      );
    }

    let sealed: Uint8Array;
    try {
      sealed = await sealPdf(bytes, {
        verifyUrl: `${config.CDE_PUBLIC_URL.replace(/\/+$/, "")}/verificar/${meta.token}`,
        projectCode: meta.project_code,
        versionNumber: meta.version_number,
        checksum: meta.checksum_sha256,
      });
    } catch (error) {
      if (error instanceof SealError) throw new HttpError(409, error.message);
      throw error;
    }

    const name = meta.original_filename.replace(/\.pdf$/i, "");
    return reply
      .header("Content-Type", "application/pdf")
      .header("Content-Disposition", contentDisposition("attachment", `${name}_sellado.pdf`))
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(sealed));
  });

  // Verificación pública del QR (U7): sin sesión y sin datos personales.
  app.get("/api/verificar/:token", async (request): Promise<SealVerification> => {
    const { token } = tokenParam.parse(request.params);
    if (!TOKEN.test(token)) throw new HttpError(404, "El sello no existe");
    const result = await withUser(
      null,
      async (db) =>
        (
          await db.query<{ item: SealVerification | null }>("select app.verify_seal($1) as item", [
            token,
          ])
        ).rows[0]?.item ?? null,
    );
    if (!result) throw new HttpError(404, "El sello no existe");
    return result;
  });
}
