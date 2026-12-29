// Tipos del dominio "obra" (Agente B): solicitudes del contratista, bitacora,
// incidencias, inspecciones y licencias. Contrato: docs/api-contract.md.
import type { Paginated } from "./projects";

// --- Solicitudes del contratista ---------------------------------------------

export const CONTRACTOR_REQUEST_TYPES = [
  "inicio_obra",
  "inspeccion_topografica",
  "inspeccion_tecnica",
  "vaciado_hormigon",
  "solicitud_departamento",
  "otro",
] as const;
export type ContractorRequestType = (typeof CONTRACTOR_REQUEST_TYPES)[number];

export const CONTRACTOR_REQUEST_STATUSES = [
  "draft",
  "submitted",
  "in_review",
  "scheduled",
  "approved",
  "rejected",
  "completed",
  "cancelled",
] as const;
export type ContractorRequestStatus = (typeof CONTRACTOR_REQUEST_STATUSES)[number];

/** Estados que Control de Obras puede fijar al resolver. */
export const RESOLVE_REQUEST_STATUSES = [
  "in_review",
  "scheduled",
  "approved",
  "rejected",
  "completed",
  "cancelled",
] as const;
export type ResolveRequestStatus = (typeof RESOLVE_REQUEST_STATUSES)[number];

export interface ContractorRequest {
  id: string;
  project_id: string;
  requested_by: string;
  requested_by_name: string | null;
  request_type: ContractorRequestType;
  status: ContractorRequestStatus;
  requested_date: string | null;
  description: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

/** Bandeja de Control de Obras: la solicitud con su expediente. */
export interface ContractorRequestInboxItem extends ContractorRequest {
  project_code: string;
  project_title: string;
  project_phase: string;
}

export interface ContractorRequestsResponse extends Paginated {
  requests: ContractorRequest[];
}

export interface ContractorRequestInboxResponse extends Paginated {
  requests: ContractorRequestInboxItem[];
}

export interface ContractorRequestResponse {
  request: Omit<ContractorRequest, "requested_by_name">;
}

export interface CreateContractorRequestInput {
  requestType: ContractorRequestType;
  /** YYYY-MM-DD */
  requestedDate?: string;
  description?: string;
}

export interface ResolveContractorRequestInput {
  status: ResolveRequestStatus;
  comment?: string;
}

// --- Bitacora fisica -----------------------------------------------------------

export interface LogbookEntry {
  id: string;
  project_id: string;
  author_id: string;
  author_name: string | null;
  entry_date: string;
  /** numeric como string; null si la entrada no reporta avance. */
  progress_percent: string | null;
  title: string;
  description: string;
  weather: string | null;
  created_at: string;
}

export interface LogbookResponse extends Paginated {
  entries: LogbookEntry[];
}

export interface LogbookEntryResponse {
  entry: Omit<LogbookEntry, "author_name">;
}

export interface CreateLogbookEntryInput {
  /** YYYY-MM-DD; por defecto hoy. No puede ser futura. */
  entryDate?: string;
  progressPercent?: number;
  title: string;
  description: string;
  weather?: string;
}

// --- Incidencias ---------------------------------------------------------------

export const INCIDENT_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];
export const INCIDENT_STATUSES = ["open", "in_progress", "resolved", "closed"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export interface Incident {
  id: string;
  project_id: string;
  reporter_id: string;
  reporter_name: string | null;
  assigned_to: string | null;
  assigned_to_name: string | null;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  resolution: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface IncidentsResponse extends Paginated {
  incidents: Incident[];
}

export interface IncidentResponse {
  incident: Omit<Incident, "reporter_name" | "assigned_to_name">;
}

export interface CreateIncidentInput {
  severity?: IncidentSeverity;
  title: string;
  description: string;
}

/** Control de Obras. Resolver/cerrar exige resolución; cerrar exige estar resuelta. */
export interface UpdateIncidentInput {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  assignedTo?: string;
  resolution?: string;
}

// --- Inspecciones --------------------------------------------------------------

export const INSPECTION_TYPES = [
  "topografica",
  "tecnica",
  "control_obras",
  "electrica",
  "hidrosanitaria",
  "paisajismo",
  "seguridad",
  "otra",
] as const;
export type InspectionType = (typeof INSPECTION_TYPES)[number];
export const INSPECTION_STATUSES = [
  "requested",
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export interface Inspection {
  id: string;
  project_id: string;
  request_id: string | null;
  inspection_type: InspectionType;
  inspector_id: string | null;
  inspector_name: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  status: InspectionStatus;
  findings: string | null;
  report_document_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface InspectionsResponse extends Paginated {
  inspections: Inspection[];
}

export interface InspectionResponse {
  inspection: Omit<Inspection, "inspector_name">;
}

export interface CreateInspectionInput {
  inspectionType: InspectionType;
  /** ISO 8601; sin fecha queda "requested". */
  scheduledAt?: string;
  inspectorId?: string;
  requestId?: string;
}

/** Completar exige hallazgos y completa la solicitud del contratista ligada. */
export interface UpdateInspectionInput {
  status?: InspectionStatus;
  scheduledAt?: string;
  inspectorId?: string;
  findings?: string;
  reportDocumentId?: string;
}

// --- Licencias -----------------------------------------------------------------

export const LICENSE_TYPES = [
  "inicio_obra",
  "construccion",
  "ocupacion",
  "cierre",
  "otra",
] as const;
export type LicenseType = (typeof LICENSE_TYPES)[number];
export const LICENSE_STATUSES = ["draft", "issued", "suspended", "expired", "revoked"] as const;
export type LicenseStatus = (typeof LICENSE_STATUSES)[number];

export interface License {
  id: string;
  project_id: string;
  license_type: LicenseType;
  license_number: string;
  status: LicenseStatus;
  issued_by: string | null;
  issued_by_name: string | null;
  issued_at: string | null;
  expires_at: string | null;
  document_id: string | null;
  created_at: string;
}

export interface LicensesResponse extends Paginated {
  licenses: License[];
}

export interface LicenseResponse {
  license: Omit<License, "issued_by_name">;
}

export interface CreateLicenseInput {
  licenseType: LicenseType;
  licenseNumber: string;
  status?: "draft" | "issued";
  /** YYYY-MM-DD */
  expiresAt?: string;
  documentId?: string;
}

/** draft -> issued|revoked; issued -> suspended|expired|revoked; suspended -> issued|expired|revoked. */
export interface UpdateLicenseInput {
  status?: LicenseStatus;
  expiresAt?: string;
  documentId?: string;
}
