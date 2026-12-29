import type { ReactNode } from "react";
import { SectionTitle } from "../portal/PageLayout";
import { INSPECTION_TYPE_LABELS } from "../control/labels";
import { formatDate } from "../projects/labels";
import { useIncidents, useInspections, useLogbook, useProjectRequests } from "../works/api";
import type { ContractorRequest, Incident, Inspection } from "../works/types";
import { ErrorState, SkeletonText, StatusBadge, Tabs, type StatusTone } from "../../ui";

const REQUEST_TYPE: Record<ContractorRequest["request_type"], string> = {
  inicio_obra: "Inicio de obra",
  inspeccion_topografica: "Inspección topográfica",
  inspeccion_tecnica: "Inspección técnica",
  vaciado_hormigon: "Vaciado de hormigón",
  solicitud_departamento: "Solicitud a departamento",
  otro: "Otra solicitud",
};

const REQUEST_STATUS: Record<ContractorRequest["status"], { label: string; tone: StatusTone }> = {
  draft: { label: "Borrador", tone: "neutral" },
  submitted: { label: "Enviada", tone: "warning" },
  in_review: { label: "En revisión", tone: "warning" },
  scheduled: { label: "Programada", tone: "info" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "danger" },
  completed: { label: "Completada", tone: "success" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

const INCIDENT_STATUS: Record<Incident["status"], { label: string; tone: StatusTone }> = {
  open: { label: "Abierta", tone: "warning" },
  in_progress: { label: "En atención", tone: "info" },
  resolved: { label: "Resuelta", tone: "success" },
  closed: { label: "Cerrada", tone: "neutral" },
};

const SEVERITY: Record<Incident["severity"], string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
};

const INSPECTION_STATUS: Record<Inspection["status"], { label: string; tone: StatusTone }> = {
  requested: { label: "Solicitada", tone: "warning" },
  scheduled: { label: "Programada", tone: "info" },
  in_progress: { label: "En curso", tone: "info" },
  completed: { label: "Completada", tone: "success" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

/**
 * Registro de visitas (bitácora), incidencias, solicitudes e inspecciones del expediente
 * (interno). Sin porcentajes de avance: el CDE inspecciona, no mide avance de obra.
 */
export function WorkLogPanel({ projectId }: { projectId: string }) {
  const logbook = useLogbook(projectId);
  const incidents = useIncidents(projectId);
  const requests = useProjectRequests(projectId);
  const inspections = useInspections(projectId);

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle eyebrow="Inspección de la obra" title="Bitácora del expediente" />
      <Tabs
        label="Registro de la obra"
        className="mt-5"
        items={[
          {
            id: "bitacora",
            label: "Bitácora",
            icon: "edit_note",
            count: logbook.data?.length,
            content: (
              <QueryList query={logbook} empty="Todavía no hay entradas de bitácora.">
                {logbook.data?.map((entry) => (
                  <Row
                    key={entry.id}
                    title={entry.title}
                    meta={`${formatDate(entry.entry_date)}${entry.author_name ? ` · ${entry.author_name}` : ""}${entry.weather ? ` · ${entry.weather}` : ""}`}
                    text={entry.description}
                  />
                ))}
              </QueryList>
            ),
          },
          {
            id: "incidencias",
            label: "Incidencias",
            icon: "report",
            count: incidents.data?.length,
            content: (
              <QueryList query={incidents} empty="No hay incidencias reportadas.">
                {incidents.data?.map((incident) => (
                  <Row
                    key={incident.id}
                    title={incident.title}
                    meta={`${formatDate(incident.created_at)} · Severidad ${SEVERITY[incident.severity]}`}
                    text={incident.resolution ?? incident.description}
                    badge={
                      <StatusBadge
                        size="sm"
                        tone={INCIDENT_STATUS[incident.status].tone}
                        label={INCIDENT_STATUS[incident.status].label}
                      />
                    }
                  />
                ))}
              </QueryList>
            ),
          },
          {
            id: "solicitudes",
            label: "Solicitudes",
            icon: "outgoing_mail",
            count: requests.data?.length,
            content: (
              <QueryList query={requests} empty="No has enviado solicitudes en este expediente.">
                {requests.data?.map((request) => (
                  <Row
                    key={request.id}
                    title={REQUEST_TYPE[request.request_type]}
                    meta={`Enviada ${formatDate(request.created_at)}${request.requested_date ? ` · para ${formatDate(request.requested_date)}` : ""}`}
                    text={request.description}
                    badge={
                      <StatusBadge
                        size="sm"
                        tone={REQUEST_STATUS[request.status].tone}
                        label={REQUEST_STATUS[request.status].label}
                      />
                    }
                  />
                ))}
              </QueryList>
            ),
          },
          {
            id: "inspecciones",
            label: "Inspecciones",
            icon: "fact_check",
            count: inspections.data?.length,
            content: (
              <QueryList query={inspections} empty="No hay inspecciones programadas.">
                {inspections.data?.map((inspection) => (
                  <Row
                    key={inspection.id}
                    title={`Inspección ${((INSPECTION_TYPE_LABELS as Record<string, string>)[inspection.inspection_type] ?? "técnica").toLowerCase()}`}
                    meta={
                      inspection.scheduled_at
                        ? `Programada ${formatDate(inspection.scheduled_at)}`
                        : `Solicitada ${formatDate(inspection.created_at)}`
                    }
                    text={inspection.findings}
                    badge={
                      <StatusBadge
                        size="sm"
                        tone={INSPECTION_STATUS[inspection.status].tone}
                        label={INSPECTION_STATUS[inspection.status].label}
                      />
                    }
                  />
                ))}
              </QueryList>
            ),
          },
        ]}
      />
    </section>
  );
}

interface ListQuery {
  isLoading: boolean;
  error: unknown;
  data?: unknown[];
  refetch: () => unknown;
}

function QueryList({
  query,
  empty,
  children,
}: {
  query: ListQuery;
  empty: string;
  children: ReactNode;
}) {
  if (query.isLoading) return <SkeletonText lines={3} className="mt-4" />;
  if (query.error)
    return <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />;
  if (!query.data?.length) return <p className="py-6 text-sm text-muted">{empty}</p>;
  return <ul className="mt-4 space-y-3">{children}</ul>;
}

function Row({
  title,
  meta,
  text,
  badge,
}: {
  title: string;
  meta: string;
  text?: string | null;
  badge?: ReactNode;
}) {
  return (
    <li className="rounded-panel bg-canvas-sunken p-4">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <p className="font-semibold text-ink first-letter:uppercase">{title}</p>
          <p className="mt-1 text-caption text-muted">{meta}</p>
        </div>
        {badge}
      </div>
      {text && <p className="mt-3 text-sm whitespace-pre-wrap text-ink-soft">{text}</p>}
    </li>
  );
}
