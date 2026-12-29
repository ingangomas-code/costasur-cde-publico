// Tipos del dominio "inventario y expedientes" (Agente B). Contrato: docs/api-contract.md.
// Convencion: columnas numeric de nivel superior llegan como string (pg); dentro de
// objetos anidados construidos con jsonb llegan como number.
import type {
  AdjacentTo,
  BuildStatus,
  CdeState,
  DocumentCategory,
  MembershipRole,
  OperationalStatus,
  Project,
  ProjectPhase,
  ProjectType,
  Property,
  PropertyType,
  ProcedureTrack,
  ReviewDecision,
  WorkflowStage,
} from "./domain";

export const PROPERTY_TYPES = [
  "solar",
  "punto_de_villa",
  "apartamento",
  "townhouse",
] as const satisfies readonly PropertyType[];
export const BUILD_STATUSES = ["solar", "villa"] as const satisfies readonly BuildStatus[];
export const ADJACENT_TO = [
  "mar",
  "golf",
  "lago",
  "ninguno",
] as const satisfies readonly AdjacentTo[];
export const PROPERTY_STATUSES = ["active", "archived", "pending_validation"] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const PROJECT_TYPES = [
  "obra_nueva",
  "remodelacion",
  "anexo",
  "demolicion",
  "mantenimiento",
  "paisajismo",
  "paneles_solares",
] as const satisfies readonly ProjectType[];

/** Vía de cada tipo (misma regla que internal.procedure_track en la BD). */
export const PROCEDURE_TRACK: Record<ProjectType, ProcedureTrack> = {
  obra_nueva: "mayor",
  remodelacion: "mayor",
  anexo: "mayor",
  demolicion: "registro",
  mantenimiento: "registro",
  paisajismo: "registro",
  paneles_solares: "paneles",
};

export const WORKFLOW_STAGES = [
  "autorizacion",
  "anteproyecto",
  "planos_tecnicos",
  "legal",
  "inicio_obra",
  "modificacion",
] as const satisfies readonly WorkflowStage[];

export const REVIEW_DECISIONS = [
  "comentado",
  "devuelto",
  "aprobado",
  "rechazado",
] as const satisfies readonly ReviewDecision[];

/** Estados operativos que Control de Obras puede fijar durante la obra. */
export const CONTROL_STATUSES = [
  "obra_activa",
  "critica",
  "paralizada",
  "finalizada",
] as const satisfies readonly OperationalStatus[];
export type ControlStatus = (typeof CONTROL_STATUSES)[number];

/** Toda respuesta de listado lleva el cursor de la pagina siguiente (null al final). */
export interface Paginated {
  nextCursor: string | null;
}

export interface PageParams {
  limit?: number;
  cursor?: string;
}

// --- Activos ---------------------------------------------------------------

export interface PropertyProjectSummary {
  id: string;
  project_code: string;
  title: string;
  phase: ProjectPhase;
  operational_status: OperationalStatus;
  progress_percent: number;
}

export interface PropertyListItem extends Property {
  /** Expedientes no archivados del activo. */
  projects: PropertyProjectSummary[];
}

export interface PropertiesResponse extends Paginated {
  properties: PropertyListItem[];
}

export interface PropertyDetailProject extends PropertyProjectSummary {
  project_type: ProjectType;
  cde_status: CdeState;
  created_at: string;
}

