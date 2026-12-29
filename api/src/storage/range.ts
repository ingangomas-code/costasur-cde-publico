import type { ByteRange } from "./adapter.js";

/**
 * Interpreta la cabecera `Range` (un solo rango de bytes).
 * - `null`: no hay rango utilizable → se sirve el archivo completo (200).
 * - `"unsatisfiable"`: el rango no cabe en el archivo → 416.
 * Varios rangos (`bytes=0-1,5-6`) se ignoran y se sirve el archivo completo, como permite RFC 9110.
 */
export function parseRange(
  header: string | undefined,
  size: number,
): ByteRange | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart = "", rawEnd = ""] = match;
  if (rawStart === "" && rawEnd === "") return null;
  if (size === 0) return "unsatisfiable";

  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (suffix === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd === "" ? size - 1 : Math.min(Number(rawEnd), size - 1);
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}
