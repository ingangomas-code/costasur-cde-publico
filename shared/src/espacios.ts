// Espacios documentales (migración 0086): cargas por espacio en lugar de cargas generales.
// Cada documento esperado de una etapa tiene su espacio; el PDF se revisa y se sella, y el DWG
// es solo para verificación y cruce.

export type SlotStage = "anteproyecto" | "planos_tecnicos";
export type SlotStageState = "actual" | "cerrada" | "futura";
export type SlotGroup = "principales" | "arquitectonicos" | "ingenierias" | "adicionales";
export type SlotFormat = "pdf" | "dwg" | "ifc" | "imagen";
export type SlotRule = "obligatorio" | "condicional" | "opcional";

/** Estado de un espacio. «no_exigido»: la etapa ya pasó sin ese documento (no frena nada). */
export type SlotStatus =
  | "falta"
  | "borrador"
  | "en_revision"
  | "observado"
  | "aprobado"
  | "para_cruce"
  | "desactualizado"
  | "cargado"
  | "no_aplica"
  | "no_exigido"
  | "opcional";

export interface SlotDocument {
  id: string;
  title: string;
  cde_state: "wip" | "shared" | "published" | "archive";
  version_id: string;
  version_number: number;
  filename: string;
  mime_type: string;
  uploaded_at: string;
  rejection_reason: string | null;
  open_annotations: number;
}

export interface SlotWaiver {
  reason: string;
  waived_at: string;
  waived_by: string | null;
}

export interface DocumentSlot {
  key: string;
  stage: SlotStage;
  stage_state: SlotStageState;
  group: SlotGroup;
  sheet_key: string;
  label: string;
  format: SlotFormat;
  extensions: string[];
  category: string;
  rule: SlotRule;
  multiple: boolean;
  repeatable: boolean;
  /** Nivel añadido («Añadir otro nivel») al que pertenece el espacio. */
  instance_id: string | null;
  hint: string | null;
  sort: number;
  status: SlotStatus;
  waiver: SlotWaiver | null;
  /** En un DWG: la versión del PDF de la misma hoja (para saber si está al día). */
  pdf_version: number | null;
  documents: SlotDocument[];
  can_upload: boolean;
}

export interface SlotStageInfo {
  stage: SlotStage;
  state: SlotStageState;
  can_waive: boolean;
  can_revoke_waiver: boolean;
  can_add_level: boolean;
}

export interface ProjectSlots {
  project_id: string;
  project_type: string;
  phase: string;
  stages: SlotStageInfo[];
  slots: DocumentSlot[];
  /** Qué falta para aprobar la etapa en curso, en frases cortas. */
  missing: string[];
  /** Documentos de las etapas de planos que no ocupan un espacio (cargas anteriores). */
  unassigned: { id: string; title: string; category: string; cde_state: string }[];
}

export const SLOT_GROUP_LABELS: Record<SlotGroup, string> = {
  principales: "Documentos principales",
  arquitectonicos: "Planos arquitectónicos",
  ingenierias: "Planos de ingenierías",
  adicionales: "Archivos adicionales",
};
