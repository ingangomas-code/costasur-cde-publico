import type { WorkflowStage } from "@cde/shared";
import { useState } from "react";
import { Button, Icon, StatusBadge, useToast } from "../../ui";
import { useSubmitVersion, type DocumentWithCurrent } from "./api";
import { CATEGORY_LABELS, CDE_STATE } from "./labels";
import {
  canSubmitVersion,
  formatBytes,
  formatDateTime,
  permissionAwareMessage,
  stageAcceptsCategory,
  VERSION_OUTCOME,
  versionLabel,
  versionOutcome,
  viewerKind,
} from "./logic";
import { ReviewDecisionPanel } from "./ReviewDecisionPanel";
import { UploadDialog } from "./UploadDialog";
import { VersionHistory } from "./VersionHistory";

const KIND_ICON = {
  pdf: "picture_as_pdf",
  dxf: "architecture",
  dwg: "architecture",
  ifc: "view_in_ar",
  image: "image",
  docx: "article",
  other: "draft",
} as const;

interface DocumentRowProps {
  document: DocumentWithCurrent;
  projectId: string;
  canUpload: boolean;
  reviewStage?: WorkflowStage;
  onOpen: (versionId?: string) => void;
}

/** Un documento: versión vigente con su estado, acciones e historial desplegable. */
export function DocumentRow({
  document,
  projectId,
  canUpload,
  reviewStage,
  onOpen,
}: DocumentRowProps) {
  const current = document.current_version;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = useSubmitVersion(document.id, projectId);
  const toast = useToast();

  const state = CDE_STATE[document.cde_state];
  const outcome = current ? VERSION_OUTCOME[versionOutcome(current)] : null;
  const archived = document.cde_state === "archive";
  const canReview = Boolean(
    reviewStage &&
    current?.cde_state === "shared" &&
    stageAcceptsCategory(reviewStage, document.category),
  );

  async function handleSubmit() {
    if (!current) return;
    setError(null);
    try {
      await submit.mutateAsync(current.id);
      toast.show({
        tone: "success",
        title: `${document.title} · ${versionLabel(current)} sometida a revisión`,
      });
    } catch (reason) {
      setError(permissionAwareMessage(reason, "No fue posible someter la versión."));
    }
  }

  return (
    <li className="px-3 py-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
            <Icon name={current ? KIND_ICON[viewerKind(current)] : "draft"} size={22} />
          </span>
          <div className="min-w-0">
            <p className="line-clamp-2 font-medium break-words text-ink" title={document.title}>
              {document.title}
            </p>
            <p className="text-small text-muted">
              {CATEGORY_LABELS[document.category]}
              {current && (
                <>
                  {" · "}
                  <span className="font-medium text-ink-soft">{versionLabel(current)}</span>
                  {` · ${current.original_filename} · ${formatBytes(current.file_size_bytes)} · ${formatDateTime(current.created_at)}`}
                </>
              )}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <StatusBadge size="sm" tone={state.tone} icon={state.icon} label={state.label} />
              {outcome && !archived && (
                <StatusBadge
                  size="sm"
                  tone={outcome.tone}
                  icon={outcome.icon}
                  label={outcome.label}
                />
              )}
              {document.visible_to_owner && (
                <StatusBadge size="sm" tone="info" icon="person" label="Visible al propietario" />
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
          {current && (
            <Button size="sm" variant="secondary" icon="visibility" onClick={() => onOpen()}>
              Ver
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={historyOpen ? "expand_less" : "history"}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((value) => !value)}
          >
            Historial
          </Button>
          {canUpload && canSubmitVersion(current, document.current_version_id) && (
            <Button size="sm" icon="send" loading={submit.isPending} onClick={handleSubmit}>
              Someter
            </Button>
          )}
          {canUpload && !archived && (
            <Button size="sm" variant="ghost" icon="upload" onClick={() => setVersionOpen(true)}>
              Nueva versión
            </Button>
          )}
          {canReview && (
            <Button
              size="sm"
              variant={reviewOpen ? "secondary" : "dark"}
              icon="gavel"
              aria-expanded={reviewOpen}
              onClick={() => setReviewOpen((value) => !value)}
            >
              Dictaminar
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-2 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      )}
      {historyOpen && (
        <VersionHistory
          documentId={document.id}
          currentVersionId={document.current_version_id}
          onOpen={onOpen}
        />
      )}
      {reviewOpen && current && reviewStage && (
        <div className="mt-3">
          <ReviewDecisionPanel
            projectId={projectId}
            versionId={current.id}
            stage={reviewStage}
            onDecided={() => setReviewOpen(false)}
          />
        </div>
      )}

      <UploadDialog
        open={versionOpen}
        onClose={() => setVersionOpen(false)}
        projectId={projectId}
        target={{ kind: "version", documentId: document.id, documentTitle: document.title }}
        onUploaded={(result) =>
          toast.show({
            tone: "success",
            title: `${document.title} · v${result.version.version_number}`,
            description: "Nueva versión vigente. Las anteriores quedan en el historial.",
          })
        }
      />
    </li>
  );
}
