import { useEffect, useRef } from "react";
import { echarts, type ChartOption } from "./echarts-setup";
import { COSTASUR_THEME } from "./theme";

export interface EChartCanvasProps {
  option: ChartOption;
  /** Descripción para lectores de pantalla (obligatoria: un gráfico sin texto no es accesible). */
  ariaLabel: string;
  height?: number;
  className?: string;
  /** Clic sobre un elemento (barra, sector…): útil para navegar al expediente. */
  onItemClick?: (params: { name: string; value: unknown; dataIndex: number }) => void;
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/** Instancia real de ECharts. No importar directamente: usar EChart (carga diferida). */
export default function EChartCanvas({
  option,
  ariaLabel,
  height = 280,
  className,
  onItemClick,
}: EChartCanvasProps) {
  const container = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);

  // Crear y destruir la instancia; ajustar al tamaño del contenedor.
  useEffect(() => {
    if (!container.current) return;
    const instance = echarts.init(container.current, COSTASUR_THEME, { renderer: "svg" });
    chart.current = instance;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => instance.resize());
    observer?.observe(container.current);
    return () => {
      observer?.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  // Opciones: se sustituyen enteras para que los datos de la API manden siempre.
  useEffect(() => {
    chart.current?.setOption(
      {
        animation: !prefersReducedMotion(),
        aria: { enabled: true, label: { description: ariaLabel } },
        ...option,
      },
      { notMerge: true },
    );
  }, [option, ariaLabel]);

  useEffect(() => {
    const instance = chart.current;
    if (!instance || !onItemClick) return;
    const handler = (params: unknown) => onItemClick(params as Parameters<typeof onItemClick>[0]);
    instance.on("click", handler);
    return () => {
      instance.off("click", handler);
    };
  }, [onItemClick]);

  return (
    <div
      ref={container}
      role="img"
      aria-label={ariaLabel}
      className={className}
      style={{ height, width: "100%" }}
    />
  );
}
