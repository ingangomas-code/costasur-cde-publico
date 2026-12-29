/*
 * Cierre de obra (R4.1, migración 0069, Manual 2026 §10).
 */

/** GET /api/projects/:id/cierre */
export interface ClosureStatus {
  phase: string;
  requested_at: string | null;
  debris_checked_on: string | null;
  debris_note: string | null;
  closed_at: string | null;
  close_note: string | null;
  /** Al cerrar, el activo pasó de solar a villa. */
  status_changed: boolean;
  /** Vía mayor y paneles: se piden los planos as built. */
  needs_as_built: boolean;
  /** Obra nueva sobre un solar: al cerrar, el activo pasa a villa. */
  will_become_villa: boolean;
  /** Lo que falta para cerrar (solo en la fase de cierre). */
  missing: string[];
  /** [0084] Los 11 puntos de la verificación, con lo precargado por el CDE. */
  checklist: ClosureCheckItem[];
  /** Ronda en curso o la última. */
  verification: ClosureVerification | null;
  /** Rondas no conformes anteriores con sus pendientes. */
  rounds: {
    round: number;
    status: "no_conforme";
    inspected_on: string | null;
    pending: string[] | null;
  }[];
  certificate: ClosureCertificateSummary | null;
  /** Control de Obras del expediente, en cierre: puede llenar y firmar la verificación. */
  can_verify: boolean;
  /** El jefe de Control de Obras puede emitir el certificado. */
  can_issue: boolean;
}

export const CLOSURE_RESULTS = ["conforme", "no_conforme", "no_aplica"] as const;
export type ClosureResult = (typeof CLOSURE_RESULTS)[number];

export interface ClosureCheckItem {
  key: string;
  label: string;
  source: string;
  result: ClosureResult | null;
  note: string | null;
  /** El valor sale de lo que ya sabe el CDE (el inspector lo confirma). */
  prefilled: boolean;
}

export type ClosureVerificationStatus =
  "borrador" | "no_conforme" | "firmada_inspector" | "emitido";

export interface ClosureVerification {
  id: string;
  round: number;
  status: ClosureVerificationStatus;
  inspected_on: string | null;
  general_note: string | null;
  inspector_name: string | null;
  inspector_signed_at: string | null;
  head_name: string | null;
  head_signed_at: string | null;
}

export interface ClosureCertificateSummary {
  number: string;
  issued_at: string;
  token: string;
  inspector_name: string | null;
  head_name: string | null;
}

/** Datos del Certificado de Terminación de Obra (solo la propiedad, sin el propietario). */
export interface ClosureCertificateData {
  number: string;
  issued_at: string;
  inspected_on: string | null;
  project_code: string;
  project_title: string;
  project_type: string;
  property_code: string;
  property_name: string;
  sector: string | null;
  license_number: string | null;
  architect_name: string | null;
  contractor_name: string | null;
  inspector_name: string | null;
  inspector_signed_at: string | null;
  head_name: string | null;
  head_signed_at: string | null;
  items?: { label: string; result: ClosureResult; note: string | null }[];
}
