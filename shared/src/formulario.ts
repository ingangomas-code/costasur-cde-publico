/*
 * Formulario de Entrega digital (01.01) y takeoff capa 1 (R2.2, migración 0058).
 * Los campos y sus reglas viven en la BD (internal.delivery_form_fields y
 * app.delivery_form_takeoff); aquí solo se describen para la pantalla.
 */

export type DeliveryFormField =
  | "area_solar_m2"
  | "solares"
  | "huella_m2"
  | "construccion_total_m2"
  | "area_verde_m2"
  | "rodamiento_m2"
  | "niveles"
  | "altura_cumbrera_m"
  | "npt_m"
  | "retiro_frontal_m"
  | "retiro_posterior_m"
  | "retiro_lateral_izq_m"
  | "retiro_lateral_der_m"
  | "techo_plano_pct"
  | "pendiente_principal_grados"
  | "pendiente_secundaria_grados"
  | "dormitorios"
  | "estacionamientos"
  | "estacionamientos_techados";

export interface DeliveryFormFieldDef {
  key: DeliveryFormField;
  label: string;
  unit: string;
  /** Paso del campo numérico (enteros para niveles, dormitorios, plazas…). */
  step: number;
  optional?: boolean;
}

/** Secciones del formulario, en el orden del 01.01. */
export const DELIVERY_FORM_SECTIONS: { title: string; fields: DeliveryFormFieldDef[] }[] = [
  {
    title: "Solar",
    fields: [
      { key: "area_solar_m2", label: "Área del solar", unit: "m²", step: 0.01 },
      { key: "solares", label: "Solares unidos", unit: "", step: 1, optional: true },
    ],
  },
  {
    title: "Áreas",
    fields: [
      { key: "huella_m2", label: "Huella (ocupación)", unit: "m²", step: 0.01 },
      { key: "construccion_total_m2", label: "Construcción total", unit: "m²", step: 0.01 },
      { key: "area_verde_m2", label: "Área verde", unit: "m²", step: 0.01 },
      { key: "rodamiento_m2", label: "Rodamiento", unit: "m²", step: 0.01 },
    ],
  },
  {
    title: "Alturas",
    fields: [
      { key: "niveles", label: "Niveles", unit: "", step: 1 },
      { key: "altura_cumbrera_m", label: "Altura de cumbrera", unit: "m", step: 0.01 },
      { key: "npt_m", label: "Altura del NPT", unit: "m", step: 0.01 },
    ],
  },
  {
    title: "Retiros",
    fields: [
      { key: "retiro_frontal_m", label: "Frontal", unit: "m", step: 0.01 },
      { key: "retiro_posterior_m", label: "Posterior", unit: "m", step: 0.01 },
      { key: "retiro_lateral_izq_m", label: "Lateral izquierdo", unit: "m", step: 0.01 },
      { key: "retiro_lateral_der_m", label: "Lateral derecho", unit: "m", step: 0.01 },
    ],
  },
  {
    title: "Techos",
    fields: [
      { key: "techo_plano_pct", label: "Techo plano", unit: "%", step: 0.1 },
      {
        key: "pendiente_principal_grados",
        label: "Pendiente del techo principal",
        unit: "°",
        step: 0.5,
      },
      {
        key: "pendiente_secundaria_grados",
        label: "Pendiente de techos secundarios",
        unit: "°",
        step: 0.5,
      },
    ],
  },
  {
    title: "Programa",
    fields: [
      { key: "dormitorios", label: "Dormitorios", unit: "", step: 1 },
      { key: "estacionamientos", label: "Estacionamientos", unit: "", step: 1 },
      { key: "estacionamientos_techados", label: "Estacionamientos techados", unit: "", step: 1 },
    ],
  },
];

export type DeliveryFormData = Partial<Record<DeliveryFormField, number | null>>;

/** cumple · aviso (fuera de norma, no bloquea: G1) · falta_dato (bloquea: G2). */
export type TakeoffResult = "cumple" | "aviso" | "falta_dato";

export interface TakeoffRow {
  rule: string;
  label: string;
  value: number | null;
  limit_value: number | null;
  unit: string;
  comparison: string | null;
  result: TakeoffResult;
  source: string;
}

export interface DeliveryForm {
  project_id: string;
  data: DeliveryFormData;
  updated_at: string;
  submitted_at: string | null;
  /** Foto del takeoff al someter: la que ven el Comité y el Directorio. */
  takeoff: TakeoffRow[] | null;
}

export interface DeliveryFormResponse {
  form: DeliveryForm | null;
  /** Takeoff de lo guardado ahora mismo. */
  takeoff: TakeoffRow[];
}

/** Datos del propietario en el formulario (§2). Datos personales: no los ve Administración. */
export interface DeliveryFormOwner {
  nombres: string;
  apellidos: string;
  telefono: string | null;
  correo: string | null;
  documento_identidad: string | null;
  updated_at: string;
}

export interface DeliveryFormOwnerResponse {
  /** null si aún no se llenaron o si quien pregunta no puede verlos. */
  owner: DeliveryFormOwner | null;
  /** Si ya están llenos (lo sabe quien tramita aunque no sea el propietario). */
  complete: boolean;
}

export interface DeliveryFormOwnerInput {
  nombres: string;
  apellidos: string;
  telefono?: string | null;
  correo?: string | null;
  documento?: string | null;
}
