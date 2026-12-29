/*
 * Lógica pura del centro documental: validación de carga, tipo de visor, estados de versión
 * y mensajes de error. Sin React ni red, para probarla con Vitest.
 * La BD es la autoridad: estas reglas solo evitan viajes inútiles y explican los rechazos.
 */
import {
  ACCEPTED_FILE_EXTENSIONS,
  STAGE_PACKAGES,
  type DocumentCategory,
  type DocumentListItem,
  type DocumentUploadResponse,
  type DocumentVersionView,
  type ReviewDecision,
  type WorkflowStage,
} from "@cde/shared";
import { ApiError } from "../../lib/api";

/** Igual que el valor por defecto de `CDE_MAX_UPLOAD_MB` en la API (la API responde 413 si cambia). */
export const MAX_UPLOAD_MB = 200;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/** Atributo `accept` del selector de archivos. */
export const ACCEPT_ATTRIBUTE = ACCEPTED_FILE_EXTENSIONS.join(",");
export const ACCEPTED_FORMATS_TEXT = "PDF, PNG, JPG, DOCX, DWG, DXF o IFC";

export function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? "" : filename.slice(dot).toLowerCase();
}

/** Valida tamaño y extensión antes de subir. Devuelve el mensaje de error o `null`. */
export function validateUploadFile(
  file: Pick<File, "name" | "size">,
  maxBytes = MAX_UPLOAD_BYTES,
): string | null {
  const extension = fileExtension(file.name);
  if (!ACCEPTED_FILE_EXTENSIONS.includes(extension)) {
    return `Formato no admitido${extension ? ` (${extension})` : ""}. Usa ${ACCEPTED_FORMATS_TEXT}.`;
  }
  if (file.size === 0) return "El archivo está vacío.";
  if (file.size > maxBytes) {
    return `El archivo pesa ${formatBytes(file.size)} y el máximo es ${formatBytes(maxBytes)}.`;
  }
  return null;
}

