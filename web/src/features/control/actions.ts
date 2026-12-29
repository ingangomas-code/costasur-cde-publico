import {
  CONTROL_STATUSES,
  type ContractorRequestStatus,
  type ContractorRequestType,
  type ControlStatus,
  type IncidentStatus,
  type InspectionStatus,
  type LicenseStatus,
  type OperationalStatus,
  type ProjectPhase,
} from "@cde/shared";

/*
 * Acciones de Control de Obras permitidas por estado. Reflejan las funciones app.* de las
 * migraciones 0001 y 0021 para no ofrecer botones que la BD rechazaría; la BD sigue decidiendo.
 */

// ---- Solicitudes del contratista ---------------------------------------------------------------

export type RequestAction = "in_review" | "scheduled" | "approved" | "rejected";

const OPEN_REQUEST: ContractorRequestStatus[] = ["submitted", "in_review"];

export function isInspectionRequest(type: ContractorRequestType): boolean {
  return type === "inspeccion_topografica" || type === "inspeccion_tecnica";
}

/** Acciones de la bandeja (como el ControlRequestsPanel del MVP): solo sobre solicitudes abiertas. */
export function requestActions(request: {
  status: ContractorRequestStatus;
  request_type: ContractorRequestType;
}): RequestAction[] {
  if (!OPEN_REQUEST.includes(request.status)) return [];
  const actions: RequestAction[] = [];
  if (request.status === "submitted") actions.push("in_review");
  if (isInspectionRequest(request.request_type)) actions.push("scheduled");
  actions.push("approved", "rejected");
  return actions;
}

/** Aprobar el inicio de obra pasa el expediente a obra activa solo si está en inicio de obra. */
export function approvalStartsWorks(request: {
  request_type: ContractorRequestType;
  project_phase?: string;
}): boolean {
  return request.request_type === "inicio_obra" && request.project_phase === "inicio_obra";
}

// ---- Inspecciones ------------------------------------------------------------------------------

export type InspectionAction = "schedule" | "start" | "complete" | "cancel";

export function inspectionActions(status: InspectionStatus): InspectionAction[] {
  switch (status) {
    case "requested":
      return ["schedule", "cancel"];
    case "scheduled":
      return ["start", "complete", "cancel"];
    case "in_progress":
      return ["complete", "cancel"];
    default:
      return [];
  }
}

const WORKS_PHASES: ProjectPhase[] = ["inicio_obra", "obra_activa", "cierre"];

/** Inspecciones y licencias se gestionan desde el inicio de obra (app.schedule_inspection). */
export function worksOpen(phase: ProjectPhase): boolean {
  return WORKS_PHASES.includes(phase);
}

// ---- Incidencias -------------------------------------------------------------------------------

export type IncidentAction = "assign" | "start" | "resolve" | "close";

export function incidentActions(status: IncidentStatus): IncidentAction[] {
  switch (status) {
    case "open":
      return ["assign", "start", "resolve"];
    case "in_progress":
      return ["assign", "resolve"];
    case "resolved":
      return ["close"];
    default:
      return [];
  }
}

// ---- Licencias ---------------------------------------------------------------------------------

const LICENSE_TRANSITIONS: Record<LicenseStatus, LicenseStatus[]> = {
  draft: ["issued", "revoked"],
  issued: ["suspended", "expired", "revoked"],
  suspended: ["issued", "expired", "revoked"],
  expired: [],
  revoked: [],
};

export function licenseTransitions(status: LicenseStatus): LicenseStatus[] {
  return LICENSE_TRANSITIONS[status];
}

// ---- Estado operativo --------------------------------------------------------------------------

/** Estados que Control puede fijar ahora (app.set_project_status: solo en obra activa o cierre). */
export function controlStatusOptions(project: {
  phase: ProjectPhase;
  operational_status: OperationalStatus;
}): ControlStatus[] {
  if (project.phase !== "obra_activa" && project.phase !== "cierre") return [];
  return CONTROL_STATUSES.filter((status) => status !== project.operational_status);
}

/** «Finalizada» cierra la obra al 100 % y «Paralizada»/«Crítica» alertan: piden motivo. */
export function statusNeedsComment(status: ControlStatus): boolean {
  return status !== "obra_activa";
}
