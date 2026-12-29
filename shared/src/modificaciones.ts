/*
 * Modificaciones con obra iniciada y cambio de mantenimiento a trámite mayor (R3.4, 0067).
 */

export type ModificationStatus = "abierta" | "aprobada" | "rechazada" | "retirada";

export interface ModificationDocument {
  document_id: string;
  title: string;
  category: string;
  version_number: number;
  cde_state: "wip" | "shared" | "published" | "archive";
}

export interface ModificationSummary {
  id: string;
  reason: string;
  status: ModificationStatus;
  opened_at: string;
  decided_at: string | null;
  decision_note: string | null;
}

export interface OpenModification {
  id: string;
  reason: string;
  opened_at: string;
  requested_by_me: boolean;
  documents: ModificationDocument[];
}

/** GET /api/projects/:id/modificaciones */
export interface ModificationState {
  /** Desde «planos aprobados, esperando inicio» y en obra (trámite con planos): esta persona puede pedirla. */
  can_modify: boolean;
  /** Mantenimiento en inicio de obra o en obra: se puede pasar a trámite mayor. */
  can_escalate: boolean;
  /** La más reciente de las abiertas. */
  open: OpenModification | null;
  /** [0084] Todas las modificaciones abiertas (pueden ir varias en paralelo). */
  open_list: OpenModification[];
  history: ModificationSummary[];
  /** R4.3: Control alertó que el alcance excede el mantenimiento (obra paralizada). */
  scope_alert: { note: string; flagged_at: string } | null;
}

export const MAJOR_TYPES = ["remodelacion", "anexo", "obra_nueva"] as const;
export type MajorType = (typeof MAJOR_TYPES)[number];
