/*
 * Analítica normativa (R4.5, migración 0073): solo agregados, para Administración General y
 * Gobernanza. Sin personas ni montos totales (el CDE no cobra).
 */

export interface SanctionsBySection {
  /** Sección del Manual 2026 §9: «9.1»…«9.4». */
  section: string;
  total: number;
  saldadas: number;
  pendientes: number;
  cargadas: number;
}

export interface ComplianceByTypology {
  /** Tipología del sector (T1–T4, Guía de áreas). */
  typology: string;
  /** Expedientes con obra (activa, en cierre o archivada). */
  works: number;
  /** Inspecciones de Mensura realizadas y cuántas salieron «no conforme». */
  surveys: number;
  surveys_failed: number;
  sanctions: number;
}

export interface CommitteeToBoard {
  count: number;
  median_days: number | null;
  p75_days: number | null;
  buckets: { label: string; count: number }[];
  by_recommendation: { recommendation: string; count: number; median_days: number }[];
}

/** GET /api/analitica/normativa */
export interface NormativeAnalytics {
  sanctions_by_section: SanctionsBySection[];
  compliance_by_typology: ComplianceByTypology[];
  committee_to_board: CommitteeToBoard;
}
