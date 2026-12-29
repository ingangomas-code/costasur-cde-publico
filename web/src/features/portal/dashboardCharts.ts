/*
 * Opciones ECharts del DashboardAnalytics del MVP. Funciones puras (sin React) para poder
 * probarlas: reciben datos reales de la API y devuelven la configuración del gráfico.
 * Solo conteos de revisión e inspección: ni avance de obra ni nada financiero.
 */
import type { ChartOption } from "../../ui";

export interface StatusSlice {
  name: string;
  value: number;
  color: string;
}

/** Donut de «Estado general»: expedientes por estado, con su color semántico. */
export function statusDonutOption(slices: StatusSlice[], total: number): ChartOption {
  return {
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d} %)" },
    legend: { bottom: 0, type: "scroll" },
    title: {
      text: String(total),
      subtext: total === 1 ? "expediente" : "expedientes",
      left: "center",
      top: "34%",
      textStyle: { fontSize: 26, fontWeight: 700 },
      subtextStyle: { fontSize: 12 },
    },
    series: [
      {
        type: "pie",
        radius: ["54%", "78%"],
        center: ["50%", "44%"],
        avoidLabelOverlap: true,
        label: { show: false },
        data: slices
          .filter((slice) => slice.value > 0)
          .map((slice) => ({
            name: slice.name,
            value: slice.value,
            itemStyle: { color: slice.color },
          })),
      },
    ],
  };
}

export interface CountBar {
  name: string;
  value: number;
  color: string;
}

/**
 * Barras horizontales de conteos (expedientes por fase, bandeja de revisión e inspección).
 * Siempre son números reales de la API: nunca porcentajes de avance de obra.
 */
export function countBarsOption(bars: CountBar[], unit = "expedientes"): ChartOption {
  return {
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      formatter: (params) => {
        const first = Array.isArray(params) ? params[0] : params;
        const bar = bars[first?.dataIndex ?? 0];
        return bar ? `${bar.name}<br/><b>${bar.value}</b> ${unit}` : "";
      },
    },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", inverse: true, data: bars.map((bar) => bar.name) },
    series: [
      {
        type: "bar",
        barMaxWidth: 14,
        data: bars.map((bar) => ({
          value: bar.value,
          itemStyle: { color: bar.color, borderRadius: [0, 6, 6, 0] },
        })),
        label: { show: true, position: "right" },
      },
    ],
  };
}
