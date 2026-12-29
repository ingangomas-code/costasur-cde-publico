/*
 * Vigencia de la licencia, prórroga y propuestas de estatus solar → villa (R3.3, migración 0066).
 */

export interface LicenseValidity {
  id: string;
  license_type: "inicio_obra" | "construccion";
  license_number: string;
  status: "issued" | "suspended" | "expired" | "revoked";
  issued_at: string | null;
  expires_at: string | null;
  /** Días hasta el vencimiento (negativo: vencida). */
  days_left: number | null;
}

export type ExtensionStatus = "pendiente" | "aprobada" | "rechazada";

export interface LicenseExtension {
  id: string;
  requested_at: string;
  previous_until: string;
  requested_until: string;
  reason: string;
  status: ExtensionStatus;
  decided_at: string | null;
  decision_note: string | null;
  schedule_document_id: string | null;
}

/** GET /api/projects/:id/vigencia */
export interface LicenseValidityStatus {
  license: LicenseValidity | null;
  /** Días antes del vencimiento en que se avisa (60, 30, 15). */
  thresholds: number[];
  max_extension_months: number;
  /** Última fecha que admite una prórroga. */
  max_until: string | null;
  extensions: LicenseExtension[];
}

/** Bandeja del Directorio: prórrogas pendientes. */
export interface PendingExtension {
  id: string;
  project_id: string;
  project_code: string;
  license_number: string;
  previous_until: string;
  requested_until: string;
  reason: string;
  requested_at: string;
  /** Papel de quien la pidió (contratista, arquitecto o propietario). */
  requested_by_role: string | null;
  schedule_document_id: string | null;
  schedule_title: string | null;
}

export type StatusTrigger = "12_meses" | "5_anios";

/** GET /api/estatus/propuestas — sin datos del propietario. */
export interface StatusProposal {
  id: string;
  property_id: string;
  property_code: string;
  sector: string | null;
  project_id: string | null;
  project_code: string | null;
  trigger_kind: StatusTrigger;
  detail: string;
  detected_at: string;
  status: "propuesta" | "aceptada" | "descartada";
  decided_at: string | null;
  decision_note: string | null;
}
