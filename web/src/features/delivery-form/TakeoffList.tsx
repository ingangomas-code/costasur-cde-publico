import type { TakeoffResult, TakeoffRow } from "@cde/shared";
import { cn, Icon } from "../../ui";

const RESULT: Record<TakeoffResult, { label: string; icon: string; chip: string }> = {
  cumple: { label: "Cumple", icon: "check_circle", chip: "bg-success-soft text-success" },
  aviso: { label: "Aviso", icon: "warning", chip: "bg-warning-soft text-warning" },
  falta_dato: { label: "Falta dato", icon: "help", chip: "bg-canvas-sunken text-muted" },
};

const SIGN: Record<string, string> = { "<=": "≤", ">=": "≥", "<": "<", ">": ">" };

const number = new Intl.NumberFormat("es-DO", { maximumFractionDigits: 2 });

function shown(value: number | null, unit: string) {
  if (value === null) return "—";
  return `${number.format(value)}${unit === "%" || unit === "°" ? unit : unit ? ` ${unit}` : ""}`;
}

/** Cuántos avisos y faltantes hay: «Cumple todo», «2 avisos · 1 falta», etc. */
export function takeoffSummary(rows: TakeoffRow[]) {
  const warnings = rows.filter((r) => r.result === "aviso").length;
  const missing = rows.filter((r) => r.result === "falta_dato").length;
  return { warnings, missing, ok: rows.length - warnings - missing };
}

/**
 * Resultado del takeoff regla por regla: valor, límite de la normativa y resultado.
 * Un aviso no bloquea (G1: la excepción la decide Costasur); lo que falta, sí (G2).
 * Se usa en el asistente del arquitecto, en la ficha de Revisión Técnica y para el propietario.
 */
export function TakeoffList({
  rows,
  label,
  onlyIssues = false,
}: {
  rows: TakeoffRow[];
  label: string;
  onlyIssues?: boolean;
}) {
  const list = onlyIssues ? rows.filter((r) => r.result !== "cumple") : rows;
  if (list.length === 0) {
    return <p className="text-sm text-success">Todo cumple la normativa del sector.</p>;
  }
  return (
    <ul className="divide-y divide-line" aria-label={label}>
      {list.map((row) => {
        const tone = RESULT[row.result];
        return (
          <li key={row.rule} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0 text-sm">
              <p className="font-medium text-ink">{row.label}</p>
              <p className="text-caption text-muted">
                {shown(row.value, row.unit)}
                {row.limit_value !== null && row.comparison && (
                  <>
                    {" · límite "}
                    {SIGN[row.comparison] ?? row.comparison} {shown(row.limit_value, row.unit)}
                  </>
                )}
                <span className="block text-caption">{row.source}</span>
              </p>
            </div>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-caption font-semibold",
                tone.chip,
              )}
            >
              <Icon name={tone.icon} size={14} />
              {tone.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
