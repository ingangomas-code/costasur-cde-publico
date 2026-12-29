// Tipos de obra reflejados de db/migrations/0001_baseline.sql.
// Provisionales en web/ hasta que el Agente B los publique en shared/src/works.ts.

export type RequestStatus =
  | "draft"
  | "submitted"
  | "in_review"
  | "scheduled"
  | "approved"
  | "rejected"
  | "completed"
  | "cancelled";

export interface ContractorRequest {
  id: string;
  project_id: string;
  requested_by: string;
  request_type:
    | "inicio_obra"
    | "inspeccion_topografica"
    | "inspeccion_tecnica"
    | "vaciado_hormigon"
    | "solicitud_departamento"
    | "otro";
  status: RequestStatus;
  requested_date: string | null;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface LogbookEntry {
  id: string;
  project_id: string;
  author_id: string;
  author_name?: string | null;
  entry_date: string;
  progress_percent: string | null;
  title: string;
  description: string;
  weather: string | null;
  created_at: string;
}

export interface Incident {
  id: string;
  project_id: string;
  reporter_id: string;
  assigned_to: string | null;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "in_progress" | "resolved" | "closed";
  title: string;
  description: string;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface Inspection {
  id: string;
  project_id: string;
  request_id: string | null;
  inspection_type: string;
  inspector_id: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  status: "requested" | "scheduled" | "in_progress" | "completed" | "cancelled";
  findings: string | null;
  created_at: string;
}

export interface License {
  id: string;
  project_id: string;
  license_type: "inicio_obra" | "construccion" | "ocupacion" | "cierre" | "otra";
  license_number: string;
  status: "draft" | "issued" | "suspended" | "expired" | "revoked";
  issued_at: string | null;
  expires_at: string | null;
}
