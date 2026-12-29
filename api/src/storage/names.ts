import { extname } from "node:path";

const MAX_SAFE_NAME = 120;
const MAX_ORIGINAL_NAME = 255;

/** Último segmento del nombre que envió el cliente, sin rutas ni caracteres de control. */
export function originalName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return truncateKeepingExtension(clean, MAX_ORIGINAL_NAME) || "archivo";
}

function truncateKeepingExtension(name: string, max: number): string {
  if (name.length <= max) return name;
  const extension = extname(name).slice(0, 16);
  return name.slice(0, max - extension.length) + extension;
}

/**
 * Nombre seguro para disco: ASCII, sin acentos, solo [A-Za-z0-9._-], sin puntos iniciales
 * y con longitud acotada (se conserva la extensión).
 */
export function sanitizeFilename(raw: string): string {
  const ascii = originalName(raw).normalize("NFKD").replace(/\p{M}/gu, "");
  const clean = ascii
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+/, "");
  return truncateKeepingExtension(clean, MAX_SAFE_NAME) || "archivo";
}

/** Clave de almacenamiento: `<project>/<document>/<version>_<nombre-saneado>`. */
export function storageKey(
  projectId: string,
  documentId: string,
  versionId: string,
  filename: string,
): string {
  return `${projectId}/${documentId}/${versionId}_${sanitizeFilename(filename)}`;
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Cabecera Content-Disposition con nombre ASCII de respaldo y nombre UTF-8 (RFC 6266). */
export function contentDisposition(type: "inline" | "attachment", filename: string): string {
  const name = originalName(filename);
  return `${type}; filename="${sanitizeFilename(name)}"; filename*=UTF-8''${encodeRfc5987(name)}`;
}
