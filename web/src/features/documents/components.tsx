/*
 * Contrato de componentes del centro documental (Ola 2).
 * Las firmas (props) están congeladas: los portales (agentes E, F, G) los usan ya.
 * Cada implementación vive en su propio archivo de esta carpeta y se reexporta aquí.
 */
import type { DocumentCategory, WorkflowStage } from "@cde/shared";
import type { ReviewRow } from "../architect/reviewStatus";

export interface DocumentCenterProps {
  projectId: string;
  /** Categorías que se muestran y que se pueden cargar en esta vista. */
  categories?: DocumentCategory[];
  /** Permite cargar documentos y nuevas versiones (la BD decide si realmente se puede). */
  canUpload?: boolean;
  /** Etapa de revisión: habilita el panel de decisión sobre la versión vigente. */
  reviewStage?: WorkflowStage;
  /** Título de la sección (por defecto, «Documentos del expediente»). */
  title?: string;
  /**
   * «Ver» sobre la versión vigente: si la página ya muestra ese documento en otro visor (espacio
   * de revisión, juego de planos), lo enfoca allí y devuelve true; así no se abre un segundo visor.
   */
  onOpenCurrent?: (documentId: string) => boolean;
}

export interface DocumentViewerProps {
  documentId: string;
  /** Versión concreta; por defecto, la vigente. */
  versionId?: string;
  /** Permite crear anotaciones (la BD decide si realmente se puede). */
  canAnnotate?: boolean;
  /**
   * Revisiones del expediente (quien las ve): el visor muestra el sello de Arquitectura y el
   * dictamen de la disciplina de la versión vigente. Sin ellas, solo el sello.
   */
  reviews?: ReviewRow[];
}

export interface DocumentUploadButtonProps {
  projectId: string;
  category: DocumentCategory;
  /** Si se da, el diálogo deja elegir entre estas categorías (documento nuevo). */
  categories?: DocumentCategory[];
  /** Título fijo (por ejemplo, para hojas predefinidas de un juego de planos). */
  fixedTitle?: string;
  /** Si existe, sube una nueva versión de ese documento en lugar de crear otro. */
  documentId?: string;
  label?: string;
  onUploaded?: (documentId: string) => void;
}

export interface ReviewDecisionPanelProps {
  projectId: string;
  versionId: string;
  stage: WorkflowStage;
  onDecided?: () => void;
  /** Si quien revisa no puede aprobar este documento, el motivo (se desactiva «Aprobar»). */
  approveBlockedReason?: string;
  /**
   * Un departamento de disciplina no aprueba: da dictamen «Favorable» y el plano pasa al sello
   * de Arquitectura (0083). Cambia el texto del botón y del aviso; la decisión sigue siendo
   * `aprobado`.
   */
  approveLabel?: string;
  /** Explicación corta bajo los botones (qué pasa al registrar). */
  note?: string;
}

/** Lista de documentos del expediente con versión vigente, historial, carga y revisión. */
export { DocumentCenter } from "./DocumentCenter";
/** Visor PDF con anotaciones por página, visor DXF de solo lectura y descarga del resto. */
export { DocumentViewer } from "./DocumentViewer";
export { useWorkspaceFocus } from "./useWorkspaceFocus";
/** Botón de carga (v1 o nueva versión) con validación, progreso y errores claros. */
export { DocumentUploadButton } from "./DocumentUploadButton";
/** Decisión de revisión (aprobar, devolver, rechazar, comentar) sobre una versión vigente. */
export { ReviewDecisionPanel } from "./ReviewDecisionPanel";
