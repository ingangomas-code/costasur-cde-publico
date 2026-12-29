// Utilidades de las pruebas de API del Agente C (documentos, gobernanza, calendario).
//
// Sin rastro: cada archivo de prueba abre el arnés de B (projects.harness.ts), que ejecuta
// todas las peticiones dentro de UNA transacción revertida al final, y guarda los archivos
// subidos en un directorio temporal propio que se borra al cerrar.
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import type { FastifyInstance } from "fastify";
import type { QueryResultRow } from "pg";
import type { Harness } from "./projects.harness.js";

export const P = {
  admin: "a0000000-0000-4000-8000-000000000001",
  gobernanza: "a0000000-0000-4000-8000-000000000002",
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  contractor: "a0000000-0000-4000-8000-000000000005",
  review: "a0000000-0000-4000-8000-000000000006",
  control: "a0000000-0000-4000-8000-000000000007",
  legal: "a0000000-0000-4000-8000-000000000008",
  electrica: "a0000000-0000-4000-8000-000000000009",
} as const;

export const DEMO_PROJECT = "b0000000-0000-4000-8000-000000000001";
export const MISSING_ID = "00000000-0000-4000-8000-000000000000";

export interface HarnessC {
  app: FastifyInstance;
  /** Directorio temporal usado como CDE_STORAGE_DIR por este archivo de pruebas. */
  storageDir: string;
  /** Consulta directa como una persona, dentro de la transacción del arnés (RLS activo). */
  query<T extends QueryResultRow>(userId: string, sql: string, params?: unknown[]): Promise<T[]>;
  /** Revierte la transacción, cierra la API y borra el almacén temporal. */
  close(): Promise<void>;
}

/**
 * Abre la API con almacén temporal y transacción revertible. El entorno se fija antes de
 * importar la API (config se lee al cargar el módulo), por eso el arnés se importa aquí.
 */
export async function openHarnessC(maxUploadMb = 50): Promise<HarnessC> {
  const storageDir = await mkdtemp(join(tmpdir(), "cde-storage-"));
  process.env.CDE_STORAGE_DIR = storageDir;
  process.env.CDE_MAX_UPLOAD_MB = String(maxUploadMb);
  process.env.LOG_LEVEL = "silent";
  const { openHarness } = await import("./projects.harness.js");
  const h: Harness = await openHarness();
  return {
    app: h.app,
    storageDir,
    async query<T extends QueryResultRow>(userId: string, sql: string, params: unknown[] = []) {
      await h.db.query("select set_config('app.user_id', $1, true)", [userId]);
      return (await h.db.query<T>(sql, params)).rows;
    },
    async close() {
      try {
        await h.close();
      } finally {
        await rm(storageDir, { recursive: true, force: true });
      }
    },
  };
}

export const as = (userId: string) => ({ "x-cde-user": userId });

/** Cuerpo multipart/form-data construido a mano (sin dependencias). */
export function multipartBody(
  fields: Record<string, string>,
  file?: { name: string; content: Buffer; type?: string; field?: string },
) {
  const boundary = `----cde${randomUUID()}`;
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  if (file) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${file.field ?? "file"}"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`,
      ),
      file.content,
      Buffer.from("\r\n"),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(parts),
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  };
}

/** PDF mínimo válido (cabecera %PDF- y trailer). */
export function tinyPdf(label = "Costasur"): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n` +
      `2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\n% ${label}\ntrailer << /Root 1 0 R >>\n%%EOF\n`,
    "latin1",
  );
}

export const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

/** Lista recursiva de archivos del almacén (rutas relativas con «/»). */
export async function listFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split("\\").join("/"))
    .sort();
}
