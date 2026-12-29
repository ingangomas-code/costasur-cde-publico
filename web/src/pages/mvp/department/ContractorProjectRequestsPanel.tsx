import type {
  ContractorProjectRequest,
  ContractorProjectReviewDecision,
  ContractorProjectReviewDepartment,
} from "@cde/shared";
import { useState } from "react";
import {
  useContractorProjectRequests,
  useReviewContractorProjectRequest,
} from "../../../features/control/api";
import { useNotify } from "../../../features/control/useNotify";
import { Eyebrow } from "../../../features/portal/PageLayout";
import { useSession } from "../../../lib/session";
import {
  cn,
  EmptyState,
  ErrorState,
  FormField,
  SkeletonText,
  StatusBadge,
  Textarea,
} from "../../../ui";
import { ActionDialog } from "../control/ActionDialog";
import { ProjectRequestCard } from "./ProjectRequestCard";

const TITLES: Record<ContractorProjectReviewDecision, string> = {
  in_review: "Marcar en revisión",
  approved: "Validar solicitud",
  rejected: "Rechazar solicitud",
};

interface ContractorProjectRequestsPanelProps {
  department: ContractorProjectReviewDepartment;
  className?: string;
}

/** «Solicitudes de nuevo proyecto» del contratista: Legal valida al propietario y Control al contratista. */
export function ContractorProjectRequestsPanel({
  department,
  className,
}: ContractorProjectRequestsPanelProps) {
  const requests = useContractorProjectRequests();
  const review = useReviewContractorProjectRequest();
  const session = useSession();
  const notify = useNotify();
  const [pending, setPending] = useState<{
    request: ContractorProjectRequest;
    decision: ContractorProjectReviewDecision;
  } | null>(null);
  const [note, setNote] = useState("");
  const isLegal = department === "legal";
  const canReview = session.hasRole(department) || session.hasRole("admin_general");

  const close = () => {
    setPending(null);
    setNote("");
  };
  const confirm = () => {
    if (!pending) return;
    review.mutate(
      { id: pending.request.id, department, decision: pending.decision, note: note.trim() },
      {
        onSuccess: () => {
          notify.success(`${TITLES[pending.decision]}: hecho.`, pending.request.project_title);
          close();
        },
        onError: (error) => notify.error(error, "No fue posible actualizar la solicitud"),
      },
    );
  };

  return (
    <section className={cn("rounded-panel border border-accent/15 bg-surface p-6", className)}>
      <div className="flex flex-col justify-between gap-3 border-b border-line pb-5 sm:flex-row sm:items-start">
        <div>
          <Eyebrow className="text-accent-strong">Flujo separado del contratista</Eyebrow>
          <h3 className="mt-0.5 font-display text-title text-ink">Solicitudes de nuevo proyecto</h3>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            {isLegal
              ? "Revisa y valida únicamente los datos del propietario. Esta revisión es independiente de la validación del contratista."
              : "Revisa y valida únicamente los datos del contratista y su compañía. El proyecto aparecerá después de ambas validaciones."}
          </p>
        </div>
        {requests.data && (
          <StatusBadge size="sm" tone="info" label={`${requests.data.length} solicitudes`} />
        )}
      </div>
      <div className="mt-5 space-y-4">
        {requests.isLoading && <SkeletonText lines={3} />}
        {requests.error ? (
          <ErrorState compact error={requests.error} onRetry={() => void requests.refetch()} />
        ) : null}
        {requests.data?.length === 0 && (
          <EmptyState compact icon="inbox" title="No hay solicitudes nuevas de contratistas." />
        )}
        {requests.data?.map((request) => (
          <ProjectRequestCard
            key={request.id}
            request={request}
            department={department}
            canReview={canReview}
            busy={review.isPending && review.variables?.id === request.id}
            onDecide={(decision) => setPending({ request, decision })}
          />
        ))}
      </div>
      <ActionDialog
        open={pending !== null}
        title={pending ? TITLES[pending.decision] : ""}
        description={pending?.request.project_title}
        confirmLabel={pending ? TITLES[pending.decision] : "Confirmar"}
        variant={pending?.decision === "rejected" ? "danger" : "primary"}
        busy={review.isPending}
        invalid={pending?.decision === "rejected" && !note.trim()}
        onClose={close}
        onConfirm={confirm}
      >
        <FormField
          label={pending?.decision === "rejected" ? "Motivo del rechazo" : "Nota"}
          required={pending?.decision === "rejected"}
        >
          <Textarea rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
        </FormField>
      </ActionDialog>
    </section>
  );
}
