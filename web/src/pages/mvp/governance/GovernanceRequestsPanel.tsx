import type { GovernanceRequestStatus, GovernanceRequestType } from "@cde/shared";
import { useState } from "react";
import { useGovernanceRequests, type GovernanceRequest } from "../../../features/governance/api";
import {
  formatDateTime,
  REQUEST_STATUS,
  REQUEST_TYPE_LABELS,
  roleLabel,
} from "../../../features/governance/labels";
import { isOpen, requestActions, requestTarget } from "../../../features/governance/requests";
import { FilterChips } from "../../../features/portal/FilterChips";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { useSession } from "../../../lib/session";
import {
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  Select,
  Skeleton,
  StatusBadge,
} from "../../../ui";
import { RequestDecisionModal, type Decision } from "./RequestDecisionModal";

const FILTERS = ["Abiertas", "Aprobadas", "Rechazadas", "Retiradas", "Todas"] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_STATUS: Record<Filter, (status: GovernanceRequestStatus) => boolean> = {
  Abiertas: isOpen,
  Aprobadas: (status) => status === "approved",
  Rechazadas: (status) => status === "rejected",
  Retiradas: (status) => status === "cancelled",
  Todas: () => true,
};

const TYPE_OPTIONS = (Object.keys(REQUEST_TYPE_LABELS) as GovernanceRequestType[]).map((type) => ({
  value: type,
  label: REQUEST_TYPE_LABELS[type],
}));

/**
 * Bandeja de Gobernanza (GovernanceRequestsPanel del MVP): altas, roles y transferencias de
 * titularidad. Se revisan, aprueban, rechazan o retiran; cada decisión la valida la BD.
 */
export function GovernanceRequestsPanel() {
  const { profile, roleKeys } = useSession();
  const viewer = { id: profile?.id ?? null, roleKeys };
  const [filter, setFilter] = useState<Filter>("Abiertas");
  const [type, setType] = useState<GovernanceRequestType | "">("");
  const [target, setTarget] = useState<{ request: GovernanceRequest; decision: Decision } | null>(
    null,
  );
  const requests = useGovernanceRequests(type ? { type } : {});
  const all = requests.data?.requests ?? [];
  const visible = all.filter((request) => FILTER_STATUS[filter](request.status));
  const openCount = all.filter((request) => isOpen(request.status)).length;

  return (
    <section id="solicitudes" className="space-y-5 rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Bandeja de Gobernanza"
        title="Solicitudes de usuarios y titularidad"
        aside={
          <Button
            variant="secondary"
            size="sm"
            icon="refresh"
            loading={requests.isFetching && !requests.isLoading}
            onClick={() => void requests.refetch()}
          >
            Actualizar
          </Button>
        }
      />
      <p className="-mt-3 max-w-2xl text-sm text-muted">
        Aquí llegan las solicitudes de Legal, Arquitectura, Revisión Técnica y Control de Obras.
        Nadie resuelve su propia solicitud y la decisión queda registrada.
      </p>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <FilterChips
          options={[...FILTERS]}
          value={filter}
          onChange={(value) => setFilter(value as Filter)}
        />
        <FormField label="Tipo" className="md:w-56">
          <Select
            value={type}
            onChange={(event) => setType(event.target.value as GovernanceRequestType | "")}
            placeholder="Todos los tipos"
            options={TYPE_OPTIONS}
          />
        </FormField>
      </div>
      {!requests.isLoading && !requests.error && (
        <p className="text-caption text-muted">
          {openCount} abiertas · {all.length} en total
        </p>
      )}

      {requests.isLoading && (
        <div className="space-y-3" role="status" aria-label="Cargando solicitudes">
          <Skeleton className="h-28 rounded-panel" />
          <Skeleton className="h-28 rounded-panel" />
        </div>
      )}
      {requests.error ? (
        <ErrorState error={requests.error} compact onRetry={() => void requests.refetch()} />
      ) : null}
      {requests.isSuccess && !visible.length && (
        <EmptyState
          compact
          icon="approval"
          title={
            filter === "Abiertas"
              ? "No hay solicitudes de Gobernanza pendientes."
              : "No hay solicitudes con este filtro."
          }
        />
      )}

      <ul className="space-y-3">
        {visible.map((request) => (
          <RequestCard
            key={request.id}
            request={request}
            actions={requestActions(request, viewer)}
            onDecide={(decision) => setTarget({ request, decision })}
          />
        ))}
      </ul>
      {requests.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            loading={requests.isFetchingNextPage}
            onClick={() => void requests.fetchNextPage()}
          >
            Cargar más solicitudes
          </Button>
        </div>
      )}
      <RequestDecisionModal target={target} onClose={() => setTarget(null)} />
    </section>
  );
}

interface RequestCardProps {
  request: GovernanceRequest;
  actions: ReturnType<typeof requestActions>;
  onDecide: (decision: Decision) => void;
}

function RequestCard({ request, actions, onDecide }: RequestCardProps) {
  const status = REQUEST_STATUS[request.status];
  const any = actions.review || actions.approve || actions.reject || actions.cancel;
  return (
    <li className="rounded-panel bg-canvas-sunken p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            {REQUEST_TYPE_LABELS[request.request_type]}
            {request.target_role ? ` · ${roleLabel(request.target_role)}` : ""}
          </p>
          <h3 className="mt-1 font-semibold text-ink">{requestTarget(request)}</h3>
          <p className="mt-1 text-caption text-muted">
            {request.target_email && request.target_email !== requestTarget(request)
              ? `${request.target_email} · `
              : ""}
            {request.property_code ? `Activo ${request.property_code} · ` : ""}
            Pedida por {request.requested_by_name ?? "—"} el {formatDateTime(request.created_at)}
          </p>
          {request.notes && <p className="mt-2 text-sm text-ink-soft">{request.notes}</p>}
          {request.decision_note && (
            <p className="mt-2 text-sm text-muted">
              <span className="font-medium">Decisión:</span> {request.decision_note}
              {request.reviewed_at ? ` · ${formatDateTime(request.reviewed_at)}` : ""}
            </p>
          )}
        </div>
        <StatusBadge tone={status.tone} label={status.label} size="sm" />
      </div>
      {(any || actions.blockedReason) && (
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3 md:flex-row md:items-center md:justify-between">
          <p className="flex items-center gap-1.5 text-caption text-muted">
            {actions.blockedReason && (
              <>
                <Icon name="info" size={16} />
                {actions.blockedReason}
              </>
            )}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            {actions.cancel && (
              <Button size="sm" variant="ghost" onClick={() => onDecide("cancel")}>
                Retirar
              </Button>
            )}
            {actions.review && (
              <Button size="sm" variant="secondary" onClick={() => onDecide("in_review")}>
                Marcar en revisión
              </Button>
            )}
            {actions.reject && (
              <Button size="sm" variant="danger" onClick={() => onDecide("rejected")}>
                Rechazar
              </Button>
            )}
            {actions.approve && (
              <Button size="sm" variant="confirm" icon="check" onClick={() => onDecide("approved")}>
                Aprobar
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
