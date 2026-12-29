/*
 * «+ Solicitudes» del expediente abierto (migración 0084, decisiones del autor del 28/11/2026):
 * propuestas de cambio, solicitudes del expediente y el menú según perfil y fase.
 */

export type RequesterRole = "propietario" | "arquitecto" | "contratista";

export const SOLICITUD_KEYS = [
  "nueva_version",
  "modificacion",
  "propuesta",
  "area_anexa",
  "reunion",
  "fuera_horario",
  "equipo_pesado",
  "prorroga",
  "inspeccion",
  "otra",
] as const;
export type SolicitudKey = (typeof SOLICITUD_KEYS)[number];

export interface SolicitudMenuItem {
  key: SolicitudKey;
  group: "cambios" | "permisos" | "coordinacion";
  enabled: boolean;
  /** Por qué no está disponible (se muestra, no se oculta). */
  reason: string | null;
}

export type ProposalStatus = "enviada" | "aceptada" | "rechazada" | "retirada";

export interface ChangeProposal {
  id: string;
  proposer_role: "propietario" | "contratista";
  description: string;
  status: ProposalStatus;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  modification_id: string | null;
  mine: boolean;
}

export const PROJECT_REQUEST_TYPES = ["fuera_horario", "equipo_pesado", "reunion", "otra"] as const;
export type ProjectRequestType = (typeof PROJECT_REQUEST_TYPES)[number];
export type RequestDepartment = "control_obras" | "arquitectura";
export type ProjectRequestStatus = "enviada" | "aprobada" | "rechazada" | "cancelada";

export interface ProjectRequest {
  id: string;
  request_type: ProjectRequestType;
  department: RequestDepartment;
  requester_role: RequesterRole;
  subject: string;
  details: string;
  date_from: string | null;
  date_to: string | null;
  time_from: string | null;
  time_to: string | null;
  status: ProjectRequestStatus;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  scheduled_at: string | null;
  mine: boolean;
  can_decide: boolean;
}

/** GET /api/projects/:id/solicitudes */
export interface ProjectSolicitudes {
  /** Cómo participa la persona en el expediente; null si es de un departamento. */
  role: RequesterRole | null;
  phase: string;
  menu: SolicitudMenuItem[];
  proposals: ChangeProposal[];
  requests: ProjectRequest[];
  can_decide_proposals: boolean;
}

/** GET /api/solicitudes/bandeja: lo pendiente que decide el departamento de quien pregunta. */
export interface SolicitudInboxItem {
  kind: "solicitud" | "propuesta";
  id: string;
  project_id: string;
  project_code: string;
  project_title: string;
  request_type: ProjectRequestType | "propuesta";
  department: RequestDepartment;
  requester_role: RequesterRole;
  subject: string;
  details: string;
  date_from?: string | null;
  date_to?: string | null;
  time_from?: string | null;
  time_to?: string | null;
  created_at: string;
}
