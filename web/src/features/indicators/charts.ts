/*
 * Opciones ECharts de los paneles de indicadores. Funciones puras (sin React) para poder
 * probarlas. Colores: azul de marca para lo que va en plazo o hecho, rojo de estado para lo
 * atrasado o vencido y ámbar para lo devuelto (pares validados para daltonismo).
 */
import { CONTROL_ALERT_LABELS, type ArquitecturaPanel, type ControlObrasPanel } from "@cde/shared";
import { statusColor, type ChartOption } from "../../ui";

const ON_TIME = () => statusColor("obra_activa");
const LATE = () => statusColor("critica");
const RETURNED = () => statusColor("revision");

/** Días hábiles (lunes a viernes) de un mes «YYYY-MM», como fechas ISO. */
export function businessDaysOf(month: string): string[] {
  const [year, monthNumber] = month.split("-").map(Number) as [number, number];
  const days: string[] = [];
  const date = new Date(Date.UTC(year, monthNumber - 1, 1));
  while (date.getUTCMonth() === monthNumber - 1) {
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return days;
}

/** Visitas acumuladas del mes frente a la meta (que sale de la capacidad del equipo). */
export function visitsBurnupOption(visits: ControlObrasPanel["visits"]): ChartOption {
  const days = businessDaysOf(visits.month);
  const elapsed = days.slice(0, visits.businessDaysElapsed);
  const actual = elapsed.map((day) =>
    visits.daily.filter((d) => d.day <= day).reduce((total, d) => total + d.visits, 0),
  );
  // El último punto recoge también las visitas de fin de semana ya reportadas.
  if (actual.length) actual[actual.length - 1] = visits.reported;
  const goal = days.map((_, index) => Math.round((visits.goalMonth * (index + 1)) / days.length));
  return {
    tooltip: { trigger: "axis" },
    legend: { bottom: 0 },
    grid: { left: 8, right: 16, top: 16, bottom: 40, containLabel: true },
    xAxis: {
      type: "category",
      boundaryGap: false,
      data: days.map((day) => String(Number(day.slice(8)))),
      name: "Día del mes",
      nameLocation: "middle",
      nameGap: 26,
    },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      {
        name: "Visitas reportadas",
        type: "line",
        data: actual,
        smooth: 0.3,
        symbolSize: 6,
        lineStyle: { width: 2.5 },
        itemStyle: { color: ON_TIME() },
        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: "rgba(1, 137, 211, 0.2)" },
              { offset: 1, color: "rgba(1, 137, 211, 0.02)" },
            ],
          },
        },
      },
      {
        name: "Meta por capacidad",
        type: "line",
        data: goal,
        symbol: "none",
        lineStyle: { width: 2, type: "dashed" },
        itemStyle: { color: "#64748b" },
      },
    ],
  };
}

/** Carga semanal de cada supervisor frente a la capacidad de una persona. */
export function supervisorLoadOption(capacity: ControlObrasPanel["capacity"]): ChartOption {
  const perSupervisor = capacity.supervisorsAvailable
    ? capacity.weeklyCapacity / capacity.supervisorsAvailable
    : 0;
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 56, top: 28, bottom: 8, containLabel: true },
    xAxis: { type: "value", max: (value: { max: number }) => Math.max(value.max, perSupervisor) },
    yAxis: { type: "category", inverse: true, data: capacity.bySupervisor.map((s) => s.name) },
    series: [
      {
        name: "Visitas por semana que exige su cartera",
        type: "bar",
        barMaxWidth: 14,
        showBackground: true,
        backgroundStyle: { color: "rgba(100, 116, 139, 0.10)", borderRadius: 4 },
        data: capacity.bySupervisor.map((s) => ({
          value: s.weeklyLoad,
          itemStyle: {
            color: s.weeklyLoad > perSupervisor ? LATE() : ON_TIME(),
            borderRadius: [0, 4, 4, 0],
          },
        })),
        label: { show: true, position: "right" },
        markLine: {
          symbol: "none",
          lineStyle: { type: "dashed", color: "#64748b" },
          label: { formatter: `Capacidad por persona: ${perSupervisor}`, position: "start" },
          data: [{ xAxis: perSupervisor }],
        },
      },
    ],
  };
}

