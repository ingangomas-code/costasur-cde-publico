/*
 * Carta de autorización generada en el CDE (migración 0085): al abrir el proyecto desde su
 * perfil, el propietario autoriza al profesional que indicó. El CDE arma la carta con esos datos;
 * el propietario no llena nada. PDF A4 generado desde la BD.
 */
import type { AuthorizationLetter } from "@cde/shared";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";

const GREEN = rgb(0, 0.53, 0.16);
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.39, 0.45, 0.55);
const LINE = rgb(0.89, 0.91, 0.94);
const RED = rgb(0.75, 0.1, 0.1);

const ROLE: Record<string, string> = { arquitecto: "arquitecto", contratista: "contratista" };
const SCOPE: Record<string, string> = {
  todo: "todo el trámite: anteproyecto, planos técnicos, registro de obra y obra",
  anteproyecto: "el anteproyecto",
  tecnicos: "los planos técnicos",
  registro: "el registro de obra",
};
const TYPE: Record<string, string> = {
  obra_nueva: "obra nueva",
  remodelacion: "remodelación",
  anexo: "anexo",
  demolicion: "demolición",
  mantenimiento: "mantenimiento",
  paisajismo: "paisajismo",
  paneles_solares: "paneles solares",
};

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

export async function authorizationLetterPdf(data: AuthorizationLetter): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Carta de autorización ${data.project_code}`);
  pdf.setAuthor("Costasur CDE");
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 64;
  const width = 595.28 - left * 2;
  let y = 841.89 - 72;
  const line = (text: string, size = 11, font = regular, color = INK, gap = 16) => {
    for (const piece of wrap(font, text, size, width)) {
      page.drawText(piece, { x: left, y, size, font, color });
      y -= gap;
    }
  };

  line("COSTASUR · CASA DE CAMPO", 10, bold, GREEN, 26);
  line("Carta de autorización", 22, bold, INK, 22);
  line(`Expediente ${data.project_code} · ${date(data.created_at)}`, 11, regular, MUTED, 14);
  page.drawLine({ start: { x: left, y }, end: { x: left + width, y }, thickness: 1, color: LINE });
  y -= 28;

  line("Señores Costasur Dominicana, Departamento de Arquitectura y Diseño:", 11, regular, INK, 24);
  const owner = data.owner_name ?? "El propietario registrado";
  const role = ROLE[data.professional_role ?? ""] ?? "profesional";
  line(
    `${owner}, titular de la propiedad ${data.property_name} (${data.property_code}${data.sector ? `, sector ${data.sector}` : ""}), autoriza a ${data.professional_name} (${data.professional_email}), en calidad de ${role}, a tramitar en su nombre ante Costasur el proyecto «${data.project_title}», de tipo ${TYPE[data.project_type] ?? data.project_type}.`,
    11,
    regular,
    INK,
    16,
  );
  y -= 8;
  line(
    `La autorización cubre ${SCOPE[data.scope] ?? data.scope}, incluido someter documentos y recibir las observaciones de los departamentos.`,
  );
  y -= 8;
  line(
    "Esta autorización se otorgó dentro del CDE de Costasur, al abrir el proyecto desde el perfil del propietario. Queda registrada con fecha y usuario en el historial del expediente y sustituye a una carta firmada.",
  );
  y -= 20;

  const rows: [string, string][] = [
    ["Autorizado el", date(data.authorized_on)],
    ["Profesional", `${data.professional_name} · ${role}`],
    ["Licencia", data.professional_license ?? "La indica el profesional al aceptar el encargo"],
    [
      "Estado",
      data.status === "vigente"
        ? `Encargo aceptado el ${date(data.confirmed_at)}`
        : "Pendiente de que el profesional acepte el encargo",
    ],
  ];
  for (const [label, value] of rows) {
    page.drawText(safe(bold, label), { x: left, y, size: 9.5, font: bold, color: MUTED });
    const lines = wrap(regular, value, 10.5, width - 120);
    lines.forEach((text, i) =>
      page.drawText(text, { x: left + 120, y: y - i * 13, size: 10.5, font: regular, color: INK }),
    );
    y -= Math.max(1, lines.length) * 13 + 6;
  }

  page.drawText(safe(bold, "SIMULACIÓN · Documento de demostración del CDE (TFM)"), {
    x: left,
    y: 56,
    size: 8.5,
    font: bold,
    color: RED,
  });
  return pdf.save();
}
