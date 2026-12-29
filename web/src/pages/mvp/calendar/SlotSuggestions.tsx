import { useCalendarSlots, type SlotQuery } from "../../../features/calendar/api";
import { dateKey, formatDayLong, formatTime } from "../../../features/calendar/grid";
import { Button, ErrorState, Icon, Skeleton } from "../../../ui";

interface SlotSuggestionsProps {
  query: SlotQuery | null;
  onPick: (startsAt: string) => void;
}

/** Huecos libres (lunes a viernes, hora de Santo Domingo) que calcula app.find_calendar_slots. */
export function SlotSuggestions({ query, onPick }: SlotSuggestionsProps) {
  const slots = useCalendarSlots(query);
  if (!query) return null;

  return (
    <div className="rounded-panel border border-accent/30 bg-accent-soft/40 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Icon name="event_available" size={18} className="text-accent" />
        Horarios disponibles recomendados
      </p>
      {slots.isLoading && (
        <div className="mt-3 flex gap-2" role="status" aria-label="Buscando huecos">
          <Skeleton className="h-9 w-32 rounded-xl" />
          <Skeleton className="h-9 w-32 rounded-xl" />
        </div>
      )}
      {slots.error ? <ErrorState error={slots.error} compact /> : null}
      {slots.data && !slots.data.length && (
        <p className="mt-2 text-sm text-muted">
          No hay huecos libres con esa duración en los próximos días laborables.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {slots.data?.map((slot) => (
          <Button
            key={slot.starts_at}
            size="sm"
            variant="secondary"
            onClick={() => onPick(slot.starts_at)}
          >
            <span className="first-letter:uppercase">
              {formatDayLong(dateKey(slot.starts_at)).split(",")[0]}
            </span>{" "}
            {dateKey(slot.starts_at).slice(8)} · {formatTime(slot.starts_at)}–
            {formatTime(slot.ends_at)}
          </Button>
        ))}
      </div>
    </div>
  );
}