/** Título sugerido a partir del nombre del archivo: «plano_electrico-v2.pdf» → «plano electrico v2». */
export function titleFromFilename(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  return base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString("es-DO", { maximumFractionDigits: 0 })} kB`;
  return `${(kb / 1024).toLocaleString("es-DO", { maximumFractionDigits: 1 })} MB`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("es-DO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Mensaje en español claro para un error de subida (413, 415, 403…). */
export function uploadErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return error instanceof Error && error.message
      ? error.message
      : "No fue posible subir el archivo.";
  }
  switch (error.status) {
    case 0:
      return "No hay conexión con la API del CDE. Revisa tu red e inténtalo de nuevo.";
    case 413:
      return `El archivo supera el tamaño máximo permitido (${MAX_UPLOAD_MB} MB).`;
    case 415:
      return `Tipo de archivo no permitido o la extensión no coincide con el contenido. Formatos aceptados: ${ACCEPTED_FORMATS_TEXT}.`;
    case 403:
      return `No tienes permiso para cargar este documento en la fase actual del expediente. ${detail(error)}`.trim();
    case 404:
      return "El expediente o el documento ya no está disponible para tu usuario.";
    default:
      return error.message || "No fue posible subir el archivo.";
  }
}

/** Errores de permiso de la BD (RLS o gates `app.*`) explicados. */
export function permissionAwareMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return `La base de datos no permite esta acción para tu rol. ${detail(error)}`.trim();
    }
    if (error.status === 409)
      return `La acción no aplica en el estado actual. ${detail(error)}`.trim();
    if (error.status === 0) return "No hay conexión con la API del CDE.";
    return error.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

function detail(error: ApiError): string {
  const message = error.message?.trim();
  if (!message || /^error \d+$/i.test(message) || message === "Forbidden") return "";
  return `(${message.replace(/\.$/, "")}).`;
}

/** Aviso tras una carga correcta. */
export function uploadedToast(result: DocumentUploadResponse) {
  return {
    tone: "success" as const,
    title: `${result.document.title} · v${result.version.version_number}`,
    description:
      result.version.cde_state === "shared"
        ? "Cargado y sometido a revisión."
        : "Cargado como borrador. Sométela cuando esté lista.",
  };
}

/* ----------------------------------------------------------------- Listado */

/** Filtra por categorías y oculta los archivados salvo que se pidan; más recientes primero. */
export function filterDocuments<
  T extends Pick<DocumentListItem, "category" | "cde_state" | "updated_at">,
>(documents: T[], options: { categories?: DocumentCategory[]; showArchived?: boolean } = {}): T[] {
  return documents
    .filter((doc) => !options.categories || options.categories.includes(doc.category))
    .filter((doc) => options.showArchived || doc.cde_state !== "archive")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

/* ----------------------------------------------------------------- Visor por tipo */

export type ViewerKind = "pdf" | "dxf" | "dwg" | "ifc" | "image" | "docx" | "other";

export function viewerKind(
  version: Pick<DocumentVersionView, "mime_type" | "original_filename">,
): ViewerKind {
  const extension = fileExtension(version.original_filename);
  const mime = version.mime_type.toLowerCase();
  if (mime === "application/pdf" || extension === ".pdf") return "pdf";
  if (extension === ".dxf" || mime === "image/vnd.dxf") return "dxf";
  if (extension === ".dwg" || mime === "image/vnd.dwg") return "dwg";
  if (extension === ".ifc" || mime === "application/x-step") return "ifc";
  if (mime === "image/png" || mime === "image/jpeg") return "image";
  if (extension === ".docx") return "docx";
  return "other";
}

/* ----------------------------------------------------------------- Versiones */

/** Versiones de la más nueva a la más antigua (así llegan de la API; se reordena por si acaso). */
export function sortVersions<T extends Pick<DocumentVersionView, "version_number">>(versions: T[]) {
  return [...versions].sort((a, b) => b.version_number - a.version_number);
}

export function versionLabel(version: Pick<DocumentVersionView, "version_number">): string {
  return `v${version.version_number}`;
}

/** Solo la versión vigente en borrador (wip) se puede someter (la API responde 409 si no). */
export function canSubmitVersion(
  version: Pick<DocumentVersionView, "id" | "cde_state"> | null | undefined,
  currentVersionId: string | null,
): boolean {
  return Boolean(version && version.cde_state === "wip" && version.id === currentVersionId);
}

/** Resultado de revisión de una versión, a partir de su estado y sus marcas de tiempo. */
export type VersionOutcome =
  "approved" | "rejected" | "in_review" | "draft" | "archived" | "superseded";

export function versionOutcome(
  version: Pick<DocumentVersionView, "cde_state" | "submitted_at" | "approved_at" | "rejected_at">,
  /** `false` si ya no es la vigente: una versión sustituida no sigue «en revisión». */
  isCurrent = true,
): VersionOutcome {
  if (version.approved_at || version.cde_state === "published") return "approved";
  if (version.cde_state === "archive") return "archived";
  const resubmitted =
    version.cde_state === "shared" &&
    Boolean(
      version.submitted_at && version.rejected_at && version.submitted_at > version.rejected_at,
    );
  if (version.rejected_at && !resubmitted) return "rejected";
  if (!isCurrent) return "superseded";
  if (version.cde_state === "shared") return "in_review";
  return "draft";
}

export const VERSION_OUTCOME: Record<
  VersionOutcome,
  { label: string; tone: "success" | "danger" | "warning" | "neutral" | "info"; icon: string }
> = {
  approved: { label: "Aprobada", tone: "success", icon: "verified" },
  rejected: { label: "Devuelta o rechazada", tone: "danger", icon: "undo" },
  in_review: { label: "En revisión", tone: "warning", icon: "rate_review" },
  draft: { label: "Borrador", tone: "neutral", icon: "edit_note" },
  archived: { label: "Archivada", tone: "neutral", icon: "inventory_2" },
  superseded: { label: "Sustituida", tone: "neutral", icon: "history" },
};

export function shortHash(sha256: string): string {
  return sha256.slice(0, 12);
}

/* ----------------------------------------------------------------- Revisión */

export const STAGE_LABELS: Record<WorkflowStage, string> = {
  autorizacion: "Autorización inicial",
  anteproyecto: "Anteproyecto",
  planos_tecnicos: "Planos técnicos",
  legal: "Legal",
  inicio_obra: "Inicio de obra",
  modificacion: "Modificación",
};

const ANTEPROYECTO_CATEGORIES: readonly DocumentCategory[] = STAGE_PACKAGES.anteproyecto;
const PLANOS_TECNICOS_CATEGORIES: readonly DocumentCategory[] = STAGE_PACKAGES.planos_tecnicos;

/**
 * Refleja (no sustituye) la regla de `app.submit_workflow_review`: qué categorías se pueden
 * dictaminar en cada etapa. Legal e inicio de obra no restringen la categoría.
 */
export function stageAcceptsCategory(stage: WorkflowStage, category: DocumentCategory): boolean {
  if (stage === "autorizacion") return category === "autorizacion";
  if (stage === "anteproyecto") return ANTEPROYECTO_CATEGORIES.includes(category);
  if (stage === "planos_tecnicos") return PLANOS_TECNICOS_CATEGORIES.includes(category);
  return true;
}

/** Devolver y rechazar exigen un comentario que explique el motivo. */
export function decisionRequiresComment(decision: ReviewDecision): boolean {
  return decision === "devuelto" || decision === "rechazado";
}

export function validateDecision(decision: ReviewDecision | null, comment: string): string | null {
  if (!decision) return "Elige una decisión.";
  if (decisionRequiresComment(decision) && !comment.trim()) {
    return "Explica el motivo: el comentario es obligatorio al devolver o rechazar.";
  }
  if (decision === "comentado" && !comment.trim()) return "Escribe el comentario.";
  return null;
}
