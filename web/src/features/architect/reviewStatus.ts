import type { CdeState, DocumentCategory, ReviewDecision } from "@cde/shared";
import type { StatusTone } from "../../ui";
import type { DocumentWithCurrent } from "../documents/api";
import type { Review } from "../projects/api";

/*
 * Estado de revisión de cada documento a partir de su versión vigente y de las revisiones
 * registradas (GET /api/projects/:id/reviews). Lo decide la BD: aquí solo se traduce.
 *
 * Dos indicadores, nunca repetidos (0083):
 *   - el SELLO, que solo pone Arquitectura y Diseño (aprobado, devuelto, en revisión…);
 *   - el DICTAMEN del departamento de la disciplina (eléctrico, hidrosanitario, paisajismo),
 *     que es requisito para que Arquitectura selle.
 */

/** Fila de GET /api/projects/:id/reviews (trae el documento y la versión revisados). */
export type ReviewRow = Review & {
  reviewer_name?: string | null;
  department_slug?: string | null;
  department_name?: string | null;
  document_id?: string;
  document_title?: string;
  version_number?: number;
};

export type ReviewStatusKey =
  | "pending_upload"
  | "draft"
  | "in_review"
  | "commented"
  | "awaiting_seal"
  | "returned"
  | "rejected"
  | "approved"
  | "archived";

export interface ReviewStatus {
  key: ReviewStatusKey;
  label: string;
  tone: StatusTone;
  icon: string;
  /** Comentario de la última revisión de la versión vigente. */
  comment: string | null;
  /** El arquitecto puede subir una nueva versión (devuelto o rechazado). */
  needsNewVersion: boolean;
  versionNumber: number | null;
}

const STATUS: Record<ReviewStatusKey, Omit<ReviewStatus, "comment" | "versionNumber">> = {
  pending_upload: {
    key: "pending_upload",
    label: "Pendiente de archivo",
    tone: "neutral",
    icon: "upload_file",
    needsNewVersion: false,
  },
  draft: {
    key: "draft",
    label: "Borrador sin someter",
    tone: "neutral",
    icon: "edit_note",
    needsNewVersion: false,
  },
  in_review: {
    key: "in_review",
    label: "En revisión",
    tone: "warning",
    icon: "rate_review",
    needsNewVersion: false,
  },
  commented: {
    key: "commented",
    label: "Con comentarios",
    tone: "info",
    icon: "forum",
    needsNewVersion: false,
  },
  awaiting_seal: {
    key: "awaiting_seal",
    label: "Pendiente del sello",
    tone: "info",
    icon: "approval",
    needsNewVersion: false,
  },
  returned: {
    key: "returned",
    label: "Devuelto para corrección",
    tone: "danger",
    icon: "undo",
    needsNewVersion: true,
  },
  rejected: {
    key: "rejected",
    label: "Rechazado",
    tone: "danger",
    icon: "block",
    needsNewVersion: true,
  },
  approved: {
    key: "approved",
    label: "Aprobado",
    tone: "success",
    icon: "verified",
    needsNewVersion: false,
  },
  archived: {
    key: "archived",
    label: "Archivado",
    tone: "neutral",
    icon: "inventory_2",
    needsNewVersion: false,
  },
};

const DECISION_STATUS: Partial<Record<ReviewDecision | "pendiente", ReviewStatusKey>> = {
  aprobado: "approved",
  devuelto: "returned",
  rechazado: "rejected",
  comentado: "commented",
};

/** Revisiones de la versión vigente, de la más reciente a la más antigua. */
export function reviewsOfCurrentVersion(
  document: DocumentWithCurrent,
  reviews: ReviewRow[] | undefined,
): ReviewRow[] {
  const versionId = document.current_version?.id ?? document.current_version_id;
  if (!versionId || !reviews) return [];
  return reviews
    .filter((review) => review.document_version_id === versionId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/**
 * Estado del documento. Sin revisiones visibles (p. ej. el propietario no las ve) se deduce
 * del estado CDE de la versión vigente: compartida = en revisión, publicada = aprobada.
 */
export function documentReviewStatus(
  document: DocumentWithCurrent | null | undefined,
  reviews?: ReviewRow[],
): ReviewStatus {
  const version = document?.current_version ?? null;
  if (!document || !version)
    return { ...STATUS.pending_upload, comment: null, versionNumber: null };
  const latest = reviewsOfCurrentVersion(document, reviews)[0];
  const versionState: CdeState = version.cde_state;
  let key: ReviewStatusKey;
  if (versionState === "archive" || document.cde_state === "archive") key = "archived";
  else if (versionState === "published") key = "approved";
  else if (versionState === "shared")
    key =
      disciplineDictamen(document, reviews)?.key === "favorable"
        ? "awaiting_seal"
        : latest?.decision === "comentado"
          ? "commented"
          : "in_review";
  else if (latest && DECISION_STATUS[latest.decision]) key = DECISION_STATUS[latest.decision]!;
  else if (version.rejected_at) key = "returned";
  else key = "draft";
  return {
    ...STATUS[key],
    comment: latest?.comment ?? version.rejection_reason ?? null,
    versionNumber: version.version_number,
  };
}

/** Planos que dictamina un departamento antes del sello de Arquitectura (0083). */
export const DISCIPLINE_DEPARTMENTS: Partial<
  Record<DocumentCategory, { slug: string; name: string }>
> = {
  electrico: { slug: "electrica", name: "Electricidad" },
  hidrosanitario: { slug: "hidrosanitaria", name: "Hidrosanitaria" },
  paisajismo: { slug: "paisajismo", name: "Paisajismo" },
};

/** Sello que pone Arquitectura y Diseño (la única que valida los planos). */
export const SEAL_DEPARTMENT = "Arquitectura y Diseño";

export type DictamenKey = "pending" | "favorable" | "commented" | "returned" | "rejected";

export interface Dictamen {
  key: DictamenKey;
  department: string;
  label: string;
  tone: StatusTone;
  icon: string;
  comment: string | null;
}

const DICTAMEN: Record<DictamenKey, Pick<Dictamen, "label" | "tone" | "icon">> = {
  pending: { label: "pendiente", tone: "warning", icon: "hourglass_top" },
  favorable: { label: "favorable", tone: "success", icon: "check_circle" },
  commented: { label: "con comentarios", tone: "info", icon: "forum" },
  returned: { label: "devuelto", tone: "danger", icon: "undo" },
  rejected: { label: "rechazado", tone: "danger", icon: "block" },
};

const DICTAMEN_DECISION: Partial<Record<ReviewDecision | "pendiente", DictamenKey>> = {
  aprobado: "favorable",
  comentado: "commented",
  devuelto: "returned",
  rechazado: "rejected",
};

/**
 * Dictamen del departamento de la disciplina sobre la versión vigente. Null si el plano no lo
 * necesita, no tiene versión o quien mira no ve las revisiones (el propietario).
 */
export function disciplineDictamen(
  document: DocumentWithCurrent | null | undefined,
  reviews: ReviewRow[] | undefined,
): Dictamen | null {
  const discipline = document ? DISCIPLINE_DEPARTMENTS[document.category] : undefined;
  if (!document?.current_version || !discipline || !reviews) return null;
  const latest = reviewsOfCurrentVersion(document, reviews).find(
    (review) =>
      review.department_slug === discipline.slug || review.department_name === discipline.name,
  );
  const key = (latest && DICTAMEN_DECISION[latest.decision]) ?? "pending";
  return { key, department: discipline.name, comment: latest?.comment ?? null, ...DICTAMEN[key] };
}
