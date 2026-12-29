/*
 * Certificado de Terminación de Obra (migración 0084): PDF A4 generado desde los datos de la BD.
 * Lleva la propiedad (nunca al propietario), la verificación de 11 puntos, las dos firmas de
 * Control de Obras y un QR a la verificación pública. Es una simulación del TFM.
 */
import type { ClosureCertificateData } from "@cde/shared";
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import QRCode from "qrcode";

const GREEN = rgb(0, 0.53, 0.16);
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const LINE = rgb(0.89, 0.91, 0.94);
const RED = rgb(0.75, 0.1, 0.1);

const RESULT_LABEL: Record<string, string> = {
  conforme: "Conforme",
  no_conforme: "No conforme",
  no_aplica: "No aplica",
};

const TYPE_LABEL: Record<string, string> = {
  obra_nueva: "Obra nueva",
  remodelacion: "Remodelación",
  anexo: "Anexo",
  demolicion: "Demolición",
  mantenimiento: "Mantenimiento",
  paisajismo: "Paisajismo",
  paneles_solares: "Paneles solares",
};

/** Quita los caracteres que Helvetica (WinAnsi) no sabe dibujar. */
function safe(font: PDFFont, text: string): string {
  return [...text]
    .map((char) => {
      try {
        font.encodeText(char);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}

function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of safe(font, text).split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (current && font.widthOfTextAtSize(next, size) > width) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const date = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("es-DO", {
        dateStyle: "long",
        timeZone: "America/Santo_Domingo",
      }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value))
    : "—";

export async function certificatePdf(
  data: ClosureCertificateData,
  verifyUrl: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificado de Terminación de Obra ${data.number}`);
  pdf.setAuthor("Costasur Dominicana · Control de Obras");
  const page: PDFPage = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 56;
  const right = 595.28 - 56;
  const width = right - left;
  let y = 841.89 - 64;

  const text = (value: string, x: number, size: number, font = regular, color = INK) =>
    page.drawText(safe(font, value), { x, y, size, font, color });

  // Encabezado.
  text("COSTASUR · CASA DE CAMPO", left, 10, bold, GREEN);
  y -= 26;
  text("Certificado de Terminación de Obra", left, 22, bold);
  y -= 20;
  text(`No. ${data.number} · Emitido el ${date(data.issued_at)}`, left, 11, regular, MUTED);
  y -= 14;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: LINE });
  y -= 22;

  const intro = `Control de Obras de Costasur certifica que la obra del expediente ${data.project_code} está terminada en su totalidad y cumple con lo sometido y aprobado ante Costasur, según la revisión final entre la propiedad y la documentación del expediente.`;
  for (const line of wrap(regular, intro, 10.5, width)) {
    text(line, left, 10.5);
    y -= 15;
  }
  y -= 8;

  // Datos de la propiedad y del expediente (sin datos del propietario).
  const rows: [string, string][] = [
    ["Propiedad", `${data.property_name} (${data.property_code})`],
    ["Sector", data.sector ?? "—"],
    ["Expediente", `${data.project_code} · ${data.project_title}`],
    ["Tipo de obra", TYPE_LABEL[data.project_type] ?? data.project_type],
    ["Licencia", data.license_number ?? "—"],
    ["Arquitecto", data.architect_name ?? "—"],
    ["Contratista", data.contractor_name ?? "—"],
    ["Revisión final", date(data.inspected_on)],
  ];
  for (const [label, value] of rows) {
    text(label, left, 9.5, bold, MUTED);
    const lines = wrap(regular, value, 10.5, width - 110);
    lines.forEach((line, index) => {
      page.drawText(line, {
        x: left + 110,
        y: y - index * 13,
        size: 10.5,
        font: regular,
        color: INK,
      });
    });
    y -= Math.max(1, lines.length) * 13 + 4;
  }
  y -= 8;

  // Verificación de 11 puntos.
  text("Verificación de cierre", left, 12, bold);
  y -= 16;
  (data.items ?? []).forEach((item, index) => {
    const lines = wrap(regular, `${index + 1}. ${item.label}`, 9.5, width - 100);
    lines.forEach((line, i) => {
      page.drawText(line, { x: left, y: y - i * 12, size: 9.5, font: regular, color: INK });
    });
    const label = RESULT_LABEL[item.result] ?? item.result;
    page.drawText(label, {
      x: right - bold.widthOfTextAtSize(label, 9.5),
      y,
      size: 9.5,
      font: bold,
      color: item.result === "no_conforme" ? RED : GREEN,
    });
    y -= lines.length * 12 + 5;
  });
  y -= 10;

  // Firmas de Control de Obras.
  const signature = (x: number, role: string, name: string | null, at: string | null) => {
    page.drawLine({ start: { x, y }, end: { x: x + 200, y }, thickness: 0.8, color: INK });
    page.drawText(safe(bold, name ?? "—"), { x, y: y - 14, size: 10, font: bold, color: INK });
    page.drawText(safe(regular, role), { x, y: y - 27, size: 9, font: regular, color: MUTED });
    page.drawText(safe(regular, `Firmado el ${date(at)}`), {
      x,
      y: y - 39,
      size: 9,
      font: regular,
      color: MUTED,
    });
  };
  y -= 30;
  signature(left, "Inspector de Control de Obras", data.inspector_name, data.inspector_signed_at);
  signature(left + 260, "Jefe de Control de Obras", data.head_name, data.head_signed_at);
  y -= 60;

  // QR de verificación y nota de simulación.
  const qr = await pdf.embedPng(await QRCode.toBuffer(verifyUrl, { margin: 1, width: 240 }));
  const size = 86;
  page.drawImage(qr, { x: left, y: Math.max(48, y - size), width: size, height: size });
  const qrTop = Math.max(48, y - size) + size;
  page.drawText("Verifique este certificado", {
    x: left + size + 14,
    y: qrTop - 14,
    size: 10,
    font: bold,
    color: INK,
  });
  for (const [i, line] of wrap(regular, verifyUrl, 8.5, width - size - 14).entries()) {
    page.drawText(line, {
      x: left + size + 14,
      y: qrTop - 28 - i * 11,
      size: 8.5,
      font: regular,
      color: MUTED,
    });
  }
  page.drawText("SIMULACIÓN · NO VÁLIDO · Documento de demostración del CDE (TFM)", {
    x: left + size + 14,
    y: qrTop - 70,
    size: 8.5,
    font: bold,
    color: RED,
  });

  return pdf.save();
}
