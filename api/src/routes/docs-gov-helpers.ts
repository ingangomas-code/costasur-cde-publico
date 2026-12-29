// Utilidades de los módulos de documentos, gobernanza, notificaciones y calendario (Agente C).
// No exporta ningún `xxxRoutes`, así que el registro automático de rutas lo ignora.
import type pg from "pg";
import { z } from "zod";
import { withUser } from "../db.js";
import { HttpError } from "../lib/request.js";

export const idParam = z.object({ id: z.uuid() });

/** Paginación estándar del contrato: `?limit=` (1–100, por defecto 50) y `?cursor=`. */
export const pageFields = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(400).optional(),
};

const cursorSchema = z.object({ k: z.string().max(300), id: z.uuid() });
export type Cursor = z.infer<typeof cursorSchema>;

export function decodeCursor(cursor: string | undefined): Cursor | null {
  if (!cursor) return null;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
  } catch {
    throw new HttpError(400, "Cursor inválido");
  }
}

export function encodeCursor(k: string, id: string): string {
  return Buffer.from(JSON.stringify({ k, id }), "utf8").toString("base64url");
}

/** Corta a `limit` (las consultas piden `limit + 1`) y genera el cursor siguiente. */
export function paginate<T extends { id: string }>(
  rows: T[],
  limit: number,
  keyOf: (row: T) => string,
): { items: T[]; nextCursor: string | null } {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: rows.length > limit && last ? encodeCursor(keyOf(last), last.id) : null,
  };
}

/**
 * Traduce errores de Postgres que el manejador central no cubre o cuyo mensaje
 * revelaría nombres internos (tablas, índices, políticas).
 */
function translateDbError(error: unknown): unknown {
  const pgError = error as { code?: string; message?: string } | null;
  switch (pgError?.code) {
    case "23503":
      return new HttpError(409, "Referencia inválida: el registro relacionado no existe");
    case "23505":
      return new HttpError(409, "Ya existe un registro con esos datos");
    case "23514":
      return new HttpError(409, "Los datos no cumplen las reglas del CDE");
    case "23502":
    case "22003":
    case "22007":
    case "22008":
    case "22023":
      return new HttpError(400, "Parámetro inválido");
    case "42501":
      if (/row-level security|permission denied/i.test(pgError.message ?? "")) {
        return new HttpError(403, "No autorizado");
      }
      return error;
    default:
      return error;
  }
}

/** `withUser` (transacción con identidad y RLS) más la traducción de errores. */
export async function run<T>(userId: string, fn: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  try {
    return await withUser(userId, fn);
  } catch (error) {
    throw translateDbError(error);
  }
}

/** Ejecuta una consulta cuyas filas traen una única columna `item` (jsonb). */
export async function items<T>(
  db: pg.PoolClient,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const { rows } = await db.query<{ item: T }>(sql, params);
  return rows.map((row) => row.item);
}

export async function item<T>(
  db: pg.PoolClient,
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  return (await items<T>(db, sql, params))[0] ?? null;
}

/** 404 si la consulta (filtrada por RLS) no devuelve filas: no se filtra la existencia. */
export async function assertVisible(
  db: pg.PoolClient,
  sql: string,
  params: unknown[],
  message: string,
): Promise<void> {
  const { rowCount } = await db.query(sql, params);
  if (!rowCount) throw new HttpError(404, message);
}

/** 403 si el usuario no es Gobernanza ni Administrador General. */
export async function assertGovernor(db: pg.PoolClient): Promise<void> {
  const { rows } = await db.query<{ ok: boolean }>("select app.can_govern() as ok");
  if (!rows[0]?.ok) throw new HttpError(403, "Solo Gobernanza o Administración");
}

/** Booleano de formulario multipart ("true"/"false", "1"/"0", "on"/"off"). */
export const formBoolean = z
  .enum(["true", "false", "1", "0", "on", "off"])
  .transform((value) => value === "true" || value === "1" || value === "on");

/** Quita la ruta interna de almacenamiento antes de responder. */
export function publicVersion<T extends Record<string, unknown>>(
  version: T,
): Omit<T, "storage_path"> {
  const copy: Record<string, unknown> = { ...version };
  delete copy.storage_path;
  return copy as Omit<T, "storage_path">;
}
