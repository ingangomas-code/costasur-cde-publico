import { randomUUID } from "node:crypto";
import multipart from "@fastify/multipart";
import { DOCUMENT_CATEGORIES } from "@cde/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import type pg from "pg";
import { z } from "zod";
import { HttpError, requireUser } from "../lib/request.js";
import { renditionPlan, startRenditions } from "../renditions/service.js";
import {
  commitUpload,
  contentDisposition,
  discardUpload,
  maxUploadBytes,
  parseRange,
  receiveMultipart,
  storage,
  storageKey,
  type ReceivedFile,
} from "../storage/index.js";
import {
  assertVisible,
  decodeCursor,
  formBoolean,
  idParam,
  item,
  items,
  pageFields,
  paginate,
  publicVersion,
  run,
} from "./docs-gov-helpers.js";

type Json = Record<string, unknown>;
interface RegisterResult {
  document: Json;
  version: Json;
}

const VERSION_JSON = "to_jsonb(v) - 'storage_path'";

const createFields = z.object({
  category: z.enum(DOCUMENT_CATEGORIES),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  visibleToOwner: formBoolean.optional(),
  submit: formBoolean.optional(),
  // [0084] Con varias modificaciones abiertas, a cuál va el plano (si no, a la más reciente).
  modificationId: z.uuid().optional(),
});
const versionFields = z.object({
  submit: formBoolean.optional(),
  modificationId: z.uuid().optional(),
});
// [0086] Carga en un espacio: la categoría y el título salen del espacio.
const slotFileParams = z.object({
  id: z.uuid(),
  key: z
    .string()
    .regex(/^[a-z0-9_]+$/)
    .max(60),
});
const slotFileFields = z.object({
  instanceId: z.uuid().optional(),
  submit: formBoolean.optional(),
  modificationId: z.uuid().optional(),
});
interface SlotTarget {
  document_id: string | null;
  category: string;
  title: string;
}

/** La carga queda vinculada a la modificación elegida (internal.open_modification la lee). */
async function chooseModification(db: pg.PoolClient, modificationId: string | undefined) {
  if (modificationId) {
    await db.query("select set_config('app.modification_id', $1, true)", [modificationId]);
  }
}

const listQuery = z.object({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  ...pageFields,
});
const fileQuery = z.object({ download: formBoolean.optional() });

/** Valida campos del formulario; si fallan, el temporal se descarta antes del 400. */
async function parseFields<S extends z.ZodType>(
  schema: S,
  fields: Record<string, string>,
  file: ReceivedFile | null,
): Promise<{ input: z.infer<S>; file: ReceivedFile }> {
  const parsed = schema.safeParse(fields);
  if (!parsed.success || !file) {
    await discardUpload(storage, file);
    if (!parsed.success) throw parsed.error;
    throw new HttpError(400, "Falta el archivo (campo «file»)");
  }
  return { input: parsed.data, file };
}

function uploadResponse(reply: FastifyReply, result: RegisterResult, userId?: string) {
  // DWG e IFC: la conversión para el visor empieza ya, fuera de la transacción (ADR 0014).
  const version = result.version as { id: string; mime_type: string };
  if (userId && renditionPlan(version.mime_type).length) {
    startRenditions(userId, version.id);
  }
  reply.code(201);
  return { document: result.document, version: publicVersion(result.version) };
}

