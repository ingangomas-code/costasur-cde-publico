import {
  STAGE_PACKAGES,
  type DocumentCategory,
  type ProcedureTrack,
  type ProjectPhase,
  type WorkflowStage,
} from "@cde/shared";
import { PHASE_LABELS, phaseAfterAuthorization } from "../projects/labels";

/*
 * Etapas de revisión documental. Las reglas reales viven en app.submit_workflow_review
 * (fase del expediente, categoría del documento y rol del revisor); aquí solo se reflejan para
 * que la UI muestre lo que corresponde y no ofrezca decisiones que la BD rechazaría.
 */

/** Etapas que decide Revisión Técnica según la fase del expediente. */
export type ArchitectureStage = Extract<
  WorkflowStage,
  "autorizacion" | "anteproyecto" | "planos_tecnicos" | "modificacion"
>;

const STAGE_BY_PHASE: Partial<Record<ProjectPhase, ArchitectureStage>> = {
  autorizacion_inicial: "autorizacion",
  anteproyecto: "anteproyecto",
  planos_tecnicos: "planos_tecnicos",
};

/**
 * Etapa de revisión de Arquitectura para la fase; null si la fase no admite revisión. Con la
 * obra activa y una modificación abierta (R3.4), se revisan sus nuevas versiones.
 */
export function reviewStageForPhase(
  phase: ProjectPhase,
  modifying = false,
): ArchitectureStage | null {
  if (phase === "obra_activa" && modifying) return "modificacion";
  return STAGE_BY_PHASE[phase] ?? null;
}

/** Categorías que admite cada etapa (mismas listas que app.submit_workflow_review). */
export const STAGE_CATEGORIES: Record<ArchitectureStage, readonly DocumentCategory[]> = {
  autorizacion: ["autorizacion"],
  anteproyecto: STAGE_PACKAGES.anteproyecto,
  planos_tecnicos: STAGE_PACKAGES.planos_tecnicos,
  modificacion: STAGE_PACKAGES.planos_tecnicos,
};

export const STAGE_LABELS: Record<WorkflowStage, string> = {
  autorizacion: "Carta de autorización",
  anteproyecto: "Anteproyecto y documentación arquitectónica",
  planos_tecnicos: "Planos técnicos",
  legal: "Validación legal",
  inicio_obra: "Inicio de obra",
  modificacion: "Modificación con obra iniciada",
};

/**
 * Qué pasa con el expediente si Revisión Técnica aprueba en esta etapa. Desde la migración 0012,
 * aprobar publica el documento y la etapa se cierra sola cuando el paquete está completo
 * (ver «Para cerrar la etapa»).
 */
export const STAGE_APPROVAL_EFFECT: Record<ArchitectureStage, string> = {
  autorizacion: "Aprobar la carta activa al profesional y pasa el expediente a anteproyecto.",
  anteproyecto:
    "Aprobar publica este documento. Cuando no falte nada en «Para cerrar la etapa», el anteproyecto pasa al Comité de Diseño.",
  planos_tecnicos:
    "Aprobar publica este plano. Los planos técnicos pasan a inicio de obra cuando no falte nada en «Para cerrar la etapa».",
  modificacion:
    "Aprobar publica la nueva versión: pasa a ser la vigente en obra. La modificación se cierra cuando no queda nada en revisión; la obra no se detiene.",
};

// ---- Bandeja de Revisión Técnica ---------------------------------------------------------------

/** Filtros de la bandeja del MVP (RevisionTecnicaProyectos). */
export const REVIEW_FILTERS = [
  "Todos",
  "Carta pendiente",
  "Anteproyecto",
  "Comité de Diseño",
  "Planos técnicos",
] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];

const FILTER_PHASE: Record<Exclude<ReviewFilter, "Todos">, ProjectPhase> = {
  "Carta pendiente": "autorizacion_inicial",
  Anteproyecto: "anteproyecto",
  "Comité de Diseño": "revision_tecnica",
  "Planos técnicos": "planos_tecnicos",
};

/** Texto de fase con el que la bandeja del MVP etiqueta cada tarjeta. */
export const REVIEW_PHASE_LABELS: Partial<Record<ProjectPhase, string>> = {
  autorizacion_inicial: "Carta pendiente",
  anteproyecto: "Anteproyecto",
  revision_tecnica: "Comité de Diseño",
  directorio: "Directorio",
  planos_tecnicos: "Planos técnicos",
  inicio_obra: "Inicio de obra",
  obra_activa: "Obra activa",
  cierre: "Cierre",
  archivo: "Archivo",
};

export function reviewPhaseLabel(phase: ProjectPhase): string {
  return REVIEW_PHASE_LABELS[phase] ?? phase.replaceAll("_", " ");
}

export function matchesReviewFilter(project: { phase: ProjectPhase }, filter: ReviewFilter) {
  return filter === "Todos" || project.phase === FILTER_PHASE[filter];
}

// ---- Documentos de una etapa ---------------------------------------------------------------------

interface StageDocument {
  category: DocumentCategory;
  current_version: { id: string; cde_state: string } | null;
}

/** Documentos de las categorías dadas con versión vigente, en el orden de las categorías. */
export function stageDocuments<T extends StageDocument>(
  documents: T[],
  categories: DocumentCategory[],
) {
  return documents
    .filter(
      (document) => document.current_version !== null && categories.includes(document.category),
    )
    .sort((a, b) => categories.indexOf(a.category) - categories.indexOf(b.category));
}

/** La BD solo admite decidir sobre la versión vigente sometida (estado CDE «shared»). */
export function isAwaitingDecision(document: StageDocument): boolean {
  return document.current_version?.cde_state === "shared";
}

/** Efecto de aprobar en la etapa, según la vía del expediente (la carta no siempre lleva a anteproyecto). */
export function approvalEffect(stage: ArchitectureStage, track?: ProcedureTrack | null): string {
  if (stage === "autorizacion" && track && track !== "mayor") {
    const next = PHASE_LABELS[phaseAfterAuthorization(track)].toLowerCase();
    return `Aprobar la carta activa al profesional y pasa el expediente a ${next}.`;
  }
  return STAGE_APPROVAL_EFFECT[stage];
}
