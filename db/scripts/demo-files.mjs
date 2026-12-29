// Archivos de los documentos demo del seed (db/seed/02_*.sql).
//
// La base es la fuente de verdad: cada version demo (id con prefijo d0000000-) ya tiene
// en la BD su storage_path, nombre, tamano y sha256. Este modulo genera un PDF minimo y
// determinista a partir de esos datos, lo guarda en CDE_STORAGE_DIR/<storage_path> y
// comprueba que el tamano y el sha256 coinciden con la BD. Si alguien cambia un titulo o
// el generador, falla y dice que valores poner en el seed.
//
// Sin dependencias: el PDF se escribe a mano (PDF 1.4, una pagina, Helvetica WinAnsi).
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { dbDir } from "./lib.mjs";

export const repoRoot = resolve(dbDir, "..");
export const DEMO_VERSION_PREFIX = "d0000000-0000-4000-8000-";

/** Carpeta de almacenamiento. Las rutas relativas se resuelven desde la raiz del repo. */
export function storageDir() {
  const configured = process.env.CDE_STORAGE_DIR ?? "./storage";
  return isAbsolute(configured) ? configured : resolve(repoRoot, configured);
}

function isInside(child, parent) {
  const rel = relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/**
 * Vacia la carpeta de almacenamiento al reiniciar la base (los archivos sin fila en la BD
 * quedarian huerfanos). Por seguridad solo borra si la carpeta esta dentro del repo.
 */
export function resetStorage() {
  const dir = storageDir();
  if (!isInside(dir, repoRoot)) {
    console.warn(
      `! ${dir} está fuera del repo: no se vacía (solo se reescriben los archivos demo)`,
    );
    return;
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
}

// --- PDF minimo ---------------------------------------------------------------

const ASCII_FALLBACK = { "—": "-", "–": "-", "“": '"', "”": '"', "‘": "'", "’": "'", "·": "-" };

/** Texto para un literal PDF en WinAnsi: latin1 + escapes de ( ) y \. */
function pdfString(text) {
  const clean = [...text]
    .map((char) => ASCII_FALLBACK[char] ?? char)
    .map((char) => (char.charCodeAt(0) > 255 ? "?" : char))
    .join("");
  return `(${clean.replace(/[\\()]/g, (match) => `\\${match}`)})`;
}

function textLine(x, y, size, text, bold = false) {
  return `BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td ${pdfString(text)} Tj ET`;
}

/** Contenido de la pagina: marco de plano, cajetin y datos del documento. */
function pageContent(doc) {
  const lines = [
    "0.2 0.2 0.2 RG 1.5 w 30 30 535 782 re S",
    "0.5 w 30 140 535 0 m 565 140 l S",
    "330 30 m 330 140 l S",
    textLine(50, 770, 16, "COSTASUR DOMINICANA - CASA DE CAMPO", true),
    textLine(50, 748, 10, "Common Data Environment (CDE) - documento de demostración"),
    textLine(50, 700, 13, doc.title, true),
    textLine(50, 680, 10, `Expediente ${doc.projectCode}: ${doc.projectTitle}`),
    textLine(50, 664, 10, `Categoría: ${doc.category}    Versión: v${doc.versionNumber}`),
    textLine(50, 648, 10, `Archivo: ${doc.filename}`),
    "0.85 0.85 0.85 RG 0.5 w 80 260 435 340 re S 80 260 m 515 600 l S 80 600 m 515 260 l S",
    textLine(230, 425, 11, "Contenido gráfico ficticio"),
    textLine(45, 120, 8, "Documento ficticio generado automáticamente para la demo."),
    textLine(45, 108, 8, "Sin validez técnica ni legal."),
    textLine(45, 60, 7, `Versión ${doc.versionId}`),
    textLine(345, 120, 9, doc.projectCode, true),
    textLine(345, 104, 8, `${doc.category} - v${doc.versionNumber}`),
    textLine(345, 88, 8, "Costasur CDE"),
  ];
  return lines.join("\n");
}

/** Genera un PDF 1.4 valido de una pagina A4. Mismo documento → mismos bytes. */
export function buildPdf(doc) {
  const content = Buffer.from(pageContent(doc), "latin1");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content.toString("latin1")}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title ${pdfString(doc.title)} /Producer (Costasur CDE seed) >>`,
  ];

  let body = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\n`;
  body += `startxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

// --- DXF minimo (el DWG de cruce de los planos demo, ADR 0019) -----------------

/** Texto DXF en ASCII (sin acentos: el DXF R12 no declara la página de códigos). */
function dxfText(text) {
  return [...text.normalize("NFD")]
    .map((char) => ASCII_FALLBACK[char] ?? char)
    .filter((char) => char.charCodeAt(0) < 128)
    .join("");
}

const dxfLine = (layer, x1, y1, x2, y2) => [
  "0",
  "LINE",
  "8",
  layer,
  "10",
  x1,
  "20",
  y1,
  "30",
  0,
  "11",
  x2,
  "21",
  y2,
  "31",
  0,
];
const dxfRect = (layer, x, y, w, h) => [
  ...dxfLine(layer, x, y, x + w, y),
  ...dxfLine(layer, x + w, y, x + w, y + h),
  ...dxfLine(layer, x + w, y + h, x, y + h),
  ...dxfLine(layer, x, y + h, x, y),
];
const dxfLabel = (layer, x, y, size, text) => [
  "0",
  "TEXT",
  "8",
  layer,
  "10",
  x,
  "20",
  y,
  "30",
  0,
  "40",
  size,
  "1",
  dxfText(text),
];

/**
 * Genera un DXF R12 de texto: lámina A3 en milímetros con marco, cajetín, una planta
 * esquemática por capas (MUROS, AMPLIACION, COTAS, TEXTO) y los datos del documento. Mismo
 * documento → mismos bytes. Se ve y se mide en el visor DWG/DXF del CDE.
 */
export function buildDxf(doc) {
  const entities = [
    ...dxfRect("MARCO", 10, 10, 400, 277),
    ...dxfRect("MARCO", 290, 10, 120, 45),
    ...dxfRect("MUROS", 60, 90, 140, 95),
    ...dxfLine("MUROS", 125, 90, 125, 150),
    ...dxfLine("MUROS", 60, 150, 160, 150),
    ...dxfRect("AMPLIACION", 200, 105, 75, 80),
    ...dxfRect("AMPLIACION", 200, 60, 105, 40),
    ...dxfLine("COTAS", 60, 200, 275, 200),
    ...dxfLabel("COTAS", 120, 203, 3.5, "14.00"),
    ...dxfLabel("COTAS", 230, 203, 3.5, "7.50"),
    ...dxfLabel("TEXTO", 20, 270, 6, "COSTASUR DOMINICANA - CASA DE CAMPO"),
    ...dxfLabel("TEXTO", 20, 260, 4, doc.title),
    ...dxfLabel("TEXTO", 20, 252, 3, `Expediente ${doc.projectCode}: ${doc.projectTitle}`),
    ...dxfLabel("TEXTO", 295, 45, 3.5, doc.projectCode),
    ...dxfLabel("TEXTO", 295, 38, 3, `${doc.category} - v${doc.versionNumber}`),
    ...dxfLabel("TEXTO", 295, 31, 2.5, "DWG de cruce - documento ficticio de la demo"),
    ...dxfLabel("TEXTO", 295, 24, 2.5, `Version ${doc.versionId}`),
  ];
  const codes = ["0", "SECTION", "2", "ENTITIES", ...entities, "0", "ENDSEC", "0", "EOF"];
  return Buffer.from(`${codes.map((code) => String(code)).join("\n")}\n`, "ascii");
}

/** El archivo de una versión demo según su extensión: DXF o PDF. */
export function buildFile(doc) {
  return doc.filename.toLowerCase().endsWith(".dxf") ? buildDxf(doc) : buildPdf(doc);
}

export const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

// --- Materializacion ------------------------------------------------------------

/** Versiones demo con los datos que alimentan el PDF. */
export async function demoVersions(client) {
  const { rows } = await client.query(
    `select dv.id as "versionId", dv.document_id as "documentId", dv.version_number as "versionNumber",
            dv.original_filename as filename, dv.storage_path as "storagePath",
            dv.file_size_bytes::int as "fileSize", dv.checksum_sha256 as checksum,
            d.title, d.category, pr.project_code as "projectCode", pr.title as "projectTitle",
            d.project_id as "projectId"
     from public.document_versions dv
     join public.documents d on d.id = dv.document_id
     join public.projects pr on pr.id = d.project_id
     where dv.id::text like $1
     order by dv.id`,
    [`${DEMO_VERSION_PREFIX}%`],
  );
  return rows;
}

/** Escribe los archivos demo en disco y verifica tamano y sha256 contra la BD. */
export async function materializeDemoFiles(client) {
  const versions = await demoVersions(client);
  const root = storageDir();
  const mismatches = [];
  for (const version of versions) {
    const pdf = buildFile(version);
    const target = join(root, version.storagePath);
    if (!isInside(target, root)) throw new Error(`Ruta fuera del almacenamiento: ${target}`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, pdf);
    const checksum = sha256(pdf);
    if (checksum !== version.checksum || pdf.length !== version.fileSize) {
      mismatches.push(`${version.versionId}: tamaño ${pdf.length}, sha256 ${checksum}`);
    }
  }
  if (mismatches.length) {
    throw new Error(
      "Los archivos demo no coinciden con db/seed/02_*.sql. Actualiza estos valores en el seed:\n" +
        mismatches.join("\n"),
    );
  }
  console.log(`> ${versions.length} archivos demo (PDF y DXF) en ${root}`);
  return versions.length;
}
