import type { DocumentCategory, Project, WorkflowStage } from "@cde/shared";
import { useState, type Ref } from "react";
import { DocumentViewer, useProjectDocuments } from "../../../features/documents";
import { StageChecklist } from "../../../features/projects/StageChecklist";
import type { ReviewRow } from "../../../features/architect/reviewStatus";
import { useRefreshAfterReview, useStageReviews } from "../../../features/review/api";
import { isAwaitingDecision, stageDocuments } from "../../../features/review/stages";
import { ErrorState, Icon, SkeletonText, StatusBadge } from "../../../ui";
import { StageDecisionAside } from "./StageDecisionAside";
import { StageDocumentList } from "./StageDocumentList";

interface StageReviewPanelProps {
  project: Pick<Project, "id" | "title" | "project_code">;
  /** Etapa con la que se dictamina ahora; null si no corresponde decidir. */
  stage: WorkflowStage | null;
  stageLabel: string;
  /** Categorías que se listan (las de la etapa o las del departamento). */
  categories: DocumentCategory[];
  noStageText: string;
  approvalEffect?: string;
  emptyText?: string;
  /** Selección controlada desde la página (useWorkspaceFocus), para enfocar desde el centro. */
  selectedId?: string | null;
  onSelect?: (documentId: string) => void;
  containerRef?: Ref<HTMLElement>;
  /** Revisa un departamento de disciplina (aprueba sus planos), no Arquitectura. */
  disciplineReviewer?: boolean;
  /** Solo estos documentos (p. ej. los que no ocupan un espacio del visor de tres columnas). */
  only?: readonly string[];
}

/**
 * Espacio de revisión del MVP (WorkflowReviewPanel): planos y vistas, visor de la versión
 * vigente y dictamen sobre ella. La decisión refresca el expediente en el acto.
 */
export function StageReviewPanel({
  project,
  stage,
  stageLabel,
  categories,
  noStageText,
  approvalEffect,
  emptyText = "No hay planos versionados listos para esta etapa. El arquitecto debe someter el paquete documental.",
  selectedId: controlledId,
  onSelect,
  containerRef,
  disciplineReviewer = false,
  only,
}: StageReviewPanelProps) {
  const documents = useProjectDocuments(project.id);
  const reviews = useStageReviews(project.id).data as ReviewRow[] | undefined;
  const refresh = useRefreshAfterReview(project.id);
  const [ownId, setOwnId] = useState<string | null>(null);
  const selectedId = controlledId !== undefined ? controlledId : ownId;
  const setSelectedId = onSelect ?? setOwnId;

  const relevant = stageDocuments(documents.data ?? [], categories).filter(
    (document) => !only || only.includes(document.id),
  );
  const pending = relevant.filter(isAwaitingDecision);
  const selected =
    relevant.find((document) => document.id === selectedId) ?? pending[0] ?? relevant[0] ?? null;

  return (
    <section
      ref={containerRef}
      className="@container scroll-mt-24 overflow-hidden rounded-panel border border-line bg-canvas-sunken"
    >
      <header className="flex flex-col gap-3 border-b border-line bg-surface px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-control bg-canvas-sunken text-muted">
            <Icon name="architecture" size={16} />
          </span>
          <p className="min-w-0 text-heading break-words text-ink">{stageLabel}</p>
        </div>
        <StatusBadge
          size="sm"
          tone={pending.length ? "warning" : "success"}
          label={`${pending.length} pendientes · ${relevant.length} archivos`}
        />
      </header>

      <StageChecklist projectId={project.id} className="m-4 md:m-5" />

      {documents.isLoading && (
        <div className="bg-surface p-6">
          <SkeletonText lines={4} />
        </div>
      )}
      {documents.error ? (
        <div className="bg-surface">
          <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
        </div>
      ) : null}
      {documents.data && relevant.length === 0 && (
        <p className="border-t border-line bg-surface px-5 py-6 text-body text-muted">
          {emptyText}
        </p>
      )}
      {documents.data && relevant.length > 0 && (
        // Columnas según el ancho del panel (no de la ventana): con barra lateral, a 1024 px el
        // visor central quedaba en ~80 px.
        <div className="grid grid-cols-1 @3xl:grid-cols-[260px_minmax(0,1fr)] @6xl:grid-cols-[260px_minmax(0,1fr)_320px]">
          <StageDocumentList
            documents={relevant}
            reviews={reviews}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            emptyText={emptyText}
          />
          <div className="min-h-[420px] min-w-0 p-4 md:p-6">
            {selected ? (
              <DocumentViewer
                documentId={selected.id}
                versionId={selected.current_version?.id}
                reviews={reviews}
                canAnnotate
              />
            ) : (
              <div className="grid min-h-[380px] place-items-center rounded-panel border border-dashed border-line-strong text-center text-muted">
                <div>
                  <Icon name="architecture" size={32} className="text-subtle" />
                  <p className="mt-3 text-body">Selecciona un plano desde Planos y vistas.</p>
                </div>
              </div>
            )}
          </div>
          <StageDecisionAside
            projectId={project.id}
            document={selected}
            reviews={reviews}
            stage={stage}
            noStageText={noStageText}
            approvalEffect={approvalEffect}
            onDecided={() => void refresh()}
            disciplineReviewer={disciplineReviewer}
          />
        </div>
      )}
    </section>
  );
}
