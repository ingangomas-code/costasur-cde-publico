import type { ContractorRequestInboxItem } from "@cde/shared";
import { Link } from "react-router-dom";
import {
  approvalStartsWorks,
  requestActions,
  type RequestAction,
} from "../../../features/control/actions";
import {
  REQUEST_STATUS_LABELS,
  REQUEST_TYPE_LABELS,
  requestTone,
} from "../../../features/control/labels";
import { formatDate } from "../../../features/projects/labels";
import { Button, StatusBadge, type ButtonVariant } from "../../../ui";

const ACTION_BUTTON: Record<RequestAction, { label: string; variant: ButtonVariant }> = {
  in_review: { label: "En revisión", variant: "secondary" },
  scheduled: { label: "Programar inspección", variant: "secondary" },
  approved: { label: "Aprobar", variant: "confirm" },
  rejected: { label: "Rechazar", variant: "danger" },
};

interface RequestCardProps {
  request: ContractorRequestInboxItem;
  showProject: boolean;
  canManage: boolean;
  busy: boolean;
  onAction: (action: RequestAction) => void;
}

/** Una solicitud del contratista con sus acciones permitidas por estado. */
export function RequestCard({ request, showProject, canManage, busy, onAction }: RequestCardProps) {
  const actions = canManage ? requestActions(request) : [];
  return (
    <article className="rounded-panel bg-canvas-sunken p-4">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">
            {REQUEST_TYPE_LABELS[request.request_type]}
          </p>
          {showProject && (
            <Link
              to={`/control-obras/proyectos/${request.project_id}`}
              className="mt-1 line-clamp-2 block text-xs font-medium break-words text-accent-strong hover:underline"
            >
              {request.project_code} · {request.project_title}
            </Link>
          )}
          <p className="mt-1 text-caption text-muted">
            {request.requested_by_name ?? "Contratista"} · enviada {formatDate(request.created_at)}
          </p>
          {request.description && (
            <p className="mt-2 line-clamp-3 text-xs whitespace-pre-line text-muted">
              {request.description}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <StatusBadge
            size="sm"
            tone={requestTone(request.status)}
            label={REQUEST_STATUS_LABELS[request.status]}
          />
          <span className="text-caption text-muted">
            {request.requested_date ? formatDate(request.requested_date) : "Sin fecha"}
          </span>
        </div>
      </div>
      {actions.length > 0 && (
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          {actions.map((action) => (
            <Button
              key={action}
              size="sm"
              variant={ACTION_BUTTON[action].variant}
              disabled={busy}
              onClick={() => onAction(action)}
            >
              {action === "approved" && approvalStartsWorks(request)
                ? "Aprobar e iniciar obra"
                : ACTION_BUTTON[action].label}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
}
