import { DocumentUploadButton, type DocumentWithCurrent } from "../documents";
import { cn, Icon } from "../../ui";
import type { PlanSheet } from "./plans";
import { ReviewIndicators } from "./ReviewIndicators";
import { documentReviewStatus, type ReviewRow } from "./reviewStatus";
import { SubmitDraftButton } from "./SubmitDraftButton";

interface SheetRowProps {
  projectId: string;
  sheet: PlanSheet;
  document: DocumentWithCurrent | null;
  reviews: ReviewRow[] | undefined;
  /** La fase permite cargar esta hoja (la BD lo vuelve a comprobar). */
  canUpload: boolean;
  /** R3.4: modificación abierta: un plano aprobado admite una nueva versión. */
  revising?: boolean;
  selected: boolean;
  onSelect: (documentId: string) => void;
}

/**
 * Hoja predefinida del juego de planos: sello de Arquitectura, dictamen de la disciplina y carga.
 * Sin archivo → «Cargar»; en revisión, con comentarios, devuelta o rechazada → «Nueva versión»
 * sobre el mismo documento (la nueva sustituye a la vigente; la anterior queda en el historial).
 * Una hoja aprobada solo admite versión nueva con una modificación abierta (R3.4).
 */
export function SheetRow({
  projectId,
  sheet,
  document,
  reviews,
  canUpload,
  revising = false,
  selected,
  onSelect,
}: SheetRowProps) {
  const status = documentReviewStatus(document, reviews);
  const showUpload =
    canUpload &&
    (!document ||
      status.needsNewVersion ||
      status.key === "draft" ||
      status.key === "in_review" ||
      status.key === "commented" ||
      status.key === "awaiting_seal" ||
      (revising && status.key === "approved"));
  return (
    <li
      className={cn(
        "rounded-panel border p-3 transition-colors",
        document ? "border-line bg-surface" : "border-dashed border-line-strong bg-canvas",
        selected && "border-accent/50 ring-2 ring-accent/10",
      )}
    >
      <button
        type="button"
        disabled={!document}
        onClick={() => document && onSelect(document.id)}
        className="flex w-full min-w-0 items-start gap-3 text-left disabled:cursor-default"
      >
        <span
          className={cn(
            "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
            document ? "bg-accent-soft text-accent-strong" : "bg-surface text-muted",
          )}
        >
          <Icon name={sheet.icon} size={20} />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">{sheet.label}</span>
          <span className="mt-0.5 block text-xs break-words text-muted">
            {document
              ? `${document.title}${status.versionNumber ? ` · v${status.versionNumber}` : ""}`
              : `${sheet.description} · ${sheet.formats}${sheet.optional ? " · opcional" : ""}`}
          </span>
        </span>
      </button>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <ReviewIndicators document={document} reviews={reviews} />
        {showUpload && (
          <div className="flex flex-wrap gap-2">
            {status.key === "draft" && document?.current_version && (
              <SubmitDraftButton
                projectId={projectId}
                documentId={document.id}
                versionId={document.current_version.id}
              />
            )}
            <DocumentUploadButton
              projectId={projectId}
              category={sheet.category}
              documentId={document?.id}
              fixedTitle={document ? undefined : sheet.label}
              label={document ? "Cargar nueva versión" : "Cargar hoja"}
              onUploaded={onSelect}
            />
          </div>
        )}
      </div>
      {status.comment && status.key !== "approved" && (
        <p
          className={cn(
            "mt-2 rounded-xl px-3 py-2 text-xs",
            status.needsNewVersion ? "bg-danger-soft text-danger" : "bg-canvas-sunken text-muted",
          )}
        >
          <span className="font-semibold">Revisión: </span>
          {status.comment}
        </p>
      )}
    </li>
  );
}
