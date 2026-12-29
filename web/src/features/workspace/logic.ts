import {
  SLOT_GROUP_LABELS,
  type DocumentSlot,
  type SlotGroup,
  type SlotRule,
  type SlotStage,
  type SlotStageInfo,
  type SlotStatus,
  type SlotWaiver,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

/** Una hoja: sus espacios (PDF y DWG, o uno solo) con su regla y su «no aplica». */
export interface SlotSheet {
  id: string;
  stage: SlotStage;
  group: SlotGroup;
  sheetKey: string;
  label: string;
  rule: SlotRule;
  repeatable: boolean;
  instanceId: string | null;
  waiver: SlotWaiver | null;
  slots: DocumentSlot[];
}

export interface SlotGroupView {
  group: SlotGroup;
  label: string;
  subtitle: string;
  icon: string;
  sheets: SlotSheet[];
  /** Hojas que cuentan para aprobar (obligatorias o «si aplica» sin marcar) y cuántas están. */
  need: number;
  done: number;
}

export const GROUP_META: Record<SlotGroup, { icon: string; subtitle: string }> = {
  principales: { icon: "description", subtitle: "Formulario, levantamiento, planta general" },
  arquitectonicos: { icon: "apartment", subtitle: "Plantas por nivel, elevaciones, secciones" },
  ingenierias: { icon: "engineering", subtitle: "Estructural, eléctrico, sanitario (PDF + DWG)" },
  adicionales: { icon: "photo_library", subtitle: "Imágenes, renders, DWG extras, modelo BIM" },
};

export const STAGE_LABELS: Record<SlotStage, string> = {
  anteproyecto: "Anteproyecto",
  planos_tecnicos: "Planos técnicos",
};

export const FORMAT_ICON: Record<DocumentSlot["format"], string> = {
  pdf: "picture_as_pdf",
  dwg: "design_services",
  ifc: "deployed_code",
  imagen: "image",
};

export const FORMAT_LABEL: Record<DocumentSlot["format"], string> = {
  pdf: "PDF",
  dwg: "DWG",
  ifc: "IFC",
  imagen: "Imagen",
};

export const STATUS_VIEW: Record<SlotStatus, { label: string; tone: StatusTone; icon: string }> = {
  falta: { label: "Falta", tone: "danger", icon: "upload_file" },
  borrador: { label: "Borrador", tone: "neutral", icon: "draft" },
  en_revision: { label: "En revisión", tone: "warning", icon: "rate_review" },
  observado: { label: "Observado", tone: "danger", icon: "error" },
  aprobado: { label: "Sellado", tone: "success", icon: "verified" },
  para_cruce: { label: "Para cruce", tone: "info", icon: "compare_arrows" },
  desactualizado: { label: "Desactualizado", tone: "warning", icon: "update" },
  cargado: { label: "Cargado", tone: "neutral", icon: "check" },
  no_aplica: { label: "No aplica", tone: "neutral", icon: "block" },
  no_exigido: { label: "No se exigía", tone: "neutral", icon: "remove" },
  opcional: { label: "Opcional", tone: "neutral", icon: "add" },
};

/** Estados que todavía frenan la aprobación de la hoja. */
const PENDING: SlotStatus[] = ["falta", "desactualizado"];

/**
 * Con la obra autorizada, una etapa de planos en curso es una modificación abierta: los planos
 * aprobados admiten versión nueva (la base de datos la vincula a la modificación y decide quién
 * carga: quien tramita y, desde 0084, también el contratista).
 */
export function isModifyingPhase(phase: string): boolean {
  return phase === "inicio_obra" || phase === "obra_activa";
}

export const slotId = (slot: Pick<DocumentSlot, "key" | "instance_id">) =>
  `${slot.key}|${slot.instance_id ?? ""}`;

/** Hojas de una etapa en el orden que da la base (grupo, orden, nivel). */
export function sheetsOf(slots: DocumentSlot[], stage: SlotStage): SlotSheet[] {
  const sheets: SlotSheet[] = [];
  const byId = new Map<string, SlotSheet>();
  for (const slot of slots) {
    if (slot.stage !== stage) continue;
    const id = `${slot.stage}|${slot.sheet_key}|${slot.instance_id ?? ""}`;
    let sheet = byId.get(id);
    if (!sheet) {
      sheet = {
        id,
        stage: slot.stage,
        group: slot.group,
        sheetKey: slot.sheet_key,
        label: slot.label,
        rule: slot.rule,
        repeatable: slot.repeatable,
        instanceId: slot.instance_id,
        waiver: slot.waiver,
        slots: [],
      };
      byId.set(id, sheet);
      sheets.push(sheet);
    }
    sheet.slots.push(slot);
  }
  return sheets;
}

export function sheetCounts(sheet: SlotSheet): boolean {
  return sheet.rule !== "opcional" && !sheet.waiver && !sheet.slots.some((s) => s.multiple);
}

export function sheetDone(sheet: SlotSheet): boolean {
  return sheet.slots.every((slot) => !PENDING.includes(slot.status));
}

export function groupsOf(slots: DocumentSlot[], stage: SlotStage): SlotGroupView[] {
  const sheets = sheetsOf(slots, stage);
  const order: SlotGroup[] = ["principales", "arquitectonicos", "ingenierias", "adicionales"];
  return order
    .map((group) => {
      const inGroup = sheets.filter((sheet) => sheet.group === group);
      const counted = inGroup.filter(sheetCounts);
      return {
        group,
        label: SLOT_GROUP_LABELS[group],
        subtitle: subtitleOf(inGroup) || GROUP_META[group].subtitle,
        icon: GROUP_META[group].icon,
        sheets: inGroup,
        need: counted.length,
        done: counted.filter(sheetDone).length,
      };
    })
    .filter((group) => group.sheets.length > 0);
}

/** «Planta 1er nivel, Elevaciones, Secciones…»: lo que trae el grupo en esta etapa. */
function subtitleOf(sheets: SlotSheet[]): string {
  const labels = [...new Set(sheets.filter((s) => !s.instanceId).map((s) => s.label))];
  return labels.slice(0, 3).join(", ") + (labels.length > 3 ? "…" : "");
}

/**
 * Etapa que se muestra arriba: la que está en curso; si no hay, la última cerrada (solo lectura);
 * si tampoco, la primera por venir. Las demás cerradas van plegadas al final.
 */
export function chooseStage(stages: SlotStageInfo[]): {
  current: SlotStageInfo | null;
  previous: SlotStageInfo[];
} {
  const current =
    stages.find((s) => s.state === "actual") ??
    [...stages].reverse().find((s) => s.state === "cerrada") ??
    stages.find((s) => s.state === "futura") ??
    null;
  const previous = stages.filter((s) => s.state === "cerrada" && s !== current);
  return { current, previous };
}

/** Primer espacio con documento de la etapa (preferido el PDF), para abrirlo de entrada. */
export function firstWithDocument(
  slots: DocumentSlot[],
  stage: SlotStage | undefined,
  /** Quien dictamina abre primero lo suyo: estas categorías, y lo pendiente de dictamen. */
  reviewCategories?: readonly string[],
): DocumentSlot | undefined {
  const inStage = slots.filter((slot) => slot.stage === stage && slot.documents.length > 0);
  const pdfs = inStage.filter((slot) => slot.format === "pdf");
  if (reviewCategories) {
    const own = pdfs.filter((slot) => reviewCategories.includes(slot.category));
    const pending = own.find((slot) => slot.status === "en_revision");
    if (pending ?? own[0]) return pending ?? own[0];
  }
  return pdfs[0] ?? inStage[0];
}

/** Texto de ayuda de una tarjeta vacía. */
export function emptyHint(slot: DocumentSlot): string {
  if (slot.hint) return slot.hint;
  if (slot.rule === "obligatorio") return "Obligatorio para aprobar · clic o arrastre";
  if (slot.rule === "condicional") return "Si aplica · clic o arrastre";
  return "Opcional · clic o arrastre";
}

/** Valor del atributo `accept` del selector de archivos para un espacio. */
export function acceptOf(slot: DocumentSlot): string {
  return slot.extensions.map((ext) => `.${ext}`).join(",");
}
