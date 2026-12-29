/*
 * Fase 2: proyecto ejecutivo y técnico (R2.4, migración 0062).
 *   * Programa de áreas del proyecto ejecutivo, comparado con el anteproyecto sometido.
 *   * Permisos de instituciones dominicanas: checklist del propietario (no bloquea).
 */

export interface ExecutiveAreas {
  huella_m2: number;
  construccion_total_m2: number;
  baseline_huella_m2: number | null;
  baseline_construccion_total_m2: number | null;
  /** Cambio mayor entre huella y construcción total, en %. Null sin anteproyecto digital. */
  variation_pct: number | null;
  threshold_pct: number;
  /** false: cambió más que el umbral y el expediente volvió a anteproyecto. */
  accepted: boolean;
  declared_at: string;
}

export interface ExecutiveAreasResponse {
  declared: ExecutiveAreas | null;
  /** Lo sometido en el Formulario de Entrega del anteproyecto (null si no lo hay). */
  baseline: { huella_m2: number; construccion_total_m2: number } | null;
  thresholdPct: number;
}

export type PermitStatus = "pendiente" | "presentado" | "no_aplica";

export interface ProjectPermit {
  permit_key: string;
  name: string;
  institution: string;
  note: string | null;
  status: PermitStatus;
  document_id: string | null;
  document_title: string | null;
  comment: string | null;
  updated_at: string | null;
}

export interface ProjectPermitsResponse {
  permits: ProjectPermit[];
}
