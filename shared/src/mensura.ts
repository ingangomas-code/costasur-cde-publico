/*
 * Mensura: puntos de control obligatorios (R3.2, migración 0065).
 */

export type SurveyState =
  | "pendiente"
  | "solicitada"
  | "sin_confirmar"
  | "escalada"
  | "programada"
  | "verificada"
  | "no_conforme"
  | "autorizada";

export type SurveyResult = "conforme" | "con_observaciones" | "no_conforme";

export interface SurveyRequest {
  id: string;
  status: "solicitada" | "programada" | "realizada" | "autorizada" | "cancelada";
  requested_at: string;
  requested_for: string;
  details: string;
  /** Pedida con menos antelación que la exigida: aviso, no bloqueo (G1). */
  short_notice: boolean;
  /** Fecha límite para que Mensura confirme. */
  response_due: string;
  /** Días hábiles que quedan para confirmar (negativo: vencida). Solo si está solicitada. */
  business_days_left: number | null;
  scheduled_on: string | null;
  /** Programada después del plazo: inspección extraordinaria. */
  extraordinary: boolean | null;
  result: SurveyResult | null;
  result_at: string | null;
  findings: string | null;
  escalated_at: string | null;
  escalation_note: string | null;
  proceed_at: string | null;
  proceed_note: string | null;
}

export interface SurveyPoint {
  checkpoint_key: string;
  name: string;
  source: string;
  /** Fuera de la secuencia de obra (acceso vehicular). */
  separate: boolean;
  state: SurveyState;
  request: SurveyRequest | null;
}

/** GET /api/projects/:id/mensura */
export interface SurveyStatus {
  notice_days: number;
  /** Primera fecha que respeta la antelación de días hábiles. */
  earliest_date: string;
  points: SurveyPoint[];
  missing: string[];
}

/** GET /api/mensura/agenda */
export interface SurveyAgendaItem {
  request_id: string;
  project_id: string;
  project_code: string;
  checkpoint_key: string;
  checkpoint_name: string;
  state: SurveyState;
  requested_at: string;
  requested_for: string;
  response_due: string;
  business_days_left: number | null;
  scheduled_on: string | null;
  short_notice: boolean;
}
