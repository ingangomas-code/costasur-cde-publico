import type { DocumentCategory, ProjectPhase, ProjectType } from "@cde/shared";
import type { DocumentWithCurrent } from "../documents/api";

/*
 * Juego de planos del arquitecto (PlanSetViewer y ArchitectAnteprojectUploadPanel del MVP):
 * hojas predefinidas del anteproyecto y disciplinas de los planos técnicos. Las categorías son
 * las de la BD (documents.category); qué se puede cargar en cada fase lo decide
 * app.can_upload_category, y estas reglas solo bloquean los botones igual que el MVP.
 */

export type PlanView = "anteproyecto" | "planos_tecnicos";

export interface PlanSheet {
  key: string;
  label: string;
  description: string;
  category: DocumentCategory;
  icon: string;
  formats: string;
  accept: string;
  /** Hojas que comparten categoría se distinguen por el título. */
  aliases?: string[];
  /** Se puede subir pero no es obligatoria ni frena la etapa (p. ej. paisajismo en anteproyecto). */
  optional?: boolean;
}

/** Planos: PDF, DWG o DXF (el DWG se convierte en el servidor para verse y medirse). */
const CAD_ACCEPT = ".pdf,.dwg,.dxf";

export const ANTEPROJECT_SHEETS: PlanSheet[] = [
  {
    key: "formulario_entrega",
    label: "Formulario de Entrega (01.01)",
    description: "Formulario CSD-PLD-FOR-01.01 firmado: datos del solar, áreas y checklist",
    category: "formulario_entrega",
    icon: "assignment",
    formats: "PDF",
    accept: ".pdf",
  },
  {
    key: "calculo_areas",
    label: "Plano de cálculo de áreas",
    description: "Área de terreno, huella, construcción, área verde y rodamiento",
    category: "calculo_areas",
    icon: "square_foot",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "curvas_nivel",
    label: "Curvas de nivel",
    description: "Topografía, niveles y referencias del terreno",
    category: "curvas_nivel",
    icon: "terrain",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "planta_conjunto",
    label: "Planta de conjunto",
    description: "Implantación general de la villa y el solar",
    category: "planta_conjunto",
    icon: "grid_view",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "planta_nivel_1",
    label: "Planta arquitectónica · 1er nivel",
    description: "Planta baja o primer nivel",
    category: "planta_nivel",
    icon: "layers",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
    aliases: ["1er", "primer", "nivel 1", "planta baja"],
  },
  {
    key: "planta_nivel_2",
    label: "Planta arquitectónica · 2do nivel",
    description: "Niveles superiores y cubiertas",
    category: "planta_nivel",
    icon: "layers",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
    aliases: ["2do", "segundo", "nivel 2"],
  },
  {
    key: "sotano",
    label: "Planta de sótano",
    description: "Sótano, si el proyecto lo incluye",
    category: "planta_nivel",
    icon: "foundation",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
    aliases: ["sótano", "sotano"],
  },
  {
    key: "elevaciones",
    label: "Elevaciones",
    description: "Fachadas y elevaciones principales",
    category: "elevaciones",
    icon: "view_stream",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "secciones",
    label: "Secciones",
    description: "Cortes longitudinales y transversales",
    category: "secciones",
    icon: "vertical_split",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "planta_techos",
    label: "Planta de conjunto de techos",
    description: "Georreferenciada, con porcentaje de techos inclinados y planos",
    category: "planta_techos",
    icon: "roofing",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "materiales_fachada",
    label: "Materiales de fachada",
    description: "Especificación de materiales de recubrimiento",
    category: "materiales_fachada",
    icon: "palette",
    formats: "PDF",
    accept: ".pdf",
  },
  {
    key: "perspectivas",
    label: "Perspectivas 3D",
    description: "Renders o isométricas",
    category: "perspectivas",
    icon: "view_in_ar",
    formats: "PDF o imagen",
    accept: ".pdf,.png,.jpg,.jpeg",
  },
  {
    key: "equipos_auxiliares",
    label: "Equipos auxiliares",
    description: "Ubicación y ocultamiento de equipos mecánicos",
    category: "equipos_auxiliares",
    icon: "hvac",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "contexto_colindantes",
    label: "Contexto y colindantes",
    description: "Relación con las propiedades vecinas",
    category: "contexto_colindantes",
    icon: "holiday_village",
    formats: "PDF",
    accept: ".pdf,.png,.jpg,.jpeg",
  },
  {
    key: "paisajismo_anteproyecto",
    label: "Plano de paisajismo",
    description: "Especies y árboles existentes (opcional en esta etapa)",
    category: "paisajismo",
    icon: "park",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
    optional: true,
  },
  {
    key: "anteproyecto",
    label: "Anteproyecto general",
    description: "Documento rector del anteproyecto",
    category: "anteproyecto",
    icon: "architecture",
    formats: "PDF",
    accept: ".pdf",
  },
  {
    key: "memoria_descriptiva",
    label: "Memoria descriptiva",
    description: "Criterios, alcance y descripción arquitectónica",
    category: "memoria_descriptiva",
    icon: "description",
    formats: "PDF o DOCX",
    accept: ".pdf,.docx",
  },
];

