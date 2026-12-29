/*
 * Registro de Obra digital 01.05 con doble aceptación (R3.1, migración 0064).
 */

export const WORK_TYPES = [
  "construccion_villa",
  "remodelacion_anexos",
  "demolicion",
  "mantenimiento",
  "paisajismo",
  "paneles_solares",
] as const;
export type WorkType = (typeof WORK_TYPES)[number];

/** «alcance»: Control valida que el trabajo es mantenimiento (vía registro, R4.3). */
export const REGISTRATION_CHECKS = [
  "no_objecion",
  "reunion_sitio",
  "induccion",
  "alcance",
] as const;
export type RegistrationCheck = (typeof REGISTRATION_CHECKS)[number];

export interface WorksRegistration {
  work_type: WorkType;
  estimated_end_date: string | null;
  contractor_tax_id: string | null;
  contractor_representative: string | null;
  platform_code: string | null;
  owner_accepted_at: string | null;
  contractor_accepted_at: string | null;
  no_objection_at: string | null;
  no_objection_note: string | null;
  site_meeting_on: string | null;
  induction_on: string | null;
  license_id: string | null;
  /** Obra menor (R4.3): descripción detallada de los trabajos. */
  scope_description: string | null;
  scope_validated_at: string | null;
  updated_at: string;
}

/** GET /api/projects/:id/registro-obra */
export interface WorksRegistrationStatus {
  registration: WorksRegistration | null;
  default_work_type: WorkType;
  contractor_assigned: boolean;
  /** El contratista no tiene otra obra iniciada en Casa de Campo: necesita inducción. */
  induction_required: boolean;
  has_schedule: boolean;
  has_fee_receipt: boolean;
  /** Lo que falta para emitir la licencia (vacío: Control puede emitirla). */
  missing: string[];
  /** Monto de referencia de la tasa de licencia (RD$). El CDE no cobra (G8). */
  fee_reference_rd: number;
  validity_months: number;
  /** Vía «registro» (mantenimiento, demolición, paisajismo): licencia corta. */
  minor_works: boolean;
  /** Enlace de la plataforma de contratistas de Costasur (D6); null mientras no lo den. */
  platform_url: string | null;
}

export interface WorksRegistrationInput {
  workType: WorkType;
  estimatedEndDate: string | null;
  contractorTaxId: string | null;
  contractorRepresentative: string | null;
  platformCode: string | null;
  scopeDescription?: string | null;
}
