/*
 * Asistentes de IA (R5, migración 0074, ADR 0013). La IA explica y prepara; no decide ni somete.
 */

/** Perfil del asistente de la persona (lo decide el servidor por sus roles). */
export interface AiAssistantProfile {
  key: string;
  label: string;
  /** «externo»: propietario, arquitecto, contratista; «interno»: personal de Costasur. */
  audience: "externo" | "interno";
  suggestions: string[];
}

export interface AiStatus {
  /** Hay clave de la API en el servidor. */
  enabled: boolean;
  model: string;
  /** Modelo simulado de desarrollo (CDE_AI_SIMULADO): sin IA real. */
  simulated: boolean;
  /** Asistente de la persona; null si su rol no tiene uno. */
  profile: AiAssistantProfile | null;
}

/** Cita verificada: un fragmento real de la normativa cargada en kb. */
export interface AiCitation {
  id: string;
  document_code: string;
  section: string;
  page: number | null;
  title: string;
}

export type AiReviewSeverity = "aviso" | "falta_dato" | "coherencia";

export interface AiReviewItem {
  /** Regla del takeoff (o «coherencia» si es una diferencia entre datos). */
  rule: string;
  observation: string;
  explanation: string;
  severity: AiReviewSeverity;
  citations: AiCitation[];
}

export interface AiTakeoffReview {
  id: string;
  created_at: string;
  model: string;
  summary: string;
  items: AiReviewItem[];
}

/** GET /api/projects/:id/ia/revision-takeoff */
export interface AiTakeoffReviewState {
  enabled: boolean;
  simulated: boolean;
  can_request: boolean;
  latest: AiTakeoffReview | null;
}

export interface OwnerDraft {
  id: string;
  property_id: string | null;
  property_code: string | null;
  project_type: string | null;
  title: string;
  notes: string | null;
  created_at: string;
}

export interface AssistantTurn {
  role: "user" | "assistant";
  text: string;
}

/** POST /api/asistente/mensajes */
export interface AssistantReply {
  reply: string;
  /** Borradores que preparó en esta respuesta (el propietario decide si los usa). */
  drafts: OwnerDraft[];
  /** Perfil que respondió. */
  profile: string;
}
