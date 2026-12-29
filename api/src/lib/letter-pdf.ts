/*
 * PDF mínimo (PDF 1.4, una página A4, Helvetica WinAnsi) para cartas que genera el CDE, como
 * la Carta de aprobación del Directorio (R2.3). Sin dependencias y determinista: el mismo
 * contenido produce los mismos bytes. Lleva la marca de simulación hasta que Costasur
 * autorice el sello (R2.5) y no incluye datos personales del propietario.
 */
import { createHash } from "node:crypto";

const FALLBACK: Record<string, string> = {
  "—": "-",
  "–": "-",
  "“": '"',
  "”": '"',
  "‘": "'",
  "’": "'",
  "·": "-",
};

function pdfString(text: string): string {
  const clean = [...text]
    .map((char) => FALLBACK[char] ?? char)
    .map((char) => (char.charCodeAt(0) > 255 ? "?" : char))
    .join("");
  return `(${clean.replace(/[\\()]/g, (match) => `\\${match}`)})`;
}

const line = (x: number, y: number, size: number, text: string, bold = false) =>
  `BT /${bold ? "F2" : "F1"} ${size} Tf ${x} ${y} Td ${pdfString(text)} Tj ET`;

/** Corta un párrafo en líneas de como mucho `width` caracteres. */
function wrap(text: string, width = 88): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if ((current + " " + word).trim().length > width) {
        lines.push(current);
        current = word;
      } else {
        current = (current + " " + word).trim();
      }
    }
    lines.push(current);
  }
  return lines;
}

export interface LetterContent {
  title: string;
  subtitle: string;
  /** Pares «concepto: valor». */
  facts: [string, string][];
  body: string;
  footer: string;
}

export function buildLetterPdf(letter: LetterContent): Buffer {
  const ops = [
    "0.2 0.2 0.2 RG 1.2 w 40 40 515 762 re S",
    line(60, 770, 15, "COSTASUR DOMINICANA - CASA DE CAMPO", true),
    line(60, 752, 10, letter.subtitle),
    line(60, 712, 14, letter.title, true),
  ];
  let y = 684;
  for (const [label, value] of letter.facts) {
    ops.push(line(60, y, 10, `${label}:`, true), line(210, y, 10, value));
    y -= 17;
  }
  y -= 12;
  for (const text of wrap(letter.body)) {
    ops.push(line(60, y, 10, text));
    y -= 14;
  }
  ops.push("0.75 0.1 0.1 rg", line(60, 110, 12, "SIMULACION - NO VALIDO", true), "0 0 0 rg");
  for (const [index, text] of wrap(letter.footer, 96).entries()) {
    ops.push(line(60, 92 - index * 11, 8, text));
  }
  const content = Buffer.from(ops.join("\n"), "latin1");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R " +
      "/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content.toString("latin1")}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Title ${pdfString(letter.title)} /Producer (Costasur CDE) >>`,
  ];
  let body = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\n`;
  body += `startxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

export const sha256 = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
