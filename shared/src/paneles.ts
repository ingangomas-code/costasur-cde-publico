/*
 * Ficha de instalación de paneles solares (R4.2, migración 0070, Manual 2026 §X.2).
 */

export type RoofType = "inclinado" | "plano";

export interface PanelSpecData {
  roof_type?: RoofType;
  panel_count?: number;
  capacity_kwp?: number;
  /** Techo inclinado: separación entre el panel y las tejas (cm). */
  separation_cm?: number;
  same_slope?: boolean;
  centered?: boolean;
  reaches_eaves?: boolean;
  black_with_frame?: boolean;
  rails_protrude?: boolean;
  wiring_hidden?: boolean;
  /** Techo plano: altura del antepecho (cm). */
  parapet_cm?: number;
  hidden_by_parapet?: boolean;
  aligned_continuous?: boolean;
  equipment_hidden?: boolean;
}

export type PanelCheckResult = "cumple" | "aviso" | "falta_dato";

export interface PanelCheck {
  key: keyof PanelSpecData;
  label: string;
  value: string | null;
  result: PanelCheckResult;
  /** Lo que pide el Manual: «≤ 10 cm», «Sí», «No»… */
  limit: string | null;
}

/** GET /api/projects/:id/paneles */
export interface PanelSpecStatus {
  /** Quien tramita, en planos técnicos o con una modificación abierta. */
  can_edit: boolean;
  data: PanelSpecData;
  submitted_at: string | null;
  checks: PanelCheck[];
  separation_max_cm: number;
  parapet_max_cm: number;
}
