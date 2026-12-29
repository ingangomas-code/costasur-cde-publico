import { lazy, Suspense } from "react";
import { Skeleton } from "../Skeleton";
import type { EChartCanvasProps } from "./EChartCanvas";

// ECharts (~300 kB sin comprimir) se descarga solo cuando una pantalla muestra un gráfico.
const EChartCanvas = lazy(() => import("./EChartCanvas"));

export type EChartProps = EChartCanvasProps;

/**
 * Gráfico ECharts con el tema Costasur, carga diferida, ajuste al contenedor,
 * accesibilidad (aria) y animación desactivada con prefers-reduced-motion.
 *
 *   <EChart ariaLabel="Expedientes por fase" option={{ xAxis: …, series: […] }} />
 *
 * Regla del CDE: nada financiero (presupuestos, costes, cashflow) ni avance de obra: el CDE
 * revisa e inspecciona. Fases, revisiones, inspecciones, incidencias y tiempos sí.
 */
export function EChart(props: EChartProps) {
  const height = props.height ?? 280;
  return (
    <Suspense
      fallback={
        <div style={{ height }}>
          <Skeleton className="h-full w-full rounded-xl" />
        </div>
      }
    >
      <EChartCanvas {...props} />
    </Suspense>
  );
}
