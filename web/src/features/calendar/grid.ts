/*
 * Rejilla del calendario nativo, en hora de Santo Domingo (la misma que usa la BD para los
 * huecos libres). Los días se manejan como claves "YYYY-MM-DD" y la aritmética se hace en UTC
 * puro sobre esas claves: así el resultado no depende de la zona horaria del navegador.
 */

export const TIME_ZONE = "America/Santo_Domingo";
/** Santo Domingo no aplica horario de verano: UTC−4 todo el año. */
export const TZ_OFFSET = "-04:00";

export type DayKey = string;
export type CalendarView = "month" | "week" | "agenda";

export const DAY_NAMES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;

const keyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Día (en Santo Domingo) de un instante. */
export function dateKey(value: Date | string): DayKey {
  return keyFormatter.format(typeof value === "string" ? new Date(value) : value);
}

function toUtc(key: DayKey): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1));
}

const fromUtc = (date: Date): DayKey => date.toISOString().slice(0, 10);

export function addDays(key: DayKey, days: number): DayKey {
  const date = toUtc(key);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

export function addMonths(key: DayKey, months: number): DayKey {
  const date = toUtc(key);
  // Primero del mes para no saltar de mes con los días 29–31.
  return fromUtc(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1)));
}

/** 0 = lunes … 6 = domingo. */
export function weekdayIndex(key: DayKey): number {
  return (toUtc(key).getUTCDay() + 6) % 7;
}

export function startOfWeek(key: DayKey): DayKey {
  return addDays(key, -weekdayIndex(key));
}

export function startOfMonth(key: DayKey): DayKey {
  return `${key.slice(0, 7)}-01`;
}

export interface GridDay {
  key: DayKey;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
}

/** Rejilla mensual de 6 semanas (42 días) que empieza el lunes de la semana del día 1. */
export function monthGrid(anchor: DayKey, today: DayKey = dateKey(new Date())): GridDay[] {
  const first = startOfWeek(startOfMonth(anchor));
  const month = anchor.slice(0, 7);
  return Array.from({ length: 42 }, (_, index) => {
    const key = addDays(first, index);
    return {
      key,
      day: Number(key.slice(8, 10)),
      inMonth: key.slice(0, 7) === month,
      isToday: key === today,
      isWeekend: index % 7 >= 5,
    };
  });
}

export function weekGrid(anchor: DayKey, today: DayKey = dateKey(new Date())): GridDay[] {
  const first = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, index) => {
    const key = addDays(first, index);
    return {
      key,
      day: Number(key.slice(8, 10)),
      inMonth: true,
      isToday: key === today,
      isWeekend: index >= 5,
    };
  });
}

/** Instante ISO (UTC) de un día y una hora locales de Santo Domingo. */
export function zonedIso(key: DayKey, time = "00:00"): string {
  return new Date(`${key}T${time.slice(0, 5)}:00${TZ_OFFSET}`).toISOString();
}

/** Rango [from, to) que pide la vista a /api/calendar/activities (máx. 93 días). */
export function viewRange(view: CalendarView, anchor: DayKey): { from: string; to: string } {
  if (view === "week") {
    const start = startOfWeek(anchor);
    return { from: zonedIso(start), to: zonedIso(addDays(start, 7)) };
  }
  if (view === "agenda") {
    return { from: zonedIso(anchor), to: zonedIso(addDays(anchor, 60)) };
  }
  const start = startOfWeek(startOfMonth(anchor));
  return { from: zonedIso(start), to: zonedIso(addDays(start, 42)) };
}

/** Mueve la vista un periodo hacia delante (1) o atrás (−1). */
export function shiftAnchor(view: CalendarView, anchor: DayKey, direction: 1 | -1): DayKey {
  if (view === "week") return addDays(anchor, 7 * direction);
  if (view === "agenda") return addDays(anchor, 30 * direction);
  return addMonths(anchor, direction);
}

