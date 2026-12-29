import { REVIEW_DECISIONS, type ReviewDecision } from "@cde/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { Button, cn, FormField, Icon, Textarea, useToast } from "../../ui";
import { useSubmitReview } from "../projects/api";
import { documentKeys } from "./api";
import type { ReviewDecisionPanelProps } from "./components";
import { REVIEW_DECISION_LABELS } from "./labels";
import {
  decisionRequiresComment,
  permissionAwareMessage,
  STAGE_LABELS,
  validateDecision,
} from "./logic";

/** Orden de los botones: lo habitual primero. */
const ORDER: ReviewDecision[] = ["aprobado", "devuelto", "rechazado", "comentado"];
const TONE_CLASSES: Record<ReviewDecision, string> = {
  aprobado: "bg-accent-soft text-accent-strong shadow-[inset_0_0_0_1px_var(--color-accent-line)]",
  devuelto: "bg-warning-soft text-warning shadow-[inset_0_0_0_1px_var(--color-warning-line)]",
  rechazado: "bg-danger-soft text-danger shadow-[inset_0_0_0_1px_var(--color-danger-line)]",
  comentado: "bg-info-soft text-info shadow-[inset_0_0_0_1px_var(--color-info-line)]",
};

/**
 * Decisión de revisión sobre la versión vigente. La BD (`app.submit_workflow_review`) valida
 * fase, categoría, rol y versión; aquí solo se exige el comentario al devolver o rechazar.
 */
export function ReviewDecisionPanel({
  projectId,
  versionId,
  stage,
  onDecided,
  approveBlockedReason,
  approveLabel,
  note,
}: ReviewDecisionPanelProps) {
  const [decision, setDecision] = useState<ReviewDecision | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = useSubmitReview(projectId);
  const queryClient = useQueryClient();
  const toast = useToast();
  const groupId = useId();

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateDecision(decision, comment);
    if (invalid || !decision) {
      setError(invalid);
      return;
    }
    setError(null);
    try {
      await submit.mutateAsync({
        documentVersionId: versionId,
        stage,
        decision,
        comment: comment.trim(),
      });
      // La fase del expediente y el estado de la versión cambian en la BD: refrescar ambos.
      await queryClient.invalidateQueries({ queryKey: documentKeys.all });
      const label =
        decision === "aprobado" && approveLabel
          ? approveLabel
          : REVIEW_DECISION_LABELS[decision].label;
      toast.show({
        tone: "success",
        title: `Dictamen registrado: ${label}`,
        description: `Etapa ${STAGE_LABELS[stage]}.`,
      });
      setDecision(null);
      setComment("");
      onDecided?.();
    } catch (reason) {
      setError(permissionAwareMessage(reason, "No fue posible registrar el dictamen."));
    }
  }

  const needsComment = decision
    ? decisionRequiresComment(decision) || decision === "comentado"
    : false;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="@container flex flex-col gap-3 rounded-panel bg-canvas-sunken/60 p-3"
      aria-label="Decisión de revisión"
    >
      <div>
        <p className="text-caption text-muted">Decisión de revisión · {STAGE_LABELS[stage]}</p>
      </div>

      <div
        role="radiogroup"
        aria-labelledby={groupId}
        className="grid grid-cols-2 gap-1.5 @lg:grid-cols-4"
      >
        <span id={groupId} className="sr-only">
          Decisión
        </span>
        {ORDER.filter((value) => REVIEW_DECISIONS.includes(value)).map((value) => {
          const meta = REVIEW_DECISION_LABELS[value];
          const selected = decision === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={submit.isPending || (value === "aprobado" && Boolean(approveBlockedReason))}
              onClick={() => {
                setDecision(value);
                setError(null);
              }}
              className={cn(
                "flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-control px-2 text-label whitespace-nowrap transition-[background-color,box-shadow] pointer-coarse:h-10",
                selected
                  ? TONE_CLASSES[value]
                  : "bg-surface font-normal text-ink-soft shadow-control hover:bg-canvas-sunken",
              )}
            >
              <Icon name={meta.icon} size={16} />
              {value === "aprobado" && approveLabel ? approveLabel : meta.verb}
            </button>
          );
        })}
      </div>

      {(approveBlockedReason ?? note) && (
        <p className="text-caption text-muted" role="note">
          {approveBlockedReason ?? note}
        </p>
      )}

      <FormField
        label="Comentario"
        required={needsComment}
        hint={
          decision && decisionRequiresComment(decision)
            ? "Obligatorio: explica qué debe corregirse."
            : "Opcional al aprobar. Queda en la bitácora del expediente."
        }
      >
        <Textarea
          rows={3}
          value={comment}
          maxLength={4000}
          disabled={submit.isPending}
          onChange={(event) => setComment(event.target.value)}
        />
      </FormField>

      {error && (
        <p role="alert" className="rounded-panel bg-danger-soft px-3 py-2 text-caption text-danger">
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <Button
          type="submit"
          icon="gavel"
          variant={decision === "aprobado" ? "confirm" : "primary"}
          loading={submit.isPending}
          disabled={!decision}
        >
          Registrar dictamen
        </Button>
      </div>
    </form>
  );
}
