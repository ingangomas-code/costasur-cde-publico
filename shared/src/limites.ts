/*
 * Punto de villa y área anexa: validación de límites del título (R4.4, migración 0071,
 * Manual 2026 §2.4 y §7.6).
 */

export type BoundaryState =
  | "solicitada"
  | "limite_confirmado"
  | "propuesta_sometida"
  | "evaluacion_anexa"
  | "confirmada"
  | "retirada";

export type BoundaryLimitKind = "huella" | "recuadro" | "linderos";
export type BoundaryEvaluation = "procede" | "ajustes" | "area_anexa";
export type AnnexDecision = "aprobada" | "no_posible";

export interface BoundaryValidation {
  id: string;
  project_id: string;
  status: BoundaryState;
  round: number;
  requested_at: string;
  request_note: string | null;
  limit_kind: BoundaryLimitKind | null;
  limit_note: string | null;
  limit_confirmed_at: string | null;
  proposal_outside: boolean | null;
  proposal_description: string | null;
  proposal_submitted_at: string | null;
  evaluation_decision: BoundaryEvaluation | null;
  evaluation_note: string | null;
  evaluated_at: string | null;
  annex_decision: AnnexDecision | null;
  annex_area_m2: number | null;
  annex_note: string | null;
  annex_decided_at: string | null;
  confirmation_code: string | null;
  confirmation_note: string | null;
  confirmed_at: string | null;
  closed_at: string | null;
}

/** GET /api/projects/:id/limites */
export interface BoundaryStatus {
  /** La propiedad es un punto de villa (huella o recuadro); si no, un solar (linderos). */
  villa_point: boolean;
  /** Punto de villa + tipo de trámite obligatorio: sin confirmación no cierra el anteproyecto. */
  required: boolean;
  confirmed: boolean;
  /** Hay un levantamiento de límites en el expediente. */
  has_survey_plan: boolean;
  /** Quien tramita ya subió el plano con lo existente y lo propuesto para esta ronda. */
  proposal_plan_ready: boolean;
  /** Levantamiento de Mensura y plano de quien tramita (para verlos y subir versiones nuevas). */
  survey_document_id: string | null;
  proposal_document_id: string | null;
  can: {
    request: boolean;
    confirm_limit: boolean;
    submit_proposal: boolean;
    evaluate: boolean;
    decide_annex: boolean;
    withdraw: boolean;
  };
  active: BoundaryValidation | null;
  history: BoundaryValidation[];
}
