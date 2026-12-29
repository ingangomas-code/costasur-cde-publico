// Base de conocimiento normativa (esquema kb, ADR 0008). Contrato: docs/api-contract.md.
// Las columnas numeric llegan como string (pg).

export type Typology = "T1" | "T2" | "T3" | "T4";
export type DensityRule =
  "ocupacion" | "construccion_max" | "construccion_min" | "area_verde" | "rodamiento";
/** Resultado de una regla: fuera de norma avisa y deja someter; nunca bloquea. */
export type RuleResult = "cumple" | "aviso" | "falta_dato";
export type InfractionSeverity = "leve" | "media" | "grave" | "variable";

export interface SectorRule {
  id: string;
  name: string;
  typology: Typology;
  typology_description: string;
  setback_front_m: string;
  setback_rear_m: string | null;
  setback_side_m: string;
  max_height_m: string;
  max_levels: number;
  max_npt_m: string;
  flat_roof_max_pct: string;
  is_villa_point: boolean;
  source: string;
}

export interface NormFragmentHit {
  id: string;
  document_code: string;
  document_title: string;
  section: string;
  title: string;
  page: number;
  /** Extracto con los términos encontrados entre «…». */
  excerpt: string;
  rank: number;
}

export interface Infraction {
  code: string;
  section: string;
  description: string;
  reference_amount_usd: string | null;
  unit: string;
  detail: string | null;
  severity: InfractionSeverity;
  cde_control: "prevenible" | "detectable" | "externo";
  detecting_role: string;
  /** Regla del CDE que precisa la infracción (I2 horario, I3 abandono, I4 paneles, I5 verja). */
  cde_note: string | null;
}

export interface DensityCheck {
  rule: DensityRule;
  area_m2: string | null;
  pct: string | null;
  limit_pct: string;
  comparison: "<=" | ">=";
  result: RuleResult;
}

export interface DensityInput {
  lotAreaM2: number;
  footprintM2?: number | null;
  totalConstructionM2?: number | null;
  greenAreaM2?: number | null;
  pavingAreaM2?: number | null;
  /** Solares unidos (1–4): bajan los límites de ocupación y construcción. */
  lots?: number;
}

export interface NormDocument {
  code: string;
  version: string;
  title: string;
  effective_from: string | null;
  supersedes: string | null;
  /** El Manual 2026 prevalece sobre los Convenios 2013. */
  prevails: boolean;
  /** Plantilla en blanco (formularios y cartas) o documento normativo. */
  kind: "normativa" | "plantilla";
}

export interface NormDocumentsResponse {
  documents: NormDocument[];
}

export interface SectorsResponse {
  sectors: SectorRule[];
}
export interface SectorResponse {
  sector: SectorRule;
}
export interface NormSearchResponse {
  hits: NormFragmentHit[];
}
export interface InfractionsResponse {
  infractions: Infraction[];
  rules: { reincidencia_factor: number; plazo_pago_dias_habiles: number; nota: string };
}
export interface DensityResponse {
  checks: DensityCheck[];
  /** true si alguna regla avisa: se notifica a quien somete, pero puede someter. */
  hasWarnings: boolean;
}
