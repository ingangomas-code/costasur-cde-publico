import { SectionTitle } from "../../../features/portal/PageLayout";
import { formatDate } from "../../../features/projects/labels";
import { useLogbook } from "../../../features/works/api";
import { EmptyState, ErrorState, Icon, SkeletonText, StatusBadge } from "../../../ui";

/**
 * Registro de visitas del expediente (bitácora) en solo lectura: lo escriben el contratista y
 * Control de Obras durante la obra activa. Sin porcentajes: el CDE no mide avance de obra.
 */
export function LogbookPanel({ projectId }: { projectId: string }) {
  const logbook = useLogbook(projectId);
  return (
    <section className="space-y-4">
      <SectionTitle
        eyebrow="Solo lectura"
        title="Registro de visitas"
        aside={
          logbook.data && (
            <StatusBadge
              size="sm"
              tone="neutral"
              label={`${logbook.data.length} ${logbook.data.length === 1 ? "registro" : "registros"}`}
            />
          )
        }
      />
      {logbook.isLoading && <SkeletonText lines={3} />}
      {logbook.error ? (
        <ErrorState compact error={logbook.error} onRetry={() => void logbook.refetch()} />
      ) : null}
      {logbook.data?.length === 0 && (
        <EmptyState compact icon="menu_book" title="Todavía no hay visitas registradas." />
      )}
      <ol className="space-y-3">
        {logbook.data?.map((entry) => (
          <li key={entry.id} className="rounded-panel bg-canvas-sunken p-4">
            <p className="font-semibold text-ink">{entry.title}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-caption text-muted">
              <span>{formatDate(entry.entry_date)}</span>
              <span>{entry.author_name ?? "Autor"}</span>
              {entry.weather && (
                <span className="inline-flex items-center gap-1">
                  <Icon name="partly_cloudy_day" size={14} />
                  {entry.weather}
                </span>
              )}
            </p>
            <p className="mt-2 text-sm text-ink-soft">{entry.description}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
