import type { CalendarActivity } from "@cde/shared";
import { formatDayLong, formatTime, groupByDay } from "../../../features/calendar/grid";
import { ACTIVITY_STATUS, ACTIVITY_TYPE_LABELS } from "../../../features/calendar/labels";
import { EmptyState, StatusBadge } from "../../../ui";

interface AgendaListProps {
  activities: CalendarActivity[];
  onOpen: (activity: CalendarActivity) => void;
}

/** Agenda: actividades del periodo agrupadas por día, en orden. */
export function AgendaList({ activities, onOpen }: AgendaListProps) {
  const byDay = [...groupByDay(activities).entries()].sort(([a], [b]) => a.localeCompare(b));
  if (!byDay.length) return <EmptyState compact title="No hay actividades en este rango." />;

  return (
    <div className="divide-y divide-line">
      {byDay.map(([day, items]) => (
        <section key={day} className="px-5 py-4">
          <h3 className="text-sm font-semibold text-ink first-letter:uppercase">
            {formatDayLong(day)}
          </h3>
          <ul className="mt-2 space-y-2">
            {items.map((activity) => (
              <li key={activity.id}>
                <button
                  type="button"
                  onClick={() => onOpen(activity)}
                  className="flex w-full items-center justify-between gap-4 rounded-xl bg-canvas-sunken px-3 py-2.5 text-left hover:bg-accent-soft"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">
                      {activity.title}
                    </span>
                    <span className="block text-caption text-muted">
                      {formatTime(activity.starts_at)}–{formatTime(activity.ends_at)} ·{" "}
                      {ACTIVITY_TYPE_LABELS[activity.activity_type]}
                      {activity.project_code ? ` · ${activity.project_code}` : ""}
                    </span>
                  </span>
                  <StatusBadge
                    size="sm"
                    tone={ACTIVITY_STATUS[activity.status].tone}
                    label={ACTIVITY_STATUS[activity.status].label}
                  />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
