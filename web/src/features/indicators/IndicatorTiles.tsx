import type { IndicatorDef, IndicatorValue } from "@cde/shared";
import { cn, Skeleton } from "../../ui";
import { formatIndicator, indicatorStatus, type IndicatorStatus } from "./api";

const STATUS: Record<
  IndicatorStatus,
  { label: string; group: string; dot: string; arc: string; bar: string }
> = {
  // El rojo se queda en el indicador guía y en el punto del grupo: las barras van en neutro, para
  // que lo urgente se lea por el orden y no por una pared de color (ADR 0023).
  bad: {
    label: "Fuera de meta",
    group: "Fuera de meta",
    dot: "bg-danger-mid",
    arc: "stroke-danger-mid",
    bar: "bg-subtle",
  },
  ok: {
    label: "Cumple la meta",
    group: "Cumplen la meta",
    dot: "bg-accent-mid",
    arc: "stroke-accent-mid",
    bar: "bg-accent-mid",
  },
  pending: {
    label: "Por definir",
    group: "Por definir",
    dot: "bg-line-strong",
    arc: "stroke-line-strong",
    bar: "bg-line-strong",
  },
};
const ORDER: IndicatorStatus[] = ["bad", "ok", "pending"];

/** Escala del medidor: 0–100 para porcentajes; el doble de la meta para días o versiones. */
function scaleMax(def: IndicatorDef, value: number, goal: number): number {
  if (def.unit === "%" || def.unit === "puntos") return Math.max(100, value);
  return Math.max(goal * 2, value);
}

interface Reading {
  item: IndicatorValue;
  def: IndicatorDef;
  status: IndicatorStatus;
  /** Valor y meta como fracción de la escala; null si falta alguno. */
  fraction: number | null;
  goalFraction: number | null;
  max: number;
  shown: string;
  goalText: string | null;
  /** Distancia a la meta en proporción a la meta: lo más lejos, primero. */
  gap: number;
}

function read(def: IndicatorDef, item: IndicatorValue): Reading {
  const measured = item.value !== null && item.goal !== null;
  const value = Number(item.value ?? 0);
  const goal = Number(item.goal ?? 0);
  const max = measured ? scaleMax(def, value, goal) : 100;
  const comparator = def.better === "higher" ? "≥" : "≤";
  return {
    item,
    def,
    status: indicatorStatus(def, item.value, item.goal),
    fraction: measured ? Math.min(1, value / max) : null,
    goalFraction: measured ? Math.min(1, goal / max) : null,
    max,
    shown: item.value === null ? "—" : formatIndicator(def, item.value),
    goalText: measured
      ? `Meta ${comparator} ${formatIndicator(def, item.goal)}${def.unit !== "%" ? ` ${def.unit}` : ""}`
      : null,
    gap: measured && goal !== 0 ? Math.abs(value - goal) / goal : 0,
  };
}

function meterProps({ item, def, fraction, max, shown, goalText }: Reading) {
  if (fraction === null) return { role: "img" as const, "aria-label": `${def.name}: sin valor` };
  return {
    role: "meter" as const,
    "aria-label": `${def.name}: ${shown}; ${goalText?.toLowerCase()}`,
    "aria-valuemin": 0,
    "aria-valuemax": max,
    "aria-valuenow": item.value as number,
  };
}

/**
 * Indicadores por prioridad (ADR 0023): uno guía al frente, con su medidor en arco, y los demás en
 * filas agrupadas, primero lo que está fuera de meta y de más lejos a más cerca. Un indicador sin
 * fórmula confirmada se muestra «por definir», nunca inventado.
 */
export function IndicatorTiles({
  label,
  defs,
  values,
  lead,
  loading,
}: {
  label: string;
  defs: Record<string, IndicatorDef>;
  values: IndicatorValue[] | undefined;
  /** Código del indicador guía; si no tiene valor, guía el que está más lejos de su meta. */
  lead?: string;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        <Skeleton className="h-80 rounded-panel" />
        <Skeleton className="h-80 rounded-panel" />
      </div>
    );
  }
  const readings = (values ?? []).flatMap((item) => {
    const def = defs[item.code];
    return def ? [read(def, item)] : [];
  });
  const sorted = [...readings].sort(
    (a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.gap - a.gap,
  );
  const guide =
    readings.find((r) => r.item.code === lead && r.fraction !== null) ??
    sorted.find((r) => r.fraction !== null);
  const rest = sorted.filter((r) => r !== guide);
  const outside = readings.filter((r) => r.status === "bad").length;

  return (
    <ul
      className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-x-12"
      aria-label={label}
    >
      {guide && (
        <li
          className="self-start rounded-panel bg-canvas-sunken p-6 text-center max-lg:mb-4"
          style={{ gridRow: `1 / span ${Math.max(1, rest.length)}` }}
        >
          <Arc reading={guide} />
          <h3 className="mt-3 text-heading text-ink">{guide.def.name}</h3>
          <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-caption text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("h-2 w-2 rounded-full", STATUS[guide.status].dot)} />
              {STATUS[guide.status].label}
            </span>
            <span>{guide.goalText}</span>
          </p>
          {guide.def.provisional && <Provisional className="mt-1.5" />}
          <p className="mt-3 text-caption text-pretty text-muted">{guide.def.decides}</p>
          {readings.length > 2 && (
            <p className="mt-5 border-t border-line-strong/60 pt-4 text-label text-ink">
              {outside === 0
                ? "Todos los indicadores con valor cumplen su meta."
                : `${outside} de ${readings.length} indicadores ${outside === 1 ? "está" : "están"} fuera de meta.`}
            </p>
          )}
        </li>
      )}
      {rest.map((reading, index) => (
        <Row
          key={reading.item.code}
          reading={reading}
          // El nombre del grupo va dentro de su primera fila: la lista sigue siendo una sola.
          heading={
            reading.status !== rest[index - 1]?.status
              ? {
                  count: rest.filter((r) => r.status === reading.status).length,
                  first: index === 0,
                }
              : null
          }
        />
      ))}
    </ul>
  );
}

