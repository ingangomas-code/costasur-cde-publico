/*
 * Derivados de una versión para el visor (ADR 0014): qué hay que generar, la cola de trabajos
 * y el registro de su estado en document_renditions.
 *
 * - Se piden al subir una versión y, de forma perezosa, al abrirla en el visor: si el servidor
 *   se reinició a mitad de una conversión, abrir el documento la vuelve a encolar.
 * - Una conversión a la vez (son pesadas); nunca dentro de una transacción de la base.
 * - El original no se toca: los derivados van en su propia clave del almacén.
 */
import type { RenditionKind, RenditionView } from "@cde/shared";
import { withUser } from "../db.js";
import { storage, storageKey } from "../storage/index.js";
import { ConverterUnavailable, realConverters, type Converters } from "./convert.js";

let converters: Converters = realConverters;

/** Solo pruebas: conversores falsos (null vuelve a los reales). */
export function setConvertersForTests(fake: Converters | null) {
  converters = fake ?? realConverters;
}

/** Qué derivados necesita una versión según su tipo de archivo. */
export function renditionPlan(mimeType: string): RenditionKind[] {
  if (mimeType === "image/vnd.dwg") return ["dxf"];
  if (mimeType === "application/x-step") return ["glb", "bim"];
  return [];
}

export const RENDITION_FILES: Record<RenditionKind, { name: string; mime: string }> = {
  dxf: { name: "plano.dxf", mime: "image/vnd.dxf" },
  glb: { name: "modelo.glb", mime: "model/gltf-binary" },
  bim: { name: "elementos.json", mime: "application/json" },
};

/** Una conversión pendiente sin trabajo en curso durante este tiempo se vuelve a encolar. */
const STALE_MS = 2 * 60 * 1000;

interface VersionRow {
  id: string;
  document_id: string;
  project_id: string;
  storage_path: string;
  mime_type: string;
}

const inFlight = new Set<string>();
let chain: Promise<void> = Promise.resolve();

const starting = new Set<Promise<unknown>>();

/** Pide la conversión al subir una versión, sin esperarla (la respuesta no se retrasa). */
export function startRenditions(userId: string, versionId: string) {
  const job = ensureRenditions(userId, versionId).catch(() => undefined);
  starting.add(job);
  void job.finally(() => starting.delete(job));
}

/** Solo pruebas: espera a que terminen las conversiones pedidas y la cola. */
export async function renditionQueueIdle(): Promise<void> {
  await Promise.all([...starting]);
  await chain;
}

async function save(
  userId: string,
  versionId: string,
  kind: RenditionKind,
  status: RenditionView["status"],
  extra: { path?: string; size?: number; meta?: Record<string, unknown>; error?: string } = {},
) {
  await withUser(userId, (db) =>
    db.query("select app.save_rendition($1, $2, $3, $4, $5, $6, $7)", [
      versionId,
      kind,
      status,
      extra.path ?? null,
      extra.size ?? null,
      JSON.stringify(extra.meta ?? {}),
      extra.error ?? null,
    ]),
  );
}

/** Dentro de las pruebas nunca se ejecutan los conversores reales (como con la IA, ADR 0013). */
const testing = () => Boolean(process.env.NODE_TEST_CONTEXT || process.env.VITEST);

async function convert(userId: string, version: VersionRow, kinds: RenditionKind[]) {
  if (testing() && converters === realConverters) {
    for (const kind of kinds) {
      await save(userId, version.id, kind, "no_disponible", {
        error: "Las pruebas no ejecutan conversores reales",
      });
    }
    return;
  }
  const input = storage.localPath(version.storage_path);
  const outputs = new Map<RenditionKind, { key: string; temp: string }>();
  for (const kind of kinds) {
    const temp = `${await storage.tempPath()}.${kind}`;
    const key = storageKey(
      version.project_id,
      version.document_id,
      version.id,
      RENDITION_FILES[kind].name,
    );
    outputs.set(kind, { key, temp });
  }
  try {
    const result =
      version.mime_type === "image/vnd.dwg"
        ? await converters.dwgToDxf(input, outputs.get("dxf")!.temp)
        : await converters.ifcToModel(input, outputs.get("glb")!.temp, outputs.get("bim")!.temp);
    for (const [kind, { key, temp }] of outputs) {
      await storage.put(key, temp);
      const info = await storage.stat(key);
      await save(userId, version.id, kind, "listo", {
        path: key,
        size: info?.size,
        meta: result.meta,
      });
    }
  } catch (error) {
    const unavailable = error instanceof ConverterUnavailable;
    const message = error instanceof Error ? error.message : "Error de conversión";
    for (const kind of kinds) {
      await save(userId, version.id, kind, unavailable ? "no_disponible" : "fallido", {
        error: message,
      });
    }
  } finally {
    for (const { temp } of outputs.values()) await storage.discardTemp(temp).catch(() => undefined);
  }
}

function enqueue(userId: string, version: VersionRow, kinds: RenditionKind[]) {
  if (inFlight.has(version.id)) return;
  inFlight.add(version.id);
  chain = chain
    .then(() => convert(userId, version, kinds))
    .catch(() => undefined)
    .finally(() => inFlight.delete(version.id));
}

/**
 * Estado de los derivados de una versión; encola la conversión si falta o quedó colgada.
 * Devuelve null si quien pregunta no puede leer la versión.
 */
export async function ensureRenditions(
  userId: string,
  versionId: string,
): Promise<{ convertible: boolean; renditions: RenditionView[] } | null> {
  const found = await withUser(userId, async (db) => {
    const version = (
      await db.query<VersionRow>(
        `select v.id, v.document_id, d.project_id, v.storage_path, v.mime_type
           from public.document_versions v join public.documents d on d.id = v.document_id
          where v.id = $1`,
        [versionId],
      )
    ).rows[0];
    if (!version) return null;
    const renditions = (
      await db.query<RenditionView>(
        `select kind, status, size_bytes::float as size_bytes, meta, error, updated_at
           from public.document_renditions where version_id = $1 order by kind`,
        [versionId],
      )
    ).rows;
    return { version, renditions };
  });
  if (!found) return null;
  const plan = renditionPlan(found.version.mime_type);
  if (!plan.length) return { convertible: false, renditions: [] };

  const byKind = new Map(found.renditions.map((r) => [r.kind, r]));
  const stale = (r: RenditionView | undefined) =>
    !r ||
    (r.status === "pendiente" &&
      !inFlight.has(versionId) &&
      Date.now() - new Date(r.updated_at).getTime() > STALE_MS);
  if (plan.some((kind) => stale(byKind.get(kind))) && !inFlight.has(versionId)) {
    for (const kind of plan) await save(userId, versionId, kind, "pendiente");
    enqueue(userId, found.version, plan);
    const now = new Date().toISOString();
    return {
      convertible: true,
      renditions: plan.map((kind) => ({
        kind,
        status: "pendiente",
        size_bytes: null,
        meta: {},
        error: null,
        updated_at: now,
      })),
    };
  }
  return { convertible: true, renditions: found.renditions };
}
