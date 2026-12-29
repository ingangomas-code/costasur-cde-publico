/*
 * Comité de Diseño → Directorio de Planificación (R2.3, migración 0060).
 * Revisión Técnica emite la recomendación del Comité; el Directorio (Administración
 * General, D1) decide y su aprobación publica la Carta de aprobación.
 */

export type CommitteeRecommendation = "favorable" | "condicionada" | "desfavorable";
export type BoardDecision = "aprobado" | "devuelto";

export const COMMITTEE_RECOMMENDATION_LABELS: Record<CommitteeRecommendation, string> = {
  favorable: "Favorable",
  condicionada: "Favorable con condiciones",
  desfavorable: "Desfavorable",
};

export const BOARD_DECISION_LABELS: Record<BoardDecision, string> = {
  aprobado: "Aprobado",
  devuelto: "Devuelto a anteproyecto",
};

/** Días desde la entrada al Comité a partir de los cuales se avisa (3 semanas). */
export const BOARD_WAITING_ALERT_DAYS = 21;

export interface BoardReview {
  id: string;
  stage: "comite" | "directorio";
  session_at: string;
  decision: CommitteeRecommendation | BoardDecision | null;
  comment: string | null;
  decided_at: string | null;
  decided_by_name: string | null;
  letter_document_id: string | null;
}

export interface BoardStatusResponse {
  phase: string;
  reviews: BoardReview[];
  /** Revisión abierta (Comité o Directorio) del expediente, si la hay. */
  open: BoardReview | null;
  /** Días desde que entró al Comité sin decisión del Directorio (null si no está esperando). */
  waitingDays: number | null;
}

export interface BoardAgendaItem {
  project_id: string;
  project_code: string;
  title: string;
  phase: "revision_tecnica" | "directorio";
  session_at: string;
  waiting_days: number;
  recommendation: CommitteeRecommendation | null;
}

export interface BoardAgendaResponse {
  items: BoardAgendaItem[];
}