function Provisional({ className }: { className?: string }) {
  return (
    <span className={cn("block text-caption text-warning", className)}>Fórmula provisional</span>
  );
}

function Row({
  reading,
  heading,
}: {
  reading: Reading;
  heading: { count: number; first: boolean } | null;
}) {
  const { item, def, status, fraction, goalFraction, shown, goalText } = reading;
  const tone = STATUS[status];
  return (
    <li className={cn("lg:col-start-2", heading && !heading.first && "pt-6")}>
      {heading && (
        <p className="flex items-center gap-2 pb-1 text-label text-ink">
          <span aria-hidden className={cn("h-2 w-2 rounded-full", tone.dot)} />
          {tone.group}
          <span className="font-normal text-muted tabular-nums">{heading.count}</span>
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 border-b border-line py-3 md:grid-cols-[minmax(0,1fr)_minmax(110px,180px)_96px]">
        <div className="min-w-0">
          <h3 className="text-label text-ink">
            {def.name} <span className="ml-1 text-caption font-normal text-muted">{item.code}</span>
          </h3>
          <p className="mt-0.5 text-caption text-pretty text-muted">{def.decides}</p>
          {def.provisional && <Provisional />}
          {fraction === null && (
            <p className="text-caption text-warning">{def.pending ?? "Aún no hay datos."}</p>
          )}
        </div>
        <div
          className="relative h-1.5 rounded-full bg-line max-md:order-last max-md:col-span-2"
          {...meterProps(reading)}
        >
          {fraction !== null && (
            <span
              className={cn("absolute inset-y-0 left-0 rounded-full", tone.bar)}
              style={{ width: `${Math.max(2, fraction * 100)}%` }}
            />
          )}
          {goalFraction !== null && (
            <span
              className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink ring-2 ring-surface"
              style={{ left: `calc(${goalFraction * 100}% - 1px)` }}
            />
          )}
        </div>
        <p className="text-right">
          <span className="block font-title text-title leading-6 font-semibold tracking-tight text-ink tabular-nums">
            {item.value === null && !def.pending ? "Sin datos" : shown}
            {def.unit !== "%" && item.value !== null && (
              <span className="ml-1 font-sans text-caption font-normal tracking-normal text-muted">
                {def.unit}
              </span>
            )}
          </span>
          {goalText && (
            // La unidad ya va junto al valor: aquí solo la cifra de la meta.
            <span className="block text-caption whitespace-nowrap text-muted">
              {goalText.replace(` ${def.unit}`, def.unit === "%" ? " %" : "")}
            </span>
          )}
        </p>
      </div>
    </li>
  );
}

const W = 220;
const STROKE = 14;
const RADIUS = (W - STROKE) / 2 - 6;
const CX = W / 2;
const CY = RADIUS + STROKE / 2 + 6;

/** Punto del arco a una fracción dada (0 a la izquierda, 1 a la derecha) y a una distancia. */
function arcPoint(fraction: number, distance: number): [number, number] {
  const angle = Math.PI * (1 - fraction);
  return [CX + distance * Math.cos(angle), CY - distance * Math.sin(angle)];
}

/** Medidor en arco del indicador guía: el valor en color, la meta como marca y la cifra al centro. */
function Arc({ reading }: { reading: Reading }) {
  const { def, status, fraction, goalFraction, shown } = reading;
  const track = `M ${CX - RADIUS} ${CY} A ${RADIUS} ${RADIUS} 0 0 1 ${CX + RADIUS} ${CY}`;
  const length = Math.PI * RADIUS;
  const [x1, y1] = arcPoint(goalFraction ?? 0, RADIUS - STROKE / 2 - 3);
  const [x2, y2] = arcPoint(goalFraction ?? 0, RADIUS + STROKE / 2 + 5);
  return (
    <div className="relative mx-auto w-full max-w-[220px]" {...meterProps(reading)}>
      <svg viewBox={`0 0 ${W} ${CY + STROKE / 2}`} className="block w-full" aria-hidden>
        <path
          d={track}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          className="stroke-line-strong/60"
        />
        {fraction !== null && (
          <path
            d={track}
            fill="none"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={`${Math.max(0.5, fraction * length)} ${length * 2}`}
            className={STATUS[status].arc}
          />
        )}
        {goalFraction !== null && (
          <line
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            strokeWidth={3}
            strokeLinecap="round"
            className="stroke-ink"
          />
        )}
      </svg>
      <p className="absolute inset-x-0 bottom-0 font-title text-4xl leading-none font-semibold tracking-tight text-ink tabular-nums">
        {shown}
        {def.unit !== "%" && (
          <span className="mt-1 block font-sans text-caption font-normal tracking-normal text-muted">
            {def.unit}
          </span>
        )}
      </p>
    </div>
  );
}
