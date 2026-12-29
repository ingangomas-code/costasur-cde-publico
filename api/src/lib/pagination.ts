import { z } from "zod";
import { HttpError } from "./request.js";

/**
 * Paginacion por cursor (keyset) con orden estable.
 *
 * Cada consulta de listado selecciona una columna extra `cursor_key` (la clave de orden
 * como texto, con precision completa) y ordena por (clave, id). El cursor codifica la
 * ultima fila servida; la pagina siguiente compara `(clave, id)` contra ese par.
 * Se piden `limit + 1` filas para saber si hay mas sin un COUNT aparte.
 */

export const MAX_LIMIT = 100;
export const DEFAULT_LIMIT = 50;

export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT),
  cursor: z.string().min(1).max(512).optional(),
});

export interface Cursor {
  /** Clave de orden de la ultima fila (texto tal como lo devuelve Postgres). */
  k: string;
  id: string;
}

const cursorSchema = z.object({ k: z.string().max(200), id: z.uuid() });

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  } catch {
    throw new HttpError(400, "Cursor inválido");
  }
}

/** Parametros posicionales del keyset: clave, id y limite (+1 para detectar la pagina siguiente). */
export function keysetParams(
  cursor: Cursor | null,
  limit: number,
): [string | null, string | null, number] {
  return [cursor?.k ?? null, cursor?.id ?? null, limit + 1];
}

export interface KeysetRow {
  id: string;
  cursor_key: string;
}

/** Recorta la fila extra, elimina `cursor_key` y calcula el cursor siguiente. */
export function toPage<T extends KeysetRow>(
  rows: T[],
  limit: number,
): { items: Omit<T, "cursor_key">[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const last = slice.at(-1);
  const items = slice.map((row) => {
    const { cursor_key, ...rest } = row;
    void cursor_key;
    return rest;
  });
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ k: last.cursor_key, id: last.id }) : null,
  };
}
