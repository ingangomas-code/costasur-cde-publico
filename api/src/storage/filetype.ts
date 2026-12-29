import { extname } from "node:path";

/**
 * Detección del tipo de archivo por contenido (magic bytes). El tipo MIME que declara
 * el cliente se ignora: manda lo que hay en los primeros bytes, y la extensión del
 * nombre debe coincidir con ese contenido.
 */
export type FileKind = "pdf" | "png" | "jpg" | "docx" | "dwg" | "dxf" | "ifc";

interface KindInfo {
  mime: string;
  extensions: string[];
}

export const FILE_KINDS: Record<FileKind, KindInfo> = {
  pdf: { mime: "application/pdf", extensions: [".pdf"] },
  png: { mime: "image/png", extensions: [".png"] },
  jpg: { mime: "image/jpeg", extensions: [".jpg", ".jpeg"] },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: [".docx"],
  },
  dwg: { mime: "image/vnd.dwg", extensions: [".dwg"] },
  dxf: { mime: "image/vnd.dxf", extensions: [".dxf"] },
  // IFC (ISO 10303-21, STEP de texto). Mismo MIME que usan los visores BIM.
  ifc: { mime: "application/x-step", extensions: [".ifc"] },
};

/** Bytes iniciales que conviene conservar para detectar el tipo. */
export const SNIFF_BYTES = 64 * 1024;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const BINARY_DXF = Buffer.from("AutoCAD Binary DXF\r\n\x1a\x00", "latin1");
// DXF de texto: comentarios 999 opcionales y luego el grupo 0 con SECTION.
const TEXT_DXF = /^\s*(?:999\r?\n[^\r\n]*\r?\n\s*)*0\r?\n\s*SECTION\s*\r?\n/;

function startsWith(head: Buffer, signature: Buffer): boolean {
  return head.length >= signature.length && head.subarray(0, signature.length).equals(signature);
}

export function detectFileKind(head: Buffer): FileKind | null {
  if (head.length === 0) return null;
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (startsWith(head, PNG_SIGNATURE)) return "png";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  // DOCX es un ZIP (OOXML): sus cabeceras locales nombran las partes "word/...".
  if (startsWith(head, ZIP_SIGNATURE) && head.includes("word/", 0, "latin1")) return "docx";
  // DWG: versión en ASCII al inicio (AC1015, AC1018, AC1024, AC1027, AC1032...).
  if (/^AC1\d{3}/.test(head.subarray(0, 6).toString("latin1"))) return "dwg";
  if (startsWith(head, BINARY_DXF)) return "dxf";
  // IFC en STEP: «ISO-10303-21;» al inicio (con espacios o BOM delante).
  if (/^\s*(?:\xEF\xBB\xBF)?ISO-10303-21;/.test(head.subarray(0, 64).toString("latin1")))
    return "ifc";
  if (!head.includes(0)) {
    // latin1 conserva el BOM UTF-8 como tres caracteres (EF BB BF): se descarta.
    const text = head.toString("latin1").replace(/^\xEF\xBB\xBF/, "");
    if (TEXT_DXF.test(text)) return "dxf";
  }
  return null;
}

/**
 * Tipo aceptado para una subida: el contenido debe ser de un tipo permitido y la
 * extensión del nombre debe corresponder a ese contenido. Devuelve null si no.
 */
export function acceptedType(
  head: Buffer,
  filename: string,
): { kind: FileKind; mime: string } | null {
  const kind = detectFileKind(head);
  if (!kind) return null;
  const extension = extname(filename).toLowerCase();
  if (!FILE_KINDS[kind].extensions.includes(extension)) return null;
  return { kind, mime: FILE_KINDS[kind].mime };
}
