import { useState } from "react";
import { SectionTitle } from "../portal/PageLayout";
import { useProjectEvents } from "../projects/api";
import { formatDate } from "../projects/labels";
import { Button, ErrorState, SkeletonText } from "../../ui";
import { eventDetail, eventTitle, type TimelineEvent } from "./events";

/** Eventos que se ven sin desplegar: el resto queda a un clic. */
export const TIMELINE_PREVIEW = 6;

/** «Trazabilidad / Línea de tiempo» del MVP con los eventos que la BD deja ver a la persona. */
export function OwnerTimeline({ projectId }: { projectId: string }) {
  const events = useProjectEvents(projectId);
  const [showAll, setShowAll] = useState(false);
  const all = (events.data ?? []) as TimelineEvent[];
  const shown = showAll ? all : all.slice(0, TIMELINE_PREVIEW);
  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle eyebrow="Trazabilidad" title="Línea de tiempo" />
      <div className="mt-6">
        {events.isLoading && <SkeletonText lines={3} />}
        {events.error ? (
          <ErrorState error={events.error} compact onRetry={() => void events.refetch()} />
        ) : null}
        {events.data?.length === 0 && (
          <p className="text-sm text-muted">Todavía no hay eventos registrados.</p>
        )}
        {events.data && events.data.length > 0 && (
          <ol className="space-y-5">
            {shown.map((event) => {
              const detail = eventDetail(event);
              return (
                <li key={event.id} className="flex gap-3">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-accent" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{eventTitle(event)}</p>
                    <p className="mt-1 text-caption text-muted">
                      {formatDate(event.created_at)}
                      {event.actor_name ? ` · ${event.actor_name}` : ""}
                    </p>
                    {detail && <p className="mt-2 text-sm text-muted">{detail}</p>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {all.length > TIMELINE_PREVIEW && (
          <Button
            variant="ghost"
            size="sm"
            icon={showAll ? "expand_less" : "expand_more"}
            className="mt-4"
            onClick={() => setShowAll((value) => !value)}
          >
            {showAll ? "Ver menos" : `Ver los ${all.length} eventos`}
          </Button>
        )}
      </div>
    </section>
  );
}
