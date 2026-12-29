/*
 * Opciones ECharts de la analítica normativa (R4.5). Funciones puras para poder probarlas.
 * Estado de pago con los colores de estado (azul hecho, ámbar pendiente, rojo cargado), una
 * sola escala por gráfico y marcas finas con los extremos redondeados.
 */
import type { CommitteeToBoard, ComplianceByTypology, SanctionsBySection } from "@cde/shared";
import { statusColor, type ChartOption } from "../../ui";

/** Secciones del Manual del Contratista 2026 §9 (tarifario de multas). */
export const SECTION_LABELS: Record<string, string> = {
  "9.1": "9.1 Administrativas y de proyecto",
  "9.2": "9.2 Constructivas y técnicas",
  "9.3": "9.3 Logística, higiene y seguridad",
  "9.4": "9.4 Personal, transporte y entorno",
};

const GRID = { left: 8, right: 24, top: 16, bottom: 40, containLabel: true };
const ROUND_END: [number, number, number, number] = [0, 4, 4, 0];
const ROUND_TOP: [number, number, number, number] = [4, 4, 0, 0];

export function sanctionsOption(rows: SanctionsBySection[]): ChartOption {
  const labels = rows.map((r) => SECTION_LABELS[r.section] ?? r.section);
  const series = [
    { name: "Saldadas", key: "saldadas", color: statusColor("obra_activa") },
    { name: "Pendientes", key: "pendientes", color: statusColor("revision") },
    { name: "Cargadas a la cuenta", key: "cargadas", color: statusColor("critica") },
  ] as const;
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { bottom: 0 },
    grid: GRID,
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", data: labels, inverse: true },
    series: series.map((s, i) => ({
      name: s.name,
      type: "bar",
      stack: "estado",
      barMaxWidth: 22,
      data: rows.map((r) => r[s.key]),
      itemStyle: {
        color: s.color,
        borderColor: "#fff",
        borderWidth: 1,
        borderRadius: i === series.length - 1 ? ROUND_END : 0,
      },
    })),
  };
}

/** % de inspecciones de Mensura sin «no conforme», por tipología. */
export function surveyComplianceOption(rows: ComplianceByTypology[]): ChartOption {
  return {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      valueFormatter: (value) => `${String(value)} %`,
    },
    grid: { ...GRID, bottom: 24 },
    xAxis: { type: "category", data: rows.map((r) => r.typology) },
    yAxis: { type: "value", max: 100, axisLabel: { formatter: "{value} %" } },
    series: [
      {
        name: "Inspecciones de Mensura sin «no conforme»",
        type: "bar",
        barMaxWidth: 36,
        data: rows.map((r) => compliancePct(r)),
        label: { show: true, position: "top", formatter: "{c} %" },
        itemStyle: { color: statusColor("obra_activa"), borderRadius: ROUND_TOP },
      },
    ],
  };
}

/** Sanciones por cada 10 obras, por tipología. */
export function sanctionsRateOption(rows: ComplianceByTypology[]): ChartOption {
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { ...GRID, bottom: 24 },
    xAxis: { type: "category", data: rows.map((r) => r.typology) },
    yAxis: { type: "value" },
    series: [
      {
        name: "Sanciones por cada 10 obras",
        type: "bar",
        barMaxWidth: 36,
        data: rows.map((r) => sanctionsPer10(r)),
        label: { show: true, position: "top" },
        itemStyle: { color: statusColor("revision"), borderRadius: ROUND_TOP },
      },
    ],
  };
}

export function committeeOption(board: CommitteeToBoard): ChartOption {
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { ...GRID, bottom: 32 },
    xAxis: {
      type: "category",
      data: board.buckets.map((b) => b.label),
      name: "Días del Comité al Directorio",
      nameLocation: "middle",
      nameGap: 26,
    },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      {
        name: "Expedientes",
        type: "bar",
        barMaxWidth: 44,
        data: board.buckets.map((b) => b.count),
        itemStyle: { color: statusColor("obra_activa"), borderRadius: ROUND_TOP },
      },
    ],
  };
}

export function compliancePct(r: ComplianceByTypology): number | null {
  return r.surveys ? Math.round(((r.surveys - r.surveys_failed) / r.surveys) * 100) : null;
}

export function sanctionsPer10(r: ComplianceByTypology): number | null {
  return r.works ? Math.round((r.sanctions / r.works) * 100) / 10 : null;
}
