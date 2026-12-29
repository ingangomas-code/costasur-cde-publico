import type { IndicatorDef, IndicatorValue } from "@cde/shared";
import { cn } from "../../ui";
import { formatIndicator, indicatorStatus } from "./api";

const TONE = {
  ok: "bg-success-soft text-success",
  bad: "bg-danger-soft text-danger",
  pending: "bg-canvas-sunken text-muted",
};

/**
 * Vista de lista de los indicadores (como el panel en Excel del departamento): valor, meta y la
 * decisión que permite tomar. Mismos datos que las tarjetas de la vista de gráficos.
 */
export function IndicatorTable({
  caption,
  defs,
  values,
}: {
  caption: string;
  defs: Record<string, IndicatorDef>;
  values: IndicatorValue[] | undefined;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-caption text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">
              #
            </th>
            <th scope="col" className="py-2 pr-3 font-semibold">
              Indicador
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              Valor
            </th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">
              Meta
            </th>
            <th scope="col" className="py-2 font-semibold">
              Qué decide
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {(values ?? []).map((item) => {
            const def = defs[item.code];
            if (!def) return null;
            const status = indicatorStatus(def, item.value, item.goal);
            const comparator = def.better === "higher" ? "≥" : "≤";
            return (
              <tr key={item.code}>
                <td className="py-3 pr-3 text-caption text-muted">{item.code}</td>
                <th scope="row" className="py-3 pr-3 font-medium text-ink">
                  {def.name}
                  {def.unit !== "%" && (
                    <span className="ml-1 text-xs font-normal text-muted">({def.unit})</span>
                  )}
                  {def.provisional && (
                    <span className="mt-0.5 block text-xs font-normal text-warning">
                      Fórmula provisional
                    </span>
                  )}
                </th>
                <td className="py-3 pr-3 text-right">
                  <span
                    className={cn(
                      "inline-block min-w-16 rounded-full px-2.5 py-1 text-center text-sm font-semibold",
                      TONE[status],
                    )}
                  >
                    {item.value === null
                      ? def.pending
                        ? "Por definir"
                        : "Sin datos"
                      : formatIndicator(def, item.value)}
                  </span>
                </td>
                <td className="py-3 pr-3 text-right whitespace-nowrap text-muted">
                  {item.goal === null ? "—" : `${comparator} ${formatIndicator(def, item.goal)}`}
                </td>
                <td className="py-3 text-muted">
                  {def.decides}
                  {def.pending && item.value === null && (
                    <span className="mt-0.5 block text-xs text-warning">{def.pending}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Tabla simple de pares «concepto – valor» para la vista de lista. */
export function FactTable({
  caption,
  rows,
}: {
  caption: string;
  rows: [string, string | number, boolean?][];
}) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody className="divide-y divide-line">
        {rows.map(([label, value, alert]) => (
          <tr key={label}>
            <th scope="row" className="py-2 pr-3 font-normal text-muted">
              {label}
            </th>
            <td className={cn("py-2 text-right font-semibold", alert ? "text-danger" : "text-ink")}>
              {value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Tabla con columnas para la vista de lista (la primera columna nombra la fila). */
export function DataTable({
  caption,
  columns,
  rows,
  empty = "Sin datos.",
}: {
  caption: string;
  columns: string[];
  rows: (string | number)[][];
  empty?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-caption text-muted">
            {columns.map((column, index) => (
              <th
                key={column}
                scope="col"
                className={cn("py-2 font-semibold", index > 0 ? "pl-3 text-right" : "pr-3")}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((cell, index) =>
                index === 0 ? (
                  <th key={index} scope="row" className="py-2 pr-3 font-normal text-ink">
                    {cell}
                  </th>
                ) : (
                  <td key={index} className="py-2 pl-3 text-right font-semibold text-ink">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