export interface PropertyEvent {
  id: string;
  event_type: "created" | "metadata_correction" | "ownership_change" | (string & {});
  /** Columna -> { old, new } en correcciones; datos de alta en "created". */
  changes: Record<string, unknown>;
  comment: string | null;
  actor_id: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface PropertyDetail extends Property {
  /** Todos los expedientes visibles del activo, incluido el historial archivado. */
  projects: PropertyDetailProject[];
  /** Ultimos 100 eventos; vacio si el rol no puede ver el historial (p. ej. propietario). */
  history: PropertyEvent[];
  /** Retiros efectivos (sector o ajuste del solar × factor de solares unidos); null sin sector. */
  setbacks: PropertySetbacks | null;
  /** Reglas del sector normativo (kb); null sin sector. Numéricos como number (jsonb). */
  sector_rule: PropertySectorRule | null;
}

export interface PropertySetbacks {
  front_m: number;
  rear_m: number | null;
  side_m: number;
  side_factor: number;
  source: "sector" | "ajuste del solar";
}

export interface PropertySectorRule {
  id: string;
  name: string;
  typology: "T1" | "T2" | "T3" | "T4";
  max_height_m: number;
  max_levels: number;
  max_npt_m: number;
  flat_roof_max_pct: number;
  is_villa_point: boolean;
}

export interface PropertyDetailResponse {
  property: PropertyDetail;
}

export interface PropertyResponse {
  property: Property;
}

export interface CreatePropertyInput {
  propertyCode: string;
  propertyType: PropertyType;
  name: string;
  address?: string | null;
  sector?: string | null;
  ownerUserId?: string | null;
  areaM2?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  status?: Exclude<PropertyStatus, "archived">;
  legalReference?: string | null;
  dataSource?: string | null;
}

/** Correccion de metadata: el codigo del activo es permanente y no se corrige. */
export type UpdatePropertyInput = Partial<
  Omit<CreatePropertyInput, "propertyCode" | "status"> & { status: PropertyStatus }
>;

// --- Expedientes -----------------------------------------------------------

export interface ProjectPropertyRef {
  id: string;
  property_code: string;
  name: string;
  property_type: PropertyType;
  build_status: BuildStatus;
}

export interface ProjectListItem extends Project {
  property: ProjectPropertyRef | null;
}

export interface ProjectsResponse extends Paginated {
  projects: ProjectListItem[];
}

export interface ProjectsQuery extends PageParams {
  phase?: ProjectPhase;
  status?: OperationalStatus;
  propertyId?: string;
}

export interface ProjectPropertyDetail extends ProjectPropertyRef {
  address: string | null;
  sector: string | null;
  owner_user_id: string | null;
  status: PropertyStatus;
}

export interface ProjectMember {
  id: string;
  user_id: string;
  /** null si el perfil no es visible para quien consulta (p. ej. miembro pendiente). */
  display_name: string | null;
  email: string | null;
  membership_role: MembershipRole;
  department_id: string | null;
  department_slug: string | null;
  department_name: string | null;
  status: "pending" | "active";
  created_at: string;
  /** Tramitador: puede subir y someter los paquetes del expediente (R1.4). */
  can_submit: boolean;
}

export interface ProjectSubmittersResponse {
  submitters: { user_id: string; membership_role: MembershipRole }[];
}

/** Conteos calculados con RLS: reflejan solo lo que el usuario puede ver. */
export interface ProjectSummaryCounts {
  documents: number;
  reviews: number;
  pending_requests: number;
  open_incidents: number;
  logbook_entries: number;
  open_inspections: number;
  active_licenses: number;
}

export interface ProjectDetail extends Project {
  property: ProjectPropertyDetail | null;
  members: ProjectMember[];
  summary: ProjectSummaryCounts;
}

export interface ProjectDetailResponse {
  project: ProjectDetail;
}

export interface ProjectResponse {
  project: Project;
}

export interface CreateProjectInput {
  propertyId: string;
  title: string;
  projectType: ProjectType;
  architectEmail: string;
  projectCode?: string;
}

// --- Workflow --------------------------------------------------------------

export interface WorkflowEvent {
  id: string;
  project_id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string | null;
  event_type: string;
  from_state: string | null;
  to_state: string | null;
  entity_type: string | null;
  entity_id: string | null;
  comment: string | null;
  metadata: Record<string, unknown>;
  visible_to_owner: boolean;
  created_at: string;
}

export interface WorkflowEventsResponse extends Paginated {
  events: WorkflowEvent[];
}

export interface Review {
  id: string;
  project_id: string;
  document_version_id: string;
  department_id: string;
  department_slug: string | null;
  department_name: string | null;
  reviewer_id: string;
  reviewer_name: string | null;
  workflow_stage: WorkflowStage;
  decision: ReviewDecision | "pendiente";
  comment: string | null;
  document_id: string | null;
  document_title: string | null;
  document_category: DocumentCategory | null;
  version_number: number | null;
  created_at: string;
  updated_at: string;
}

export interface ReviewsResponse extends Paginated {
  reviews: Review[];
}

export interface CreateReviewInput {
  documentVersionId: string;
  stage: WorkflowStage;
  decision: ReviewDecision;
  comment?: string;
}

export interface AuthorizeContractorInput {
  contractorEmail: string;
}

export interface ProjectMembership {
  id: string;
  project_id: string;
  user_id: string;
  membership_role: MembershipRole;
  department_id: string | null;
  status: "pending" | "active" | "revoked";
  invited_by: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMembershipResponse {
  member: ProjectMembership;
}

export interface SetProjectStatusInput {
  status: ControlStatus;
  comment?: string;
}

// --- Solicitud de proyecto iniciada por el contratista ---------------------

export const CONTRACTOR_PROJECT_REQUEST_STATUSES = [
  "submitted",
  "in_review",
  "approved",
  "rejected",
] as const;
export type ContractorProjectRequestStatus = (typeof CONTRACTOR_PROJECT_REQUEST_STATUSES)[number];
export type DepartmentReviewStatus = "pending" | "in_review" | "approved" | "rejected";
export const CONTRACTOR_PROJECT_REVIEW_DEPARTMENTS = ["legal", "control_obras"] as const;
export type ContractorProjectReviewDepartment =
  (typeof CONTRACTOR_PROJECT_REVIEW_DEPARTMENTS)[number];
export const CONTRACTOR_PROJECT_REVIEW_DECISIONS = ["in_review", "approved", "rejected"] as const;
export type ContractorProjectReviewDecision = (typeof CONTRACTOR_PROJECT_REVIEW_DECISIONS)[number];

export interface ContractorProjectRequest {
  id: string;
  requested_by: string;
  requested_by_name: string | null;
  property_reference: string;
  project_title: string;
  project_type: ProjectType;
  owner_name: string;
  owner_email: string;
  architect_email: string | null;
  company_name: string;
  company_phone: string | null;
  work_items: string;
  estimated_duration: string;
  status: ContractorProjectRequestStatus;
  legal_status: DepartmentReviewStatus;
  legal_note: string | null;
  legal_reviewed_by: string | null;
  legal_reviewed_at: string | null;
  control_status: DepartmentReviewStatus;
  control_note: string | null;
  control_reviewed_by: string | null;
  control_reviewed_at: string | null;
  property_id: string | null;
  owner_user_id: string | null;
  project_id: string | null;
  project_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContractorProjectRequestsResponse extends Paginated {
  requests: ContractorProjectRequest[];
}

export interface ContractorProjectRequestResponse {
  request: ContractorProjectRequest;
}

export interface CreateContractorProjectRequestInput {
  propertyReference: string;
  projectTitle: string;
  projectType: ProjectType;
  ownerName: string;
  ownerEmail: string;
  architectEmail?: string | null;
  companyName: string;
  companyPhone?: string | null;
  workItems: string;
  estimatedDuration: string;
}

export interface ReviewContractorProjectRequestInput {
  department: ContractorProjectReviewDepartment;
  decision: ContractorProjectReviewDecision;
  note?: string;
}

// --- Metricas ----------------------------------------------------------------

/** Solo avance fisico y operativo; nada financiero. Todo se cuenta con RLS. */
export interface MetricsOverview {
  properties: {
    total: number;
    byType: Partial<Record<PropertyType, number>>;
    byBuildStatus: Partial<Record<BuildStatus, number>>;
  };
  projects: {
    total: number;
    byPhase: Partial<Record<ProjectPhase, number>>;
    byStatus: Partial<Record<OperationalStatus, number>>;
  };
  works: {
    /** Expedientes en obra activa. */
    active: number;
    /** Avance fisico medio (0-100) de las obras activas; null si no hay ninguna. */
    averagePhysicalProgress: number | null;
  };
  incidents: { open: number; critical: number };
  contractorRequests: { pending: number };
  inspections: { pending: number };
  contractorProjectRequests: { pending: number };
}

export interface MetricsOverviewResponse {
  overview: MetricsOverview;
}

/** Punto de la curva de avance físico: avance acumulado (máximo registrado) a esa fecha. */
export interface ProgressPoint {
  date: string; // YYYY-MM-DD
  progress: number; // 0-100
}

/** Curva de avance físico de un expediente según su bitácora (nunca financiera). */
export interface ProjectProgressSeries {
  projectId: string;
  projectCode: string;
  title: string;
  phase: ProjectPhase;
  operationalStatus: OperationalStatus;
  points: ProgressPoint[];
}

export interface ProgressHistoryResponse {
  series: ProjectProgressSeries[];
}