export interface Slice {
  name: string;
  value: number;
  tone: "ok" | "warn" | "bad";
}

const SLICE_COLOR = { ok: ON_TIME, warn: RETURNED, bad: LATE };

/**
 * Pastel en anillo con el total en el centro. Los sectores llevan esquinas redondeadas y un
 * hueco entre ellos; la leyenda siempre nombra cada sector (el color nunca va solo). Solo usa
 * azul, ámbar y rojo (juego validado para daltonismo): lo «sin comprobar» no es un sector gris,
 * se dice en texto junto al gráfico.
 */
export function donutOption(slices: Slice[], centerLabel: string): ChartOption {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return {
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d} %)" },
    // Medidas en píxeles: el anillo ocupa la parte alta y la leyenda (hasta tres filas en las
    // tarjetas estrechas) queda debajo sin pisarlo. Pensado para una altura de 250 px.
    legend: { top: 188, left: "center", itemWidth: 10, itemHeight: 10, icon: "circle" },
    title: {
      text: String(total),
      subtext: centerLabel,
      left: "center",
      top: 64,
      textStyle: { fontSize: 26, fontWeight: 700 },
      subtextStyle: { fontSize: 11 },
    },
    series: [
      {
        type: "pie",
        radius: [58, 82],
        center: ["50%", 92],
        padAngle: 2,
        label: { show: false },
        itemStyle: { borderRadius: 6, borderColor: "#ffffff", borderWidth: 2 },
        data: slices.map((slice) => ({
          name: slice.name,
          value: slice.value,
          itemStyle: { color: SLICE_COLOR[slice.tone]() },
        })),
      },
    ],
  };
}

/** Solicitudes sin cerrar: en plazo y vencidas. */
export function requestsDonutOption(requests: ControlObrasPanel["requests"]): ChartOption {
  return donutOption(
    [
      { name: "En plazo", value: requests.open - requests.overdue, tone: "ok" },
      { name: "Vencidas", value: requests.overdue, tone: "bad" },
    ],
    "sin cerrar",
  );
}

/** Visitas del mes de cada supervisor frente a su meta a la fecha. */
export function supervisorVisitsOption(visits: ControlObrasPanel["visits"]): ChartOption {
  const goal = visits.goalPerSupervisor ?? 0;
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 60, top: 28, bottom: 8, containLabel: true },
    xAxis: {
      type: "category",
      data: visits.bySupervisor.map((s) => s.name),
      axisLabel: { interval: 0, width: 76, overflow: "break", fontSize: 11 },
    },
    yAxis: { type: "value", minInterval: 1, max: (v: { max: number }) => Math.max(v.max, goal) },
    series: [
      {
        name: "Visitas reportadas",
        type: "bar",
        barMaxWidth: 28,
        label: { show: true, position: "top" },
        data: visits.bySupervisor.map((s) => ({
          value: s.visits,
          itemStyle: {
            color: s.visits >= goal ? ON_TIME() : RETURNED(),
            borderRadius: [6, 6, 0, 0],
          },
        })),
        markLine: {
          symbol: "none",
          lineStyle: { type: "dashed", color: "#64748b" },
          label: { formatter: `Meta ${goal}`, position: "end" },
          data: [{ yAxis: goal }],
        },
      },
    ],
  };
}

/** «Lo que hay que revisar»: alertas con conteo, de mayor a menor. */
export function alertsOption(alerts: ControlObrasPanel["alerts"]): ChartOption {
  const rows = alerts
    .filter((a): a is { key: string; count: number } => a.count !== null)
    .sort((a, b) => b.count - a.count);
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: {
      type: "category",
      inverse: true,
      data: rows.map((a) => CONTROL_ALERT_LABELS[a.key] ?? a.key),
    },
    series: [
      {
        name: "Casos",
        type: "bar",
        barMaxWidth: 12,
        showBackground: true,
        backgroundStyle: { color: "rgba(100, 116, 139, 0.10)", borderRadius: 4 },
        label: { show: true, position: "right" },
        data: rows.map((a) => ({
          value: a.count,
          itemStyle: { color: a.count > 0 ? LATE() : "#94a3b8", borderRadius: [0, 4, 4, 0] },
        })),
      },
    ],
  };
}