export function periodTitle(view: CalendarView, anchor: DayKey): string {
  if (view === "week") {
    const start = startOfWeek(anchor);
    const end = addDays(start, 6);
    const format = new Intl.DateTimeFormat("es-DO", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
    return `${format.format(toUtc(start))} – ${format.format(toUtc(end))} ${end.slice(0, 4)}`;
  }
  const label = new Intl.DateTimeFormat("es-DO", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(toUtc(anchor));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

interface Timed {
  id: string;
  starts_at: string;
  ends_at: string;
}

/**
 * Actividades por día (Santo Domingo). Una que cruza la medianoche aparece en cada día que
 * toca; un fin exactamente a las 00:00 no cuenta para el día siguiente.
 */
export function groupByDay<T extends Timed>(activities: readonly T[]): Map<DayKey, T[]> {
  const grouped = new Map<DayKey, T[]>();
  const sorted = [...activities].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id),
  );
  for (const activity of sorted) {
    const first = dateKey(activity.starts_at);
    const last = dateKey(new Date(Date.parse(activity.ends_at) - 1));
    for (let key = first, guard = 0; key <= last && guard < 93; key = addDays(key, 1), guard++) {
      const list = grouped.get(key) ?? [];
      list.push(activity);
      grouped.set(key, list);
    }
  }
  return grouped;
}

export interface DayBlock<T> {
  activity: T;
  /** Posición y alto en % de la franja visible. */
  top: number;
  height: number;
  /** Carril (0…lanes−1) para mostrar actividades que se cruzan una al lado de otra. */
  lane: number;
  lanes: number;
}

/**
 * Bloques de la vista semanal para un día, recortados a la franja [startHour, endHour).
 * Las actividades que se cruzan (de supervisores distintos, por ejemplo) se reparten en carriles.
 */
export function layoutDay<T extends Timed>(
  activities: readonly T[],
  day: DayKey,
  startHour = 7,
  endHour = 20,
): DayBlock<T>[] {
  const windowStart = Date.parse(zonedIso(day, `${String(startHour).padStart(2, "0")}:00`));
  const windowEnd = windowStart + (endHour - startHour) * 3_600_000;
  const span = windowEnd - windowStart;
  const visible = activities
    .map((activity) => ({
      activity,
      start: Math.max(Date.parse(activity.starts_at), windowStart),
      end: Math.min(Date.parse(activity.ends_at), windowEnd),
    }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const blocks: DayBlock<T>[] = [];
  let cluster: Array<(typeof visible)[number] & { lane: number }> = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((item) => item.lane + 1));
    for (const item of cluster) {
      blocks.push({
        activity: item.activity,
        top: ((item.start - windowStart) / span) * 100,
        height: Math.max(((item.end - item.start) / span) * 100, 2.5),
        lane: item.lane,
        lanes,
      });
    }
    cluster = [];
  };

  for (const item of visible) {
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const busy = new Set(cluster.filter((other) => other.end > item.start).map((o) => o.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    cluster.push({ ...item, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return blocks;
}

const timeFormatter = new Intl.DateTimeFormat("es-DO", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: TIME_ZONE,
});

export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

/** "HH:MM" local de Santo Domingo de un instante (para rellenar el formulario). */
export function localTime(iso: string): string {
  const parts = timeFormatter.formatToParts(new Date(iso));
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${read("hour") === "24" ? "00" : read("hour")}:${read("minute")}`;
}

export function formatDayLong(key: DayKey): string {
  return new Intl.DateTimeFormat("es-DO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(toUtc(key));
}

export function formatRange(startsAt: string, endsAt: string): string {
  const day = dateKey(startsAt);
  const endDay = dateKey(endsAt);
  const start = `${formatDayLong(day)} · ${formatTime(startsAt)}`;
  return day === endDay
    ? `${start} – ${formatTime(endsAt)}`
    : `${start} – ${formatDayLong(endDay)} ${formatTime(endsAt)}`;
}

export function durationMinutes(startsAt: string, endsAt: string): number {
  return Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000);
}
