import { Link } from "react-router-dom";
import { EmptyState, ErrorState, SkeletonText, StatusBadge } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useSurveyAgenda } from "./api";
import { deadlineText, formatDay, SURVEY_STATE } from "./labels";

/**
 * Agenda de Mensura (U6): las solicitudes abiertas de todos los expedientes, primero las que
 * esperan fecha ordenadas por plazo de 10 días hábiles, después las ya programadas.
 */
export function SurveyAgendaCard({ projectBase }: { projectBase: string }) {
  const query = useSurveyAgenda();
  const items = query.data?.items ?? [];
  const late = items.filter((i) => i.state === "sin_confirmar" || i.state === "escalada").length;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Agenda de Mensura"
    >
      <SectionTitle
        eyebrow="Regla de 10 días hábiles"
        title="Solicitudes de inspección topográfica"
        aside={
          items.length > 0 && (
            <StatusBadge
              size="sm"
              tone={late ? "danger" : "info"}
              label={late ? `${late} fuera de plazo` : `${items.length} abiertas`}
            />
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={4} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState compact icon="event_available" title="Sin solicitudes abiertas" />
        ) : (
          <ul className="divide-y divide-line" aria-label="Solicitudes abiertas">
            {items.map((item) => {
              const tone = SURVEY_STATE[item.state];
              return (
                <li
                  key={item.request_id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      to={`${projectBase}/${item.project_id}`}
                      className="font-semibold text-ink hover:text-accent-strong"
                    >
                      {item.project_code} · {item.checkpoint_name}
                    </Link>
                    <p className="text-caption text-muted">
                      {item.scheduled_on
                        ? `Programada para el ${formatDay(item.scheduled_on)}`
                        : `Pedida para el ${formatDay(item.requested_for)} · confirmar antes del ${formatDay(item.response_due)} (${deadlineText(item.business_days_left)})`}
                      {item.short_notice && " · con poca antelación"}
                    </p>
                  </div>
                  <StatusBadge size="sm" tone={tone.tone} icon={tone.icon} label={tone.label} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