export async function documentRoutes(app: FastifyInstance) {
  // multipart solo en este módulo (contexto encapsulado de Fastify).
  await app.register(multipart, {
    limits: { fileSize: maxUploadBytes, files: 1, fields: 10, fieldSize: 10_000, parts: 12 },
  });

  // Documentos visibles del expediente con su versión vigente.
  app.get("/api/projects/:id/documents", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const query = listQuery.parse(request.query);
    const cursor = decodeCursor(query.cursor);

    const rows = await run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.projects where id = $1",
        [id],
        "El expediente no existe",
      );
      return items<Json & { id: string; created_at: string }>(
        db,
        `select to_jsonb(d) || jsonb_build_object(
                  'current_version', case when v.id is null then null else ${VERSION_JSON} end
                ) as item
         from public.documents d
         left join public.document_versions v on v.id = d.current_version_id
         where d.project_id = $1
           and ($2::text is null or d.category = $2)
           and ($3::timestamptz is null or (d.created_at, d.id) < ($3::timestamptz, $4::uuid))
         order by d.created_at desc, d.id desc
         limit $5`,
        [id, query.category ?? null, cursor?.k ?? null, cursor?.id ?? null, query.limit + 1],
      );
    });
    const page = paginate(rows, query.limit, (row) => row.created_at);
    return { documents: page.items, nextCursor: page.nextCursor };
  });

  // Alta de documento con su versión 1.
  app.post("/api/projects/:id/documents", async (request, reply) => {
    const userId = requireUser(request);
    const { id: projectId } = idParam.parse(request.params);
    const received = await receiveMultipart(request, storage, maxUploadBytes);
    const { input, file } = await parseFields(createFields, received.fields, received.file);

    const documentId = randomUUID();
    const versionId = randomUUID();
    const key = storageKey(projectId, documentId, versionId, file.originalFilename);

    const result = await commitUpload(storage, file, (place) =>
      run(userId, async (db) => {
        await assertVisible(
          db,
          "select 1 from public.projects where id = $1",
          [projectId],
          "El expediente no existe",
        );
        await place(key);
        await chooseModification(db, input.modificationId);
        return (await item<RegisterResult>(
          db,
          `select app.register_document($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) as item`,
          [
            documentId,
            versionId,
            projectId,
            input.category,
            input.title,
            input.description ?? null,
            input.visibleToOwner ?? false,
            file.originalFilename,
            file.mimeType,
            file.size,
            file.sha256,
            key,
            input.submit ?? true,
          ],
        ))!;
      }),
    );
    return uploadResponse(reply, result, userId);
  });

  // [0086] Carga en un espacio: si el espacio ya tiene su documento, es una versión nueva; si
  // no, se registra con la categoría y el título del espacio. El formato lo valida la base.
  app.post("/api/projects/:id/slot-files/:key", async (request, reply) => {
    const userId = requireUser(request);
    const { id: projectId, key: slotKey } = slotFileParams.parse(request.params);
    const received = await receiveMultipart(request, storage, maxUploadBytes);
    const { input, file } = await parseFields(slotFileFields, received.fields, received.file);
    const versionId = randomUUID();

    const result = await commitUpload(storage, file, (place) =>
      run(userId, async (db) => {
        const target = (
          await db.query<{ t: SlotTarget }>("select app.slot_target($1, $2, $3) as t", [
            projectId,
            slotKey,
            input.instanceId ?? null,
          ])
        ).rows[0]!.t;
        await chooseModification(db, input.modificationId);
        if (target.document_id) {
          await place(storageKey(projectId, target.document_id, versionId, file.originalFilename));
          return (await item<RegisterResult>(
            db,
            "select app.add_document_version($1, $2, $3, $4, $5, $6, $7, $8) as item",
            [
              target.document_id,
              versionId,
              file.originalFilename,
              file.mimeType,
              file.size,
              file.sha256,
              storageKey(projectId, target.document_id, versionId, file.originalFilename),
              input.submit ?? true,
            ],
          ))!;
        }
        const documentId = randomUUID();
        const key = storageKey(projectId, documentId, versionId, file.originalFilename);
        await place(key);
        await db.query(
          "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
          [slotKey, input.instanceId ?? ""],
        );
        return (await item<RegisterResult>(
          db,
          `select app.register_document($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) as item`,
          [
            documentId,
            versionId,
            projectId,
            target.category,
            target.title,
            null,
            false,
            file.originalFilename,
            file.mimeType,
            file.size,
            file.sha256,
            key,
            input.submit ?? true,
          ],
        ))!;
      }),
    );
    return uploadResponse(reply, result, userId);
  });

  // Documento + historial completo de versiones.
  app.get("/api/documents/:id", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      const document = await item<Json>(
        db,
        "select to_jsonb(d) as item from public.documents d where d.id = $1",
        [id],
      );
      if (!document) throw new HttpError(404, "El documento no existe");
      const versions = await items<Json>(
        db,
        `select ${VERSION_JSON} as item from public.document_versions v
         where v.document_id = $1 order by v.version_number desc`,
        [id],
      );
      const sealable = (
        await db.query<{ sealable: boolean }>(
          `select app.can_seal_version(d.current_version_id) as sealable
             from public.documents d where d.id = $1`,
          [id],
        )
      ).rows[0]!.sealable;
      return { document, versions, sealable };
    });
  });

  // Nueva versión (v2, v3...) de un documento existente.
  app.post("/api/documents/:id/versions", async (request, reply) => {
    const userId = requireUser(request);
    const { id: documentId } = idParam.parse(request.params);
    const received = await receiveMultipart(request, storage, maxUploadBytes);
    const { input, file } = await parseFields(versionFields, received.fields, received.file);
    const versionId = randomUUID();

    const result = await commitUpload(storage, file, (place) =>
      run(userId, async (db) => {
        const { rows } = await db.query<{ project_id: string }>(
          "select project_id from public.documents where id = $1",
          [documentId],
        );
        const projectId = rows[0]?.project_id;
        if (!projectId) throw new HttpError(404, "El documento no existe");
        const key = storageKey(projectId, documentId, versionId, file.originalFilename);
        await place(key);
        await chooseModification(db, input.modificationId);
        return (await item<RegisterResult>(
          db,
          "select app.add_document_version($1, $2, $3, $4, $5, $6, $7, $8) as item",
          [
            documentId,
            versionId,
            file.originalFilename,
            file.mimeType,
            file.size,
            file.sha256,
            key,
            input.submit ?? true,
          ],
        ))!;
      }),
    );
    return uploadResponse(reply, result, userId);
  });

  // Borrador → sometido a revisión.
  app.post("/api/document-versions/:id/submit", async (request) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    return run(userId, async (db) => {
      await assertVisible(
        db,
        "select 1 from public.document_versions where id = $1",
        [id],
        "La versión no existe",
      );
      const version = await item<Json>(
        db,
        "select to_jsonb(v) as item from app.submit_document_version($1) v",
        [id],
      );
      return { version: publicVersion(version!) };
    });
  });

  // Descarga / visualización. Solo si RLS deja leer la versión; si no, 404 (no 403).
  app.get("/api/document-versions/:id/file", async (request, reply) => {
    const userId = requireUser(request);
    const { id } = idParam.parse(request.params);
    const { download } = fileQuery.parse(request.query);

    const meta = await run(userId, async (db) => {
      const { rows } = await db.query<{
        storage_path: string;
        original_filename: string;
        mime_type: string;
        checksum_sha256: string;
      }>(
        `select storage_path, original_filename, mime_type, checksum_sha256
         from public.document_versions where id = $1`,
        [id],
      );
      return rows[0] ?? null;
    });
    if (!meta) throw new HttpError(404, "La versión no existe");

    const info = await storage.stat(meta.storage_path);
    if (!info) {
      request.log.warn({ versionId: id }, "archivo de versión ausente en el almacén");
      throw new HttpError(404, "El archivo no está disponible");
    }

    reply
      .header("Accept-Ranges", "bytes")
      .header("Content-Type", meta.mime_type)
      .header(
        "Content-Disposition",
        contentDisposition(download ? "attachment" : "inline", meta.original_filename),
      )
      .header("ETag", `"${meta.checksum_sha256}"`)
      .header("Cache-Control", "private, no-cache")
      .header("X-Content-Type-Options", "nosniff");

    const range = parseRange(request.headers.range, info.size);
    if (range === "unsatisfiable") {
      return reply
        .code(416)
        .header("Content-Range", `bytes */${info.size}`)
        .header("Content-Disposition", null)
        .type("application/json; charset=utf-8")
        .send({ error: "Rango no satisfacible" });
    }
    if (range) {
      return reply
        .code(206)
        .header("Content-Range", `bytes ${range.start}-${range.end}/${info.size}`)
        .header("Content-Length", range.end - range.start + 1)
        .send(storage.stream(meta.storage_path, range));
    }
    return reply.header("Content-Length", info.size).send(storage.stream(meta.storage_path));
  });
}
