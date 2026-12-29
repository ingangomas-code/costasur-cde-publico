import { Link } from "react-router-dom";
import { EmptyState, ErrorState, SkeletonText, StatusBadge } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useSolicitudesInbox } from "./api";
import { DecisionControls } from "./DecisionControls";
import { REQUEST_TYPE_LABEL, ROLE_LABEL } from "./labels";

const DAY = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeZone: "America/Santo_Domingo",
});
const day = (value: string) => DAY.format(new Date(`${value}T12:00:00Z`));

/**
 * Bandeja de solicitudes del departamento (0084): Arquitectura recibe las propuestas de cambio y
 * las reuniones con Arquitectura; Control de Obras, los permisos, las reuniones y «otra».
 */
export function SolicitudesInbox({
  title = "Solicitudes por decidir",
  projectPath,
}: {
  title?: string;
  /** Ruta de la ficha del expediente en este portal. */
  projectPath?: (projectId: string) => string;
}) {
  const query = useSolicitudesInbox();
  const items = query.data?.items ?? [];
  return (
    <section className="rounded-panel border border-line bg-surface p-6" aria-label={title}>
      <SectionTitle
        eyebrow="Expedientes abiertos"
        title={title}
        aside={
          items.length > 0 && (
            <StatusBadge size="sm" tone="info" label={`${items.length} pendientes`} />
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon="inbox"
            title="Nada pendiente"
            description="Las solicitudes y propuestas de los expedientes abiertos llegarán aquí."
          />
        ) : (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={`${item.kind}-${item.id}`} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {REQUEST_TYPE_LABEL[item.request_type]} · {item.subject}
                    </p>
                    <p className="text-caption text-muted">
                      {projectPath ? (
                        <Link
                          to={projectPath(item.project_id)}
                          className="text-accent-strong hover:underline"
                        >
                          {item.project_code}
                        </Link>
                      ) : (
                        item.project_code
                      )}{" "}
                      · {ROLE_LABEL[item.requester_role]} · {DAY.format(new Date(item.created_at))}
                      {item.date_from && ` · ${day(item.date_from)}`}
                      {item.date_to && ` al ${day(item.date_to)}`}
                      {item.time_from && ` · de ${item.time_from.slice(0, 5)}`}
                      {item.time_to && ` a ${item.time_to.slice(0, 5)}`}
                    </p>
                    <p className="mt-1 text-ink-soft">{item.details}</p>
                  </div>
                </div>
                <DecisionControls
                  projectId={item.project_id}
                  id={item.id}
                  kind={item.kind}
                  isMeeting={item.request_type === "reunion"}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
