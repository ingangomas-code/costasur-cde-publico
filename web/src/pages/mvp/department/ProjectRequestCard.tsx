import type {
  ContractorProjectRequest,
  ContractorProjectReviewDecision,
  ContractorProjectReviewDepartment,
  DepartmentReviewStatus,
} from "@cde/shared";
import { formatDate, PROJECT_TYPE_LABELS } from "../../../features/projects/labels";
import { Button, Icon, StatusBadge, type StatusTone } from "../../../ui";

export const REVIEW_STATUS: Record<DepartmentReviewStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Recibida", tone: "info" },
  in_review: { label: "En revisión", tone: "warning" },
  approved: { label: "Validada", tone: "success" },
  rejected: { label: "Rechazada", tone: "danger" },
};

interface ProjectRequestCardProps {
  request: ContractorProjectRequest;
  department: ContractorProjectReviewDepartment;
  canReview: boolean;
  busy: boolean;
  onDecide: (decision: ContractorProjectReviewDecision) => void;
}

/** Solicitud de nuevo proyecto con la validación del departamento y la conjunta. */
export function ProjectRequestCard({
  request,
  department,
  canReview,
  busy,
  onDecide,
}: ProjectRequestCardProps) {
  const isLegal = department === "legal";
  const own = isLegal ? request.legal_status : request.control_status;
  const open = canReview && own !== "approved" && own !== "rejected" && !request.project_id;

  return (
    <article className="rounded-panel bg-canvas-sunken p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-semibold text-ink">{request.project_title}</h4>
            <span className="rounded-full bg-surface px-2.5 py-1 text-caption text-muted">
              {PROJECT_TYPE_LABELS[request.project_type]}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted">
            {request.property_reference} · enviada {formatDate(request.created_at)}
          </p>
        </div>
        <StatusBadge
          size="sm"
          tone={REVIEW_STATUS[own].tone}
          label={`${isLegal ? "Legal" : "Control"}: ${REVIEW_STATUS[own].label}`}
        />
      </div>
      <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <Fact label="Propietario" lines={[request.owner_name, request.owner_email]} />
        <Fact
          label="Contratista / compañía"
          lines={[
            `${request.requested_by_name ?? "Contratista"} · ${request.company_name}`,
            request.company_phone ?? "",
          ]}
        />
        <Fact label="Tiempo estimado" lines={[request.estimated_duration]} />
        <Fact
          label="Validación conjunta"
          lines={[
            `Legal: ${REVIEW_STATUS[request.legal_status].label} · Control: ${REVIEW_STATUS[request.control_status].label}`,
          ]}
        />
      </dl>
      <div className="mt-4 rounded-xl bg-surface p-3 text-sm">
        <p className="text-caption text-muted">Partidas a ejecutar</p>
        <p className="mt-1 whitespace-pre-wrap text-ink">{request.work_items}</p>
      </div>
      {request.project_id && (
        <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-success">
          <Icon name="check_circle" size={18} />
          Ambas validaciones completadas; expediente {request.project_code ?? ""} creado.
        </p>
      )}
      {open && (
        <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
          {own !== "in_review" && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onDecide("in_review")}
            >
              Marcar en revisión
            </Button>
          )}
          <Button size="sm" variant="danger" disabled={busy} onClick={() => onDecide("rejected")}>
            Rechazar
          </Button>
          <Button size="sm" disabled={busy} onClick={() => onDecide("approved")}>
            {isLegal ? "Validar datos del propietario" : "Validar contratista"}
          </Button>
        </div>
      )}
    </article>
  );
}

function Fact({ label, lines }: { label: string; lines: string[] }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      {lines.filter(Boolean).map((line, index) => (
        <dd key={line} className={index === 0 ? "mt-1 text-ink" : "text-muted"}>
          {line}
        </dd>
      ))}
    </div>
  );
}
