/*
 * Autorización del propietario con evidencia tipificada (R2.1, migración 0056).
 * La evidencia más fuerte es la confirmación dentro del CDE; correo y carta los valida
 * Revisión Técnica al aprobar el documento de autorización.
 */

export const AUTHORIZATION_EVIDENCE = ["cde", "correo", "carta"] as const;
export type AuthorizationEvidence = (typeof AUTHORIZATION_EVIDENCE)[number];

export const AUTHORIZATION_EVIDENCE_LABELS: Record<AuthorizationEvidence, string> = {
  cde: "Confirmada por el propietario en el CDE",
  correo: "Correo del propietario",
  carta: "Carta firmada",
};

export const AUTHORIZATION_SCOPES = ["todo", "anteproyecto", "tecnicos", "registro"] as const;
export type AuthorizationScope = (typeof AUTHORIZATION_SCOPES)[number];

export const AUTHORIZATION_SCOPE_LABELS: Record<AuthorizationScope, string> = {
  todo: "Todo el trámite",
  anteproyecto: "Anteproyecto",
  tecnicos: "Planos técnicos",
  registro: "Registro de obra",
};

export type AuthorizationStatus = "pendiente" | "vigente" | "rechazada" | "revocada";

export interface ProjectAuthorization {
  id: string;
  evidence_type: AuthorizationEvidence;
  professional_id: string;
  professional_name: string | null;
  professional_license: string | null;
  scope: AuthorizationScope;
  authorized_on: string;
  submitter_ids: string[];
  document_id: string | null;
  document_title: string | null;
  sender_email: string | null;
  /** Solo para correo: false es el aviso de remitente distinto al propietario registrado. */
  sender_matches: boolean | null;
  status: AuthorizationStatus;
  confirmed_at: string | null;
  created_at: string;
}

/** Profesional que el propietario puede autorizar: arquitecto o contratista del expediente. */
export interface AuthorizationCandidate {
  user_id: string;
  display_name: string;
  membership_role: "arquitecto" | "contratista";
}

export interface ProjectAuthorizationResponse {
  /** Vía y fase del expediente: deciden los alcances posibles y si se confirma o se cambia. */
  track: "mayor" | "paneles" | "registro";
  phase: string;
  /** Autorización vigente, si la hay. */
  current: ProjectAuthorization | null;
  /** Evidencia (correo o carta) a la espera de Revisión Técnica. */
  pending: ProjectAuthorization | null;
  history: ProjectAuthorization[];
  candidates: AuthorizationCandidate[];
}

export interface ConfirmAuthorizationInput {
  professionalId: string;
  license?: string | null;
  scope: AuthorizationScope;
  /** Uno o dos: el profesional y, si quiere, el propio propietario. */
  submitterIds?: string[];
}

export interface AuthorizationEvidenceInput extends ConfirmAuthorizationInput {
  documentId: string;
  evidenceType: Exclude<AuthorizationEvidence, "cde">;
  senderEmail?: string | null;
  authorizedOn: string;
}

/** Alcances posibles en cada vía del trámite (misma regla que internal.scope_fits_track). */
export function scopesForTrack(track: "mayor" | "paneles" | "registro"): AuthorizationScope[] {
  if (track === "mayor") return ["todo", "anteproyecto", "tecnicos"];
  if (track === "paneles") return ["todo", "tecnicos"];
  return ["todo", "registro"];
}

/* [0085] Abrir el proyecto desde el perfil del propietario ya es la autorización. */

/** GET /api/projects/:id/encargo */
export interface AssignmentStatus {
  /** Hay una carta de autorización generada en el CDE (pendiente o vigente). */
  has_letter: boolean;
  status: "pendiente" | "vigente" | "rechazada" | "revocada" | null;
  professional_name: string | null;
  professional_role: "arquitecto" | "contratista" | null;
  created_at: string | null;
  confirmed_at: string | null;
  /** Quien pregunta es el profesional con el encargo pendiente. */
  pending_for_me: boolean;
}

/** GET /api/encargos: encargos que esperan que el profesional los acepte. */
export interface PendingAssignment {
  project_id: string;
  project_code: string;
  project_title: string;
  project_type: string;
  property_code: string;
  property_name: string;
  role: "arquitecto" | "contratista";
  created_at: string;
}

/** Datos de la carta de autorización generada en el CDE. */
export interface AuthorizationLetter {
  project_code: string;
  project_title: string;
  project_type: string;
  property_code: string;
  property_name: string;
  sector: string | null;
  /** null para Administración General (ADR 0012). */
  owner_name: string | null;
  professional_name: string;
  professional_email: string;
  professional_role: "arquitecto" | "contratista" | null;
  professional_license: string | null;
  scope: string;
  authorized_on: string;
  created_at: string;
  status: string;
  confirmed_at: string | null;
}
