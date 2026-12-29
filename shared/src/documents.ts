// Tipos del dominio "documents" (Agente C). Reflejan las respuestas de
// api/src/routes/{documents,annotations}.ts. Los números (tamaños) llegan como number.
import type { CdeState, DocumentCategory } from "./domain";

/** Tipos de archivo aceptados (validados por contenido en la API). */
export const ACCEPTED_FILE_TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
} as const;
export const ACCEPTED_FILE_EXTENSIONS = [
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".docx",
  ".dwg",
  ".dxf",
  ".ifc",
];

/** Derivados que genera el servidor para ver una versión en el navegador (0082, ADR 0014). */
export const RENDITION_KINDS = ["dxf", "glb", "bim"] as const;
export type RenditionKind = (typeof RENDITION_KINDS)[number];
export type RenditionStatus = "pendiente" | "listo" | "fallido" | "no_disponible";

export interface RenditionView {
  kind: RenditionKind;
  status: RenditionStatus;
  size_bytes: number | null;
  meta: Record<string, unknown>;
  error: string | null;
  updated_at: string;
}

/** GET /api/document-versions/:id/renditions */
export interface RenditionsResponse {
  /** El formato de la versión necesita conversión para verse (DWG, IFC). */
  convertible: boolean;
  renditions: RenditionView[];
}

export interface DocumentVersionView {
  id: string;
  document_id: string;
  version_number: number;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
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

export interface DocumentView {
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
  updated_at: string;
}

/** GET /api/projects/:id/documents */
export interface DocumentListItem extends DocumentView {
  current_version: DocumentVersionView | null;
}
export interface DocumentListResponse {
  documents: DocumentListItem[];
  nextCursor: string | null;
}

/** GET /api/documents/:id */
export interface DocumentDetailResponse {
  document: DocumentView;
  versions: DocumentVersionView[];
  /** R2.5: la versión vigente se puede descargar sellada (juego ejecutivo aprobado). */
  sealable: boolean;
}

/** POST /api/projects/:id/documents y POST /api/documents/:id/versions (201) */
export interface DocumentUploadResponse {
  document: DocumentView;
  version: DocumentVersionView;
}

export type AnnotationType = "comment" | "highlight" | "rectangle" | "note" | "marker";
export type AnnotationVisibility = "internal" | "project_members" | "published";
export type AnnotationStatus = "open" | "resolved" | "archived";

export interface AnnotationView {
  id: string;
  document_version_id: string;
  author_id: string;
  author_name: string | null;
  page_number: number;
  annotation_type: AnnotationType;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
  content: string | null;
  visibility: AnnotationVisibility;
  status: AnnotationStatus;
  created_at: string;
  updated_at: string;
}

/** POST /api/document-versions/:id/annotations */
export interface AnnotationInput {
  pageNumber?: number;
  annotationType: AnnotationType;
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
  content?: string | null;
  visibility?: AnnotationVisibility;
}

/** Respuesta a un comentario (0091). Se firma por área o papel, sin datos de la persona. */
export interface AnnotationReplyView {
  id: string;
  annotation_id: string;
  author_id: string;
  author_label: string;
  content: string;
  created_at: string;
}

/** GET /api/documents/:id/annotations: comentario de cualquier versión, con sus respuestas. */
export interface AnnotationThreadView extends AnnotationView {
  author_label: string;
  version_number: number;
  replies: AnnotationReplyView[];
}

/** PATCH /api/annotations/:id (al menos un campo) */
export interface AnnotationPatch {
  status?: AnnotationStatus;
  content?: string | null;
  visibility?: AnnotationVisibility;
}

// Documentación de Costasur en el visor (0090): lo que Costasur emite o comunica en el expediente.

/** Documento registrado por un área de Costasur (carta, licencia, informe…). */
export interface CostasurDocument extends DocumentView {
  /** Área que lo emitió (por ejemplo, «Control de Obras» o «Administración General»). */
  issuer: string;
  current_version: DocumentVersionView | null;
}

/** Aviso de Costasur al usuario sobre este expediente (sus propias notificaciones). */
export interface CostasurMessage {
  id: string;
  project_id: string | null;
  notification_type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}

export interface CorrespondenceResponse {
  documents: CostasurDocument[];
  /** Formularios del expediente (autorización, Entrega 01.01, Registro de Obra); `issuer` es quien lo presentó. */
  forms: CostasurDocument[];
  /** Lo demás que se ve del expediente fuera de los espacios (reportes, fotos, planos anteriores). */
  others: CostasurDocument[];
  messages: CostasurMessage[];
}
