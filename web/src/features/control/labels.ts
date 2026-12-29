import type {
  ContractorRequestStatus,
  ContractorRequestType,
  IncidentSeverity,
  IncidentStatus,
  InspectionStatus,
  InspectionType,
  LicenseStatus,
  LicenseType,
} from "@cde/shared";
import type { StatusTone } from "../../ui";

/* Textos y tonos de obra, con las etiquetas del MVP (ControlRequestsPanel, fichas de obra). */

export const REQUEST_TYPE_LABELS: Record<ContractorRequestType, string> = {
  inicio_obra: "Inicio de obra",
  inspeccion_topografica: "Inspección topográfica",
  inspeccion_tecnica: "Inspección técnica",
  vaciado_hormigon: "Vaciado de hormigón",
  solicitud_departamento: "Solicitud departamental",
  otro: "Otra solicitud",
};

export const REQUEST_STATUS_LABELS: Record<ContractorRequestStatus, string> = {
  draft: "Borrador",
  submitted: "Enviada",
  in_review: "En revisión",
  scheduled: "Programada",
  approved: "Aprobada",
  rejected: "Rechazada",
  completed: "Completada",
  cancelled: "Cancelada",
};

export function requestTone(status: ContractorRequestStatus): StatusTone {
  if (status === "rejected" || status === "cancelled") return "danger";
  if (status === "approved" || status === "completed") return "success";
  if (status === "scheduled") return "info";
  return "warning";
}

export const INSPECTION_TYPE_LABELS: Record<InspectionType, string> = {
  topografica: "Topográfica",
  tecnica: "Técnica",
  control_obras: "Control de Obras",
  electrica: "Eléctrica",
  hidrosanitaria: "Hidrosanitaria",
  paisajismo: "Paisajismo",
  seguridad: "Seguridad",
  otra: "Otra",
};

export const INSPECTION_STATUS_LABELS: Record<InspectionStatus, string> = {
  requested: "Solicitada",
  scheduled: "Programada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
};

export function inspectionTone(status: InspectionStatus): StatusTone {
  if (status === "completed") return "success";
  if (status === "cancelled") return "neutral";
  if (status === "in_progress") return "info";
  return "warning";
}

export const INCIDENT_SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
};

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  open: "Abierta",
  in_progress: "En curso",
  resolved: "Resuelta",
  closed: "Cerrada",
};

export function incidentTone(incident: { severity: IncidentSeverity; status: IncidentStatus }) {
  if (incident.status === "resolved" || incident.status === "closed") return "success" as const;
  if (incident.severity === "critical" || incident.severity === "high") return "danger" as const;
  return "warning" as const;
}

export const LICENSE_TYPE_LABELS: Record<LicenseType, string> = {
  inicio_obra: "Inicio de obra",
  construccion: "Construcción",
  ocupacion: "Ocupación",
  cierre: "Cierre",
  otra: "Otra",
};

export const LICENSE_STATUS_LABELS: Record<LicenseStatus, string> = {
  draft: "Borrador",
  issued: "Emitida",
  suspended: "Suspendida",
  expired: "Vencida",
  revoked: "Revocada",
};

export function licenseTone(status: LicenseStatus): StatusTone {
  if (status === "issued") return "success";
  if (status === "draft") return "neutral";
  if (status === "suspended") return "warning";
  return "danger";
}

/** Verbo del botón para cada transición de licencia. */
export const LICENSE_ACTION_LABELS: Record<LicenseStatus, string> = {
  draft: "Borrador",
  issued: "Emitir",
  suspended: "Suspender",
  expired: "Marcar vencida",
  revoked: "Revocar",
};

const DATE_TIME = new Intl.DateTimeFormat("es-DO", {
  timeZone: "America/Santo_Domingo",
  dateStyle: "medium",
  timeStyle: "short",
});

/** Fecha y hora en la zona de Casa de Campo; «Sin fecha» si no hay valor. */
export function formatDateTime(value: string | null | undefined): string {
  return value ? DATE_TIME.format(new Date(value)) : "Sin fecha";
}
