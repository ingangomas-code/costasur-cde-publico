import type { CalendarActivity } from "@cde/shared";
import {
  DAY_NAMES,
  groupByDay,
  monthGrid,
  type DayKey,
  type GridDay,
} from "../../../features/calendar/grid";
import { cn } from "../../../ui";
import { ActivityChip } from "./ActivityChip";

interface MonthViewProps {
  anchor: DayKey;
  activities: CalendarActivity[];
  onOpen: (activity: CalendarActivity) => void;
  /** Crear en un día (solo si la persona puede programar). */
  onCreate?: (day: DayKey) => void;
}

const MAX_PER_DAY = 3;

const longDate = new Intl.DateTimeFormat("es-DO", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const spokenDay = (key: DayKey) => longDate.format(new Date(`${key}T12:00:00Z`));

/** Semanas de lunes a domingo (filas de la rejilla). */
function weeks(days: GridDay[]): GridDay[][] {
  return Array.from({ length: days.length / 7 }, (_, index) =>
    days.slice(index * 7, index * 7 + 7),
  );
}

/**
 * Vista mensual: 6 semanas de lunes a domingo, hasta tres actividades por día y «+N más».
 * Rejilla ARIA completa (grid → row → columnheader/gridcell); las filas usan `display: contents`
 * para que el diseño siga siendo una sola rejilla CSS de 7 columnas.
 */
export function MonthView({ anchor, activities, onOpen, onCreate }: MonthViewProps) {
  const byDay = groupByDay(activities);

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[720px] grid-cols-7" role="grid" aria-label="Mes">
        <div role="row" className="contents">
          {DAY_NAMES.map((day) => (
            <div
              key={day}
              role="columnheader"
              className="border-b border-line bg-canvas-sunken px-3 py-2.5 text-center text-caption text-muted"
            >
              {day}
            </div>
          ))}
        </div>
        {weeks(monthGrid(anchor)).map((week) => (
          <div key={week[0]?.key} role="row" className="contents">
            {week.map((day) => (
              <DayCell
                key={day.key}
                day={day}
                items={byDay.get(day.key) ?? []}
                onOpen={onOpen}
                onCreate={onCreate}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

interface DayCellProps {
  day: GridDay;
  items: CalendarActivity[];
  onOpen: (activity: CalendarActivity) => void;
  onCreate?: (day: DayKey) => void;
}

function DayCell({ day, items, onOpen, onCreate }: DayCellProps) {
  const spoken = spokenDay(day.key);
  return (
    <div
      role="gridcell"
      className={cn(
        "group relative min-h-28 border-r border-b border-line p-1.5 [&:nth-child(7n)]:border-r-0",
        !day.inMonth && "bg-canvas-sunken/70",
        day.isWeekend && day.inMonth && "bg-canvas-sunken/40",
      )}
    >
      <div className="mb-1 flex items-center justify-between">
        <span
          aria-hidden
          className={cn(
            "grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs font-semibold tabular-nums",
            day.isToday && "bg-accent text-white",
            !day.isToday && (day.inMonth ? "text-ink" : "text-muted"),
          )}
        >
          {day.day}
        </span>
        <span className="sr-only">
          {spoken}
          {day.isToday ? " (hoy)" : ""}: {items.length}{" "}
          {items.length === 1 ? "actividad" : "actividades"}
        </span>
        {onCreate && (
          <button
            type="button"
            onClick={() => onCreate(day.key)}
            className="grid h-6 w-6 place-items-center rounded-full text-muted opacity-0 transition-opacity group-hover:opacity-100 hover:bg-accent-soft hover:text-accent-strong focus-visible:opacity-100"
          >
            <span aria-hidden>+</span>
            <span className="sr-only">Nueva actividad el {spoken}</span>
          </button>
        )}
      </div>
      <div className="space-y-1">
        {items.slice(0, MAX_PER_DAY).map((activity) => (
          <ActivityChip key={activity.id} activity={activity} onOpen={onOpen} />
        ))}
        {items.length > MAX_PER_DAY && (
          <p className="px-1 text-caption font-medium text-muted">
            +{items.length - MAX_PER_DAY} más
          </p>
        )}
      </div>
    </div>
  );
}
