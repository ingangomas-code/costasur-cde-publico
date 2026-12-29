import type { ContractorRequestInboxItem } from "@cde/shared";
import { useState } from "react";
import { type RequestAction } from "../../../features/control/actions";
import { useControlInbox, useResolveControlRequest } from "../../../features/control/api";
import { useCanManageWorks } from "../../../features/control/permissions";
import { useNotify } from "../../../features/control/useNotify";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { cn, EmptyState, ErrorState, SkeletonText, StatusBadge } from "../../../ui";
import { RequestCard } from "./RequestCard";
import { ResolveRequestDialog } from "./ResolveRequestDialog";

const SUCCESS: Record<RequestAction, string> = {
  in_review: "Solicitud marcada en revisión.",
  scheduled: "Inspección programada en el expediente.",
  approved: "Solicitud aprobada y workflow actualizado.",
  rejected: "Solicitud rechazada.",
};

interface ControlRequestsPanelProps {
  /** Limita la bandeja a un expediente (ficha de Control de Obras). */
  projectId?: string;
  className?: string;
}

/** Bandeja de solicitudes de contratistas (ControlRequestsPanel del MVP) sobre /api/requests. */
export function ControlRequestsPanel({ projectId, className }: ControlRequestsPanelProps) {
  const inbox = useControlInbox({ projectId });
  const resolve = useResolveControlRequest();
  const canManage = useCanManageWorks();
  const notify = useNotify();
  const [pending, setPending] = useState<{
    request: ContractorRequestInboxItem;
    action: RequestAction;
  } | null>(null);

  const confirm = (comment: string) => {
    if (!pending) return;
    const { request, action } = pending;
    resolve.mutate(
      { id: request.id, projectId: request.project_id, status: action, comment },
      {
        onSuccess: () => {
          notify.success(SUCCESS[action], `${request.project_code} · ${request.project_title}`);
          setPending(null);
        },
        onError: (error) => notify.error(error, "No fue posible actualizar la solicitud"),
      },
    );
  };

  return (
    <section className={cn("rounded-panel border border-line bg-surface p-6", className)}>
      <SectionTitle
        eyebrow="Bandeja operativa"
        title="Solicitudes de contratistas"
        aside={
          inbox.data && (
            <StatusBadge size="sm" tone="warning" label={`${inbox.data.length} recientes`} />
          )
        }
      />
      <div className="mt-5 space-y-3">
        {inbox.isLoading && <SkeletonText lines={3} />}
        {inbox.error ? (
          <ErrorState compact error={inbox.error} onRetry={() => void inbox.refetch()} />
        ) : null}
        {inbox.data?.length === 0 && (
          <EmptyState compact icon="inbox" title="No hay solicitudes pendientes." />
        )}
        {inbox.data?.map((request) => (
          <RequestCard
            key={request.id}
            request={request}
            showProject={!projectId}
            canManage={canManage}
            busy={resolve.isPending && resolve.variables?.id === request.id}
            onAction={(action) => setPending({ request, action })}
          />
        ))}
      </div>
      <ResolveRequestDialog
        pending={pending}
        busy={resolve.isPending}
        onClose={() => setPending(null)}
        onConfirm={confirm}
      />
    </section>
  );
}
