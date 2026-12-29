/*
 * Lector del Formulario de Entrega CSD-PLD-FOR-01.01 (PDF con campos) → datos del formulario
 * digital (R2.2). Los nombres de los campos del PDF son los del formulario oficial, que se
 * repiten con sufijos (_2, _3…): el mapa se comprobó campo por campo contra su etiqueta
 * impresa en la plantilla en blanco y en el ejemplo ficticio F-27 (fixtures/costasur).
 *   Página 2: obra nueva (la principal).
 *   Página 3: remodelación, existente y propuesto (se usa si la página 2 está vacía).
 * No guarda nada: devuelve una propuesta que el tramitador revisa y guarda.
 */
import type { DeliveryFormData, DeliveryFormField } from "@cde/shared";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** Número de un campo: «1,850.00», «1.850,00», «6.00 m», «73.20 (12 %)», «0.45 / 0.80». */
export function parseNumber(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const numbers = (text.match(/-?\d[\d.,]*/g) ?? []).map(normalize).filter((n) => n !== null);
  if (numbers.length === 0) return null;
  // «0.45 / 0.80» (promedio / máximo): vale el máximo.
  if (text.includes("/")) return Math.max(...numbers);
  return numbers[0]!;
}

/** Porcentaje entre paréntesis («73.20 (12 %)» → 12) o el número si no lo hay. */
function parsePercent(raw: string): number | null {
  const inParens = raw.match(/\(\s*(-?\d[\d.,]*)\s*%?\s*\)/);
  return inParens ? normalize(inParens[1]!) : parseNumber(raw.replace("%", ""));
}

function normalize(token: string): number | null {
  let t = token.replace(/[.,]$/, "");
  const lastDot = t.lastIndexOf(".");
  const lastComma = t.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // El separador que va último es el decimal.
    t = lastDot > lastComma ? t.replace(/,/g, "") : t.replace(/\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    // Solo comas: decimal si lleva 1 o 2 cifras detrás («6,5»); miles si lleva 3 («1,850»).
    t = /,\d{3}$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  }
  const value = Number(t);
  return Number.isFinite(value) ? value : null;
}

type Fields = Map<string, string>;

/** Campo por nombre exacto, o por prefijo y sufijo («Dormitorios…_3»). */
function field(fields: Fields, name: string | RegExp, suffix?: string): string | null {
  for (const [key, value] of fields) {
    const hit =
      typeof name === "string"
        ? suffix === undefined
          ? key === name
          : key.startsWith(name) && (key.match(/_(\d+)$/)?.[0] ?? "") === suffix
        : name.test(key);
    if (hit && value.trim()) return value;
  }
  return null;
}

const ROOMS = "Dormitorios";
const HEIGHTS = "Medida desde el NPT";

/** Mapa campo digital → cómo leerlo del PDF. */
const MAP: Record<DeliveryFormField, (f: Fields) => number | null> = {
  area_solar_m2: (f) => num(field(f, "Text1") ?? field(f, /^.rea del Solar .rea Total/)),
  solares: () => null,
  huella_m2: (f) => num(field(f, /^Area m.30$/)),
  construccion_total_m2: (f) => num(field(f, /^Area m.45$/) ?? field(f, "Text24")),
  area_verde_m2: (f) => num(field(f, /^Area m.45_2$/)),
  rodamiento_m2: (f) => num(field(f, /^Area m.25$/)),
  niveles: (f) => {
    const first = field(f, HEIGHTS, "");
    const second = field(f, HEIGHTS, "_2");
    if (first === null) return null;
    return second === null ? 1 : 2;
  },
  altura_cumbrera_m: (f) => num(field(f, HEIGHTS, "_7")),
  // Altura del NPT sobre el terreno: el relleno (promedio / máximo), vale el máximo.
  npt_m: (f) => num(field(f, HEIGHTS, "_6")),
  retiro_frontal_m: (f) => num(field(f, "Text2") ?? field(f, "Text32")),
  retiro_lateral_izq_m: (f) => num(field(f, "Text3") ?? field(f, "Text30")),
  retiro_lateral_der_m: (f) => num(field(f, "Text4") ?? field(f, "Text29")),
  retiro_posterior_m: (f) => num(field(f, "Text5") ?? field(f, "Text31")),
  techo_plano_pct: (f) => {
    const flat = field(f, "Text16");
    return flat === null ? null : parsePercent(flat);
  },
  pendiente_principal_grados: (f) => num(field(f, "Text17")),
  pendiente_secundaria_grados: (f) => num(field(f, "Text18")),
  dormitorios: (f) => num(field(f, ROOMS, "")),
  estacionamientos: (f) => num(field(f, ROOMS, "_3")),
  estacionamientos_techados: (f) => num(field(f, ROOMS, "_4")),
};

