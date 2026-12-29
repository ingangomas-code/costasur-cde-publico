import type { DepartmentReviewStatus } from "@cde/shared";
import { SectionTitle } from "../portal/PageLayout";
import { formatDate, PROJECT_TYPE_LABELS } from "../projects/labels";
import { ErrorState, Icon, SkeletonText, StatusBadge, type StatusTone } from "../../ui";
import { useContractorProjectRequests } from "./api";

const DEPARTMENT_STATUS: Record<
  DepartmentReviewStatus,
  { label: string; tone: StatusTone; icon: string }
> = {
  pending: { label: "Recibida", tone: "neutral", icon: "inbox" },
  in_review: { label: "En revisión", tone: "warning", icon: "rate_review" },
  approved: { label: "Validada", tone: "success", icon: "check_circle" },
  rejected: { label: "Rechazada", tone: "danger", icon: "block" },
};

/** Solicitudes de proyecto nuevo del contratista con el estado de Legal y Control de Obras. */
export function ProjectRequestsList() {
  const requests = useContractorProjectRequests();
  if (requests.isLoading) return <SkeletonText lines={2} />;
  if (requests.error)
    return <ErrorState error={requests.error} compact onRetry={() => void requests.refetch()} />;
  if (!requests.data?.length) return null;

  return (
    <section className="space-y-4">
      <SectionTitle
        eyebrow="Apertura pedida por el profesional"
        title="Solicitudes de nuevo proyecto"
      />
      <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {requests.data.map((request) => {
          const legal = DEPARTMENT_STATUS[request.legal_status];
          const control = DEPARTMENT_STATUS[request.control_status];
          const note = request.legal_note ?? request.control_note;
          return (
            <li key={request.id} className="rounded-panel border border-line bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{request.project_title}</p>
                  <p className="mt-1 text-sm text-muted">
                    {request.property_reference} · {PROJECT_TYPE_LABELS[request.project_type]} ·
                    enviada {formatDate(request.created_at)}
                  </p>
                </div>
                <Icon name="assignment" className="text-accent" />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <StatusBadge
                  size="sm"
                  tone={legal.tone}
                  icon={legal.icon}
                  label={`Legal: ${legal.label}`}
                />
                <StatusBadge
                  size="sm"
                  tone={control.tone}
                  icon={control.icon}
                  label={`Control: ${control.label}`}
                />
              </div>
              {note && <p className="mt-3 text-sm text-muted">{note}</p>}
              {request.project_code && (
                <p className="mt-3 flex items-center gap-2 text-sm font-semibold text-success">
                  <Icon name="check_circle" size={18} />
                  Ambas validaciones completadas · expediente {request.project_code}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
