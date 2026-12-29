import type { CalendarActivity } from "@cde/shared";
import {
  DAY_NAMES,
  formatTime,
  groupByDay,
  layoutDay,
  weekGrid,
  type DayKey,
} from "../../../features/calendar/grid";
import { ACTIVITY_TYPE_CLASSES } from "../../../features/calendar/labels";
import { cn } from "../../../ui";

interface WeekViewProps {
  anchor: DayKey;
  activities: CalendarActivity[];
  onOpen: (activity: CalendarActivity) => void;
  onCreate?: (day: DayKey, time: string) => void;
}

const START_HOUR = 7;
const END_HOUR = 20;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);
const HOUR_HEIGHT = 48;

/** Vista semanal ligera: franja 07:00–20:00 con bloques por hora y carriles si se cruzan. */
export function WeekView({ anchor, activities, onOpen, onCreate }: WeekViewProps) {
  const days = weekGrid(anchor);
  const byDay = groupByDay(activities);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))] border-b border-line bg-canvas-sunken">
          <div />
          {days.map((day, index) => (
            <div key={day.key} className="px-2 py-2.5 text-center">
              <p className="text-caption text-muted">{DAY_NAMES[index]}</p>
              <p
                className={cn(
                  "mx-auto mt-0.5 grid h-7 w-7 place-items-center rounded-full text-sm font-semibold tabular-nums",
                  day.isToday ? "bg-accent text-white" : "text-ink",
                )}
              >
                {day.day}
              </p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]">
          <div>
            {HOURS.map((hour) => (
              <div
                key={hour}
                style={{ height: HOUR_HEIGHT }}
                className="pr-2 text-right text-caption text-muted tabular-nums"
              >
                {String(hour).padStart(2, "0")}:00
              </div>
            ))}
          </div>
          {days.map((day) => {
            const blocks = layoutDay(byDay.get(day.key) ?? [], day.key, START_HOUR, END_HOUR);
            return (
              <div
                key={day.key}
                className={cn(
                  "relative border-l border-line",
                  day.isWeekend && "bg-canvas-sunken/50",
                )}
                style={{ height: HOURS.length * HOUR_HEIGHT }}
              >
                {HOURS.map((hour) => (
                  <button
                    key={hour}
                    type="button"
                    tabIndex={onCreate ? 0 : -1}
                    disabled={!onCreate}
                    aria-label={`Nueva actividad el ${day.key} a las ${hour}:00`}
                    onClick={() => onCreate?.(day.key, `${String(hour).padStart(2, "0")}:00`)}
                    style={{ height: HOUR_HEIGHT }}
                    className="block w-full border-b border-line/70 enabled:hover:bg-accent-soft/40"
                  />
                ))}
                {blocks.map(({ activity, top, height, lane, lanes }) => (
                  <button
                    key={activity.id}
                    type="button"
                    onClick={() => onOpen(activity)}
                    title={activity.title}
                    className={cn(
                      "absolute overflow-hidden rounded-lg border border-white/60 px-1.5 py-1 text-left text-caption leading-tight hover:z-10",
                      activity.status === "cancelled" || activity.status === "completed"
                        ? "bg-neutral-soft text-neutral line-through"
                        : ACTIVITY_TYPE_CLASSES[activity.activity_type],
                    )}
                    style={{
                      top: `${top}%`,
                      height: `${height}%`,
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                  >
                    <span className="block font-semibold tabular-nums">
                      {formatTime(activity.starts_at)}–{formatTime(activity.ends_at)}
                    </span>
                    <span className="block truncate">{activity.title}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
