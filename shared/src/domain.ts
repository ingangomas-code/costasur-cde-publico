// Tipos de dominio compartidos entre api y web. Reflejan db/migrations/0001_baseline.sql.

export const ROLE_KEYS = [
  "admin_general",
  "gobernanza",
  "propietario",
  "arquitecto",
  "contratista",
  "revision_tecnica",
  "control_obras",
  "legal",
  "electrica",
  "hidrosanitaria",
  "paisajismo",
  "mensura",
  "seguridad",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const PROJECT_PHASES = [
  "autorizacion_inicial",
  "anteproyecto",
  "revision_tecnica",
  "directorio",
  "planos_tecnicos",
  "inicio_obra",
  "obra_activa",
  "cierre",
  "archivo",
] as const;
export type ProjectPhase = (typeof PROJECT_PHASES)[number];

export const OPERATIONAL_STATUSES = [
  "en_revision",
  "aprobado",
  "pendiente_inspeccion",
  "obra_autorizada",
  "obra_activa",
  "critica",
  "paralizada",
  "finalizada",
  "archivada",
] as const;
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number];

export type CdeState = "wip" | "shared" | "published" | "archive";
/** Tenencia según el Manual 2026 y el Formulario 01.01 (R1.1). */
export type PropertyType = "solar" | "punto_de_villa" | "apartamento" | "townhouse";
/** Estatus del activo: solar (sin construir) → villa (construida o declarada). */
export type BuildStatus = "solar" | "villa";
export type AdjacentTo = "mar" | "golf" | "lago" | "ninguno";
/** Tipos de trámite (Registro de Obra 01.05). No existe «obra menor» (R1.3). */
export type ProjectType =
  | "obra_nueva"
  | "remodelacion"
  | "anexo"
  | "demolicion"
  | "mantenimiento"
  | "paisajismo"
  | "paneles_solares";
/** Vía de trámite derivada del tipo: qué fases recorre tras la autorización. */
export type ProcedureTrack = "mayor" | "paneles" | "registro";
export type MembershipRole =
  "propietario" | "arquitecto" | "contratista" | "revisor" | "control_obras" | "observador";
export type WorkflowStage =
  | "autorizacion"
  | "anteproyecto"
  | "planos_tecnicos"
  | "legal"
  | "inicio_obra"
  /** R3.4: nuevas versiones de los planos con la obra activa. */
  | "modificacion";
export type ReviewDecision = "comentado" | "devuelto" | "aprobado" | "rechazado";

export const DOCUMENT_CATEGORIES = [
  "autorizacion",
  "legal",
  "anteproyecto",
  "planta_conjunto",
  "planta_nivel",
  "elevaciones",
  "secciones",
  "curvas_nivel",
  "anexos",
  "arquitectonico",
  "estructural",
  "electrico",
  "hidrosanitario",
  "climatizacion",
  "paisajismo",
  "memoria_descriptiva",
  "inicio_obra",
  "licencia",
  "inspeccion",
  "reporte",
  "fotografia",
  "cad",
  "otro",
  // Formulario de Entrega 01.01 §5 (R1.6)
  "formulario_entrega",
  "calculo_areas",
  "planta_techos",
  "materiales_fachada",
  "perspectivas",
  "equipos_auxiliares",
  "contexto_colindantes",
  // Directorio, Registro de Obra 01.05, paneles, mensura y cierre
  "carta_directorio",
  "registro_obra",
  "cronograma",
  "contrato_energia",
  "levantamiento_limites",
  "acta_terminacion",
  "as_built",
  // R2.4: constancias de permisos de instituciones dominicanas (las sube el propietario)
  "permiso_institucional",
  // R3.1: comprobante de la tasa de licencia de obra (evidencia; el CDE no cobra)
  "comprobante_tasa",
  // Modelo BIM (IFC), opcional en anteproyecto y planos técnicos (0082, ADR 0014)
  "modelo_bim",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

/**
 * Paquete de cada etapa: lo que se dictamina en ella y lo que, pendiente, impide cerrarla.
 * Mismo contenido que internal.stage_package (migración 0052). Paisajismo y «otro» se
 * pueden subir en anteproyecto sin formar parte del paquete (no frenan la etapa).
 */
export const STAGE_PACKAGES = {
  anteproyecto: [
    "anteproyecto",
    "planta_conjunto",
    "planta_nivel",
    "elevaciones",
    "secciones",
    "curvas_nivel",
    "memoria_descriptiva",
    "anexos",
    "formulario_entrega",
    "calculo_areas",
    "planta_techos",
    "materiales_fachada",
    "perspectivas",
    "equipos_auxiliares",
    "contexto_colindantes",
    "modelo_bim",
  ],
  planos_tecnicos: [
    "arquitectonico",
    "estructural",
    "electrico",
    "hidrosanitario",
    "climatizacion",
    "paisajismo",
    "memoria_descriptiva",
    "contrato_energia",
    "modelo_bim",
  ],
} as const satisfies Record<"anteproyecto" | "planos_tecnicos", readonly DocumentCategory[]>;

export interface Profile {
  id: string;
  email: string;
  display_name: string;
  phone: string | null;
  status: "pending" | "active" | "suspended";
  is_demo: boolean;
}

export interface Property {
  id: string;
  property_code: string;
  property_type: PropertyType;
  build_status: BuildStatus;
  name: string;
  address: string | null;
  sector: string | null;
  /** Sector normativo (kb.sector_rules.id). */
  sector_id: string | null;
  owner_user_id: string | null;
  area_m2: string | null; // numeric llega como string desde pg
  lot_front_m: string | null;
  lot_depth_m: string | null;
  lot_polygon: { type: "Polygon"; coordinates: number[][][] } | null;
  adjacent_to: AdjacentTo | null;
  mean_elevation_m: string | null;
  elevation_drop_m: string | null;
  neighbors: string | null;
  easements: string | null;
  merged_lots: number;
  setback_overrides: { front?: number; rear?: number; side?: number } | null;
  cadastral_designation: string | null;
  latitude: string | null;
  longitude: string | null;
  status: "active" | "archived" | "pending_validation";
  legal_reference: string | null;
  data_source: string | null;
  created_at: string;
  updated_at: string;
}

export interface Project {
  id: string;
  property_id: string;
  project_code: string;
  title: string;
  project_type: ProjectType;
  /** Vía derivada del tipo (columna generada en la BD). */
  procedure_track: ProcedureTrack;
  /** Versión del Manual con la que se tramita (p. ej. «CSD-PLD-POL-01.02 VR.4»). */
  norm_version: string | null;
  phase: ProjectPhase;
  cde_status: CdeState;
  operational_status: OperationalStatus;
  progress_percent: string;
  created_by: string;
  start_date: string | null;
  target_end_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentRecord {
  id: string;
  project_id: string;
  category: DocumentCategory;
  title: string;
  description: string | null;
  cde_state: CdeState;
  visible_to_owner: boolean;
  current_version_id: string | null;
  created_by: string;
  created_at: string;
}

export interface DocumentVersion {
  id: string;
  document_id: string;
  version_number: number;
  original_filename: string;
  mime_type: string;
  file_size_bytes: string;
  checksum_sha256: string;
  cde_state: CdeState;
  uploaded_by: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface ApiErrorBody {
  error: string;
  details?: unknown;
}