export const TECHNICAL_SHEETS: PlanSheet[] = [
  {
    key: "arquitectonico",
    label: "Planos arquitectónicos",
    description: "Arquitectura",
    category: "arquitectonico",
    icon: "architecture",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "estructural",
    label: "Planos estructurales",
    description: "Los aprueba Arquitectura (Departamento de Diseño): no basta con depositarlos",
    category: "estructural",
    icon: "foundation",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "electrico",
    label: "Planos eléctricos",
    description: "Electricidad",
    category: "electrico",
    icon: "bolt",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "hidrosanitario",
    label: "Planos hidrosanitarios",
    description: "Hidrosanitaria",
    category: "hidrosanitario",
    icon: "plumbing",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "climatizacion",
    label: "Climatización",
    description: "Climatización",
    category: "climatizacion",
    icon: "ac_unit",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
  {
    key: "paisajismo",
    label: "Paisajismo",
    description: "Paisajismo",
    category: "paisajismo",
    icon: "park",
    formats: "PDF o DWG",
    accept: CAD_ACCEPT,
  },
];

/** Modelo BIM (IFC): opcional en anteproyecto y planos técnicos; se ve en 3D (ADR 0014). */
const BIM_SHEET: PlanSheet = {
  key: "modelo_bim",
  label: "Modelo BIM",
  description: "Opcional: el modelo 3D del proyecto",
  category: "modelo_bim",
  icon: "view_in_ar",
  formats: "IFC",
  accept: ".ifc",
  optional: true,
};
ANTEPROJECT_SHEETS.push(BIM_SHEET);
TECHNICAL_SHEETS.push(BIM_SHEET);

export const ANNEX_CATEGORY: DocumentCategory = "anexos";

export const SHEETS: Record<PlanView, PlanSheet[]> = {
  anteproyecto: ANTEPROJECT_SHEETS,
  planos_tecnicos: TECHNICAL_SHEETS,
};

/** Categorías de cada vista (para el DocumentCenter de la vista). */
export const VIEW_CATEGORIES: Record<PlanView, DocumentCategory[]> = {
  anteproyecto: [...new Set([...ANTEPROJECT_SHEETS.map((s) => s.category), ANNEX_CATEGORY])],
  planos_tecnicos: [...new Set([...TECHNICAL_SHEETS.map((s) => s.category), "cad" as const])],
};

const AFTER_TECHNICAL: ProjectPhase[] = [
  "planos_tecnicos",
  "inicio_obra",
  "obra_activa",
  "cierre",
  "archivo",
];

export interface ArchitectGates {
  /** Carta de autorización: solo en autorización inicial. */
  letter: boolean;
  /** Puede cargar las hojas del anteproyecto (y anexos). */
  anteproyecto: boolean;
  /** Puede cargar la memoria descriptiva. */
  memoria: boolean;
  /** Puede cargar los planos técnicos por disciplina. */
  planosTecnicos: boolean;
  /** La pestaña de planos técnicos se puede consultar. */
  technicalVisible: boolean;
}

export function architectGates(phase: ProjectPhase, modifying = false): ArchitectGates {
  // Paisajismo: anteproyecto (opcional) y planos técnicos, como app.can_upload_category.
  // R3.4: con la obra activa y una modificación abierta, nuevas versiones del juego ejecutivo.
  const modification = phase === "obra_activa" && modifying;
  return {
    letter: phase === "autorizacion_inicial",
    anteproyecto: phase === "anteproyecto",
    memoria: phase === "anteproyecto" || phase === "planos_tecnicos" || modification,
    planosTecnicos: phase === "planos_tecnicos" || modification,
    technicalVisible: AFTER_TECHNICAL.includes(phase),
  };
}

/** ¿Se puede cargar (v1 o nueva versión) esta hoja en la fase actual? */
export function canUploadSheet(sheet: PlanSheet, phase: ProjectPhase, modifying = false): boolean {
  const gates = architectGates(phase, modifying);
  if (sheet.category === "memoria_descriptiva") return gates.memoria;
  if (sheet.category === "paisajismo") return gates.anteproyecto || gates.planosTecnicos;
  if (sheet.category === "modelo_bim") return gates.anteproyecto || gates.planosTecnicos;
  if (TECHNICAL_SHEETS.includes(sheet)) return gates.planosTecnicos;
  return gates.anteproyecto;
}

/**
 * Documento que ocupa cada hoja predefinida. Las hojas con alias (varias por categoría) se
 * reconocen por el título; las demás toman el primer documento de su categoría.
 */
export function matchSheets(
  sheets: PlanSheet[],
  documents: DocumentWithCurrent[],
): { sheet: PlanSheet; document: DocumentWithCurrent | null }[] {
  const used = new Set<string>();
  const byTitle = (sheet: PlanSheet, document: DocumentWithCurrent) => {
    const title = document.title.toLowerCase();
    return (
      title === sheet.label.toLowerCase() ||
      Boolean(sheet.aliases?.some((alias) => title.includes(alias)))
    );
  };
  const rows = sheets.map((sheet) => {
    const candidates = documents.filter(
      (document) => document.category === sheet.category && document.cde_state !== "archive",
    );
    const found = sheet.aliases
      ? candidates.find((document) => byTitle(sheet, document))
      : (candidates.find((document) => byTitle(sheet, document)) ??
        candidates.find((document) => !used.has(document.id)));
    if (found) used.add(found.id);
    return { sheet, document: found ?? null };
  });
  return rows;
}

/** Documentos de la vista que no ocupan una hoja predefinida («Otras hojas cargadas»). */
export function extraDocuments(
  view: PlanView,
  documents: DocumentWithCurrent[],
): DocumentWithCurrent[] {
  const matched = new Set(
    matchSheets(SHEETS[view], documents).flatMap(({ document }) => (document ? [document.id] : [])),
  );
  return documents.filter(
    (document) => VIEW_CATEGORIES[view].includes(document.category) && !matched.has(document.id),
  );
}

/** Hoja «a la medida» para un documento cargado que no ocupa una hoja predefinida. */
export function extraSheet(document: DocumentWithCurrent): PlanSheet {
  return {
    key: document.id,
    label: document.title,
    description: "",
    category: document.category,
    icon: "draft",
    formats: "",
    accept: "",
  };
}

/**
 * Hojas que pide cada tipo de trámite (G3). En paneles solares la etapa de planos técnicos
 * solo exige el plano eléctrico (con el contrato de energía y la ficha de paneles): las demás
 * disciplinas quedan como opcionales y plegadas para no confundir a quien tramita.
 */
export function sheetsForType(
  view: PlanView,
  projectType?: ProjectType | null,
): { main: PlanSheet[]; optional: PlanSheet[] } {
  const sheets = SHEETS[view];
  if (view === "planos_tecnicos" && projectType === "paneles_solares") {
    return {
      main: sheets.filter((s) => s.category === "electrico"),
      optional: sheets.filter((s) => s.category !== "electrico"),
    };
  }
  return { main: sheets, optional: [] };
}