function num(raw: string | null): number | null {
  return raw === null ? null : parseNumber(raw);
}

/**
 * Lista de documentos del §5 del 01.01 (casillas «Check Box39»…«Check Box54», comprobadas contra
 * la plantilla y el ejemplo F-27). Las que vienen sin marcar son documentos que faltan (D4).
 */
const CHECKLIST: [field: string, label: string][] = [
  ["Check Box39", "Formulario de entrega"],
  ["Check Box40", "Carta de autorización del propietario"],
  ["Check Box41", "Índice de contenidos"],
  ["Check Box42", "Planta de localización, ubicación y curvas de nivel"],
  ["Check Box43", "Planta de conjunto de techos"],
  ["Check Box44", "Planta de cálculo de áreas"],
  ["Check Box45", "Plantas amuebladas por nivel"],
  ["Check Box46", "Plantas dimensionadas por nivel"],
  ["Check Box47", "Plano de paisajismo"],
  ["Check Box48", "Elevaciones (×4)"],
  ["Check Box49", "Secciones transversales y longitudinales"],
  ["Check Box50", "Materiales de recubrimiento de las fachadas"],
  ["Check Box51", "Perspectivas 3D"],
  ["Check Box52", "Libreto PDF de 11×17 pulgadas"],
  ["Check Box53", "Libreto PDF de 36×24 pulgadas"],
  ["Check Box54", "Set de planos en DWG"],
];

export interface Form0101Reading {
  data: DeliveryFormData;
  /** Campos del formulario digital que se encontraron en el PDF. */
  read: DeliveryFormField[];
  /** El PDF no tiene campos de formulario (escaneado o aplanado). */
  noFields: boolean;
  /** Documentos de la lista §5 que el 01.01 no marca como entregados. */
  missingDocuments: string[];
}

/** Lee los campos del PDF 01.01 y los traduce al formulario digital. */
export async function readForm0101(pdf: Uint8Array): Promise<Form0101Reading> {
  const task = getDocument({ data: pdf, verbosity: 0 });
  const doc = await task.promise;
  const fields: Fields = new Map();
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      // Anotaciones de cada página: más robusto que getFieldObjects() con AcroForm dañados.
      for (const a of (await page.getAnnotations()) as {
        subtype: string;
        fieldName?: string;
        fieldValue?: unknown;
      }[]) {
        if (a.subtype !== "Widget" || !a.fieldName) continue;
        const value = Array.isArray(a.fieldValue) ? a.fieldValue.join(" ") : a.fieldValue;
        if (typeof value === "string" && value !== "Off" && !fields.has(a.fieldName)) {
          fields.set(a.fieldName, value);
        }
      }
    }
  } finally {
    await task.destroy();
  }
  const data: DeliveryFormData = {};
  const read: DeliveryFormField[] = [];
  for (const [key, reader] of Object.entries(MAP) as [
    DeliveryFormField,
    (f: Fields) => number | null,
  ][]) {
    const value = reader(fields);
    if (value !== null && value >= 0) {
      data[key] = value;
      read.push(key);
    }
  }
  const missingDocuments =
    fields.size === 0
      ? []
      : CHECKLIST.filter(([name]) => !fields.has(name)).map(([, label]) => label);
  return { data, read, noFields: fields.size === 0, missingDocuments };
}
