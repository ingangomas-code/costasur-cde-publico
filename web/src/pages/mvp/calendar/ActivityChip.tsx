import type { CalendarActivity } from "@cde/shared";
import { ACTIVITY_TYPE_CLASSES, ACTIVITY_TYPE_LABELS } from "../../../features/calendar/labels";
import { formatTime } from "../../../features/calendar/grid";
import { cn } from "../../../ui";

interface ActivityChipProps {
  activity: CalendarActivity;
  onOpen: (activity: CalendarActivity) => void;
  className?: string;
  compact?: boolean;
}

/** Etiqueta de una actividad en la rejilla: hora, título y color por tipo. */
export function ActivityChip({ activity, onOpen, className, compact }: ActivityChipProps) {
  const closed = activity.status === "cancelled" || activity.status === "completed";
  return (
    <button
      type="button"
      onClick={() => onOpen(activity)}
      title={`${ACTIVITY_TYPE_LABELS[activity.activity_type]} · ${activity.title}`}
      className={cn(
        "block w-full truncate rounded-md px-1.5 py-0.5 text-left text-caption font-medium transition-opacity hover:opacity-85",
        // Cerrada: gris neutro legible (la opacidad rebajaba el contraste por debajo de AA).
        closed
          ? "bg-neutral-soft text-neutral line-through"
          : ACTIVITY_TYPE_CLASSES[activity.activity_type],
        className,
      )}
    >
      {!compact && <span className="mr-1 tabular-nums">{formatTime(activity.starts_at)}</span>}
      {activity.title}
    </button>
  );
}
