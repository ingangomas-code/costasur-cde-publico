import type { WorkflowStage } from "@cde/shared";
import type { ReviewRow } from "../../../features/architect/reviewStatus";
import { ReviewDecisionPanel, type DocumentWithCurrent } from "../../../features/documents";
import { isAwaitingDecision } from "../../../features/review/stages";
import { Icon } from "../../../ui";
import { decisionCopy } from "./decisionCopy";

interface StageDecisionAsideProps {
  projectId: string;
  document: DocumentWithCurrent | null;
  /** Revisiones del expediente: dicen si la disciplina ya dio su dictamen. */
  reviews?: ReviewRow[];
  /** Etapa con la que se dictamina; null si la fase no admite dictamen de este revisor. */
  stage: WorkflowStage | null;
  /** Por qué no hay etapa (se muestra en lugar del panel de decisión). */
  noStageText: string;
  /** Efecto de aprobar en esta etapa, si lo hay. */
  approvalEffect?: string;
  onDecided: () => void;
  /** Quien revisa es un departamento de disciplina (no Arquitectura). */
  disciplineReviewer?: boolean;
}

/** Columna del dictamen: solo la decisión; el estado del plano lo muestra el visor. */
export function StageDecisionAside({
  projectId,
  document,
  reviews,
  stage,
  noStageText,
  approvalEffect,
  onDecided,
  disciplineReviewer = false,
}: StageDecisionAsideProps) {
  return (
    <aside className="border-t border-line bg-surface @3xl:col-span-2 @6xl:col-span-1 @6xl:border-t-0 @6xl:border-l">
      <div className="p-5">
        <StageDecision
          projectId={projectId}
          document={document}
          reviews={reviews}
          stage={stage}
          noStageText={noStageText}
          approvalEffect={approvalEffect}
          onDecided={onDecided}
          disciplineReviewer={disciplineReviewer}
        />
      </div>
    </aside>
  );
}

/** Decisión sobre la versión vigente de un plano (también en el visor de tres columnas). */
export function StageDecision({
  projectId,
  document,
  reviews,
  stage,
  noStageText,
  approvalEffect,
  onDecided,
  disciplineReviewer = false,
}: StageDecisionAsideProps) {
  if (!stage) return <Notice icon="info" text={noStageText} />;
  if (!document?.current_version) {
    return <Notice icon="hourglass_empty" text="Selecciona un plano de la lista." />;
  }
  if (!isAwaitingDecision(document)) {
    return <Notice icon="task_alt" text="Esta versión ya tiene dictamen o sigue en borrador." />;
  }
  const copy = decisionCopy(document, reviews, stage, disciplineReviewer);
  return (
    <div className="space-y-3">
      {approvalEffect && <Notice icon="moving" text={approvalEffect} />}
      <ReviewDecisionPanel
        projectId={projectId}
        versionId={document.current_version.id}
        stage={stage}
        onDecided={onDecided}
        approveLabel={copy.approveLabel}
        approveBlockedReason={copy.approveBlockedReason}
        note={copy.note}
      />
    </div>
  );
}

function Notice({ icon, text }: { icon: string; text: string }) {
  return (
    <p className="flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
      <Icon name={icon} size={16} className="mt-0.5 shrink-0 text-subtle" />
      {text}
    </p>
  );
}
