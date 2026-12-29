import type { ProjectPhase } from "@cde/shared";
import type { ContractorRequest } from "../works/types";

/*
 * Operaciones del contratista (ContractorWorkflows del MVP). Los botones se bloquean por fase
 * como en el MVP; la decisión real la toman las funciones app.* de la BD:
 *  - inicio de obra: app.create_contractor_request exige la fase inicio_obra y una sola
 *    solicitud en trámite;
 *  - inspecciones y vaciados: la misma función exige obra activa;
 *  - bitácora: app.add_logbook_entry solo en obra activa;
 *  - incidencias: app.report_incident en cualquier fase salvo archivo.
 */

export type ContractorAction = "inicio_obra" | "inspeccion" | "bitacora" | "incidencia";

/** Solicitud en trámite: aún no resuelta por Control de Obras. */
const OPEN_STATUSES: ContractorRequest["status"][] = [
  "draft",
  "submitted",
  "in_review",
  "scheduled",
];

export function hasOpenStartRequest(requests: ContractorRequest[] | undefined): boolean {
  return Boolean(
    requests?.some(
      (request) => request.request_type === "inicio_obra" && OPEN_STATUSES.includes(request.status),
    ),
  );
}

export interface ContractorGates {
  inicio_obra: boolean;
  inspeccion: boolean;
  bitacora: boolean;
  incidencia: boolean;
  /** Hay una solicitud de inicio de obra esperando a Control de Obras. */
  startPending: boolean;
}

export function contractorGates(
  phase: ProjectPhase,
  requests?: ContractorRequest[],
): ContractorGates {
  const startPending = hasOpenStartRequest(requests);
  return {
    inicio_obra: phase === "inicio_obra" && !startPending,
    inspeccion: phase === "obra_activa",
    bitacora: phase === "obra_activa",
    incidencia: ["inicio_obra", "obra_activa", "cierre"].includes(phase),
    startPending,
  };
}

/** Motivo del bloqueo de cada acción (textos del MVP). */
export function blockedReason(action: ContractorAction, gates: ContractorGates): string | null {
  if (gates[action]) return null;
  switch (action) {
    case "inicio_obra":
      return gates.startPending
        ? "La solicitud de inicio de obra está en revisión por Control de Obras."
        : "Inicio de obra se habilita después de la autorización del contratista y la aprobación completa de planos técnicos.";
    case "inspeccion":
      return "Las inspecciones estarán disponibles cuando Control de Obras apruebe el inicio y la obra quede activa.";
    case "bitacora":
      return "La bitácora se habilita cuando Control de Obras aprueba el inicio y la obra queda activa.";
    case "incidencia":
      return "Las incidencias se reportan desde el inicio de obra.";
  }
}

/** Estado de la tarjeta del MVP: «En revisión» si hay inicio de obra en trámite. */
export function contractorCardStatus(
  operationalStatus: string,
  startPending: boolean,
  label: (status: string) => string,
): string {
  if (startPending || ["en_revision", "pendiente_inspeccion"].includes(operationalStatus))
    return "En revisión";
  return label(operationalStatus);
}

// ---- Formularios ------------------------------------------------------------------------

export interface WorkflowFormState {
  requestType: "inspeccion_tecnica" | "inspeccion_topografica" | "vaciado_hormigon";
  requestedDate: string;
  title: string;
  description: string;
  progress: string;
  weather: string;
  severity: "low" | "medium" | "high" | "critical";
}

export type WorkflowFormErrors = Partial<Record<keyof WorkflowFormState, string>>;

/** Formulario vacío. El avance estimado de la bitácora es opcional y parte vacío. */
export function emptyWorkflowForm(): WorkflowFormState {
  return {
    requestType: "inspeccion_tecnica",
    requestedDate: "",
    title: "",
    description: "",
    progress: "",
    weather: "",
    severity: "medium",
  };
}

/** Fecha local YYYY-MM-DD (la bitácora no admite fechas futuras). */
export function todayIso(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function validateWorkflowForm(
  action: ContractorAction,
  form: WorkflowFormState,
  today = todayIso(),
): WorkflowFormErrors {
  const errors: WorkflowFormErrors = {};
  if (action === "bitacora" || action === "incidencia") {
    if (!form.description.trim()) errors.description = "Describe lo observado o el hallazgo.";
  }
  if (action === "incidencia" && !form.title.trim()) errors.title = "Indica un título.";
  if (action === "bitacora" && form.progress.trim() !== "") {
    const progress = Number(form.progress);
    if (Number.isNaN(progress) || progress < 0 || progress > 100)
      errors.progress = "Si lo indicas, debe estar entre 0 y 100.";
  }
  if ((action === "inicio_obra" || action === "inspeccion") && form.requestedDate) {
    if (form.requestedDate < today) errors.requestedDate = "La fecha no puede ser pasada.";
  }
  return errors;
}