/** Cola apilada (en plazo y atrasado) por revisor o por disciplina. */
export function queueOption(
  rows: { name: string; pending: number; overdue: number }[],
): ChartOption {
  const segment = (name: string, color: string, data: number[]) => ({
    name,
    type: "bar" as const,
    stack: "cola",
    barMaxWidth: 14,
    itemStyle: { color, borderColor: "#ffffff", borderWidth: 1 },
    data,
  });
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { bottom: 0 },
    grid: { left: 8, right: 16, top: 8, bottom: 36, containLabel: true },
    xAxis: { type: "value", minInterval: 1 },
    yAxis: { type: "category", inverse: true, data: rows.map((r) => r.name) },
    series: [
      segment(
        "En plazo",
        ON_TIME(),
        rows.map((r) => r.pending - r.overdue),
      ),
      segment(
        "Atrasado",
        LATE(),
        rows.map((r) => r.overdue),
      ),
    ],
  };
}

/** Dictámenes por semana: aprobados y devueltos. */
export function weeklyReviewsOption(weekly: ArquitecturaPanel["weekly"]): ChartOption {
  const label = (week: string) => `${week.slice(8)}/${week.slice(5, 7)}`;
  const column = (name: string, color: string, data: number[]) => ({
    name,
    type: "bar" as const,
    stack: "dictamenes",
    barMaxWidth: 20,
    itemStyle: { color, borderColor: "#ffffff", borderWidth: 1 },
    data,
  });
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    legend: { bottom: 0 },
    grid: { left: 8, right: 16, top: 16, bottom: 40, containLabel: true },
    xAxis: { type: "category", data: weekly.map((w) => label(w.week)) },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      column(
        "Aprobados",
        ON_TIME(),
        weekly.map((w) => w.approved),
      ),
      column(
        "Devueltos o rechazados",
        RETURNED(),
        weekly.map((w) => w.returned),
      ),
    ],
  };
}

/** Expedientes en cada fase de revisión. */
export function phasesOption(rows: { name: string; projects: number }[]): ChartOption {
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: rows.map((r) => r.name), axisLabel: { interval: 0 } },
    yAxis: { type: "value", minInterval: 1 },
    series: [
      {
        name: "Expedientes",
        type: "bar",
        barMaxWidth: 28,
        label: { show: true, position: "top" },
        itemStyle: { color: ON_TIME(), borderRadius: [4, 4, 0, 0] },
        data: rows.map((r) => r.projects),
      },
    ],
  };
}

/** ICC de cada contratista (del más bajo al más alto) frente a la meta. */
export function iccOption(
  contractors: { name: string; icc: number | null }[],
  goal: number | null,
): ChartOption {
  const rows = contractors.filter((c): c is { name: string; icc: number } => c.icc !== null);
  return {
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    grid: { left: 8, right: 48, top: 28, bottom: 8, containLabel: true },
    xAxis: { type: "value", min: 0, max: 100 },
    yAxis: { type: "category", inverse: true, data: rows.map((c) => c.name) },
    series: [
      {
        name: "ICC (puntos)",
        type: "bar",
        barMaxWidth: 12,
        showBackground: true,
        backgroundStyle: { color: "rgba(100, 116, 139, 0.10)", borderRadius: 4 },
        label: { show: true, position: "right" },
        data: rows.map((c) => ({
          value: c.icc,
          itemStyle: {
            color: goal !== null && c.icc < goal ? LATE() : ON_TIME(),
            borderRadius: [0, 4, 4, 0],
          },
        })),
        ...(goal !== null && {
          markLine: {
            symbol: "none",
            lineStyle: { type: "dashed", color: "#64748b" },
            label: { formatter: `Meta ${goal}`, position: "start" },
            data: [{ xAxis: goal }],
          },
        }),
      },
    ],
  };
}
