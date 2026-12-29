import { useMemo } from "react";
import { Card, EChart, statusColor, type ChartOption } from "../../ui";
import { Section } from "./Section";

// Datos ilustrativos (como el resto de /_ui). En las pantallas reales salen de la API.
// Bandeja de revisión e inspección: conteos, nunca porcentajes de avance de obra.
const QUEUE = [
  { name: "Inspecciones pendientes", value: 4 },
  { name: "Solicitudes del contratista", value: 3 },
  { name: "Incidencias abiertas", value: 2 },
  { name: "Incidencias críticas", value: 1 },
];
// Cada fase con su color de estado (PRD §12): revisión en ámbar, obra activa en azul, etc.
const PHASES = [
  { name: "Anteproyecto", value: 2, tone: "revision" },
  { name: "Planos técnicos", value: 3, tone: "revision" },
  { name: "Inicio de obra", value: 1, tone: "finalizada" },
  { name: "Obra activa", value: 4, tone: "obra_activa" },
  { name: "Archivo", value: 4, tone: "neutral" },
] as const;
// Incidencias abiertas y críticas (como en /api/metrics/overview).
const INCIDENTS = { open: 5, critical: 1 };
// Visitas de Control de Obras registradas por mes (bitácora de visitas).
const VISITS = [
  ["2026-06-01", 3],
  ["2026-07-01", 5],
  ["2026-08-01", 4],
  ["2026-09-01", 6],
  ["2026-10-01", 5],
  ["2026-11-01", 2],
] as const;

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-5">
      <p className="font-display text-base font-semibold text-ink">{title}</p>
      <p className="text-xs text-muted">{subtitle}</p>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

/** Gráficos ECharts con el tema Costasur: patrones listos para copiar en las pantallas. */
export function ChartsSection() {
  const bar = useMemo<ChartOption>(
    () => ({
      grid: { left: 8, right: 24, top: 8, bottom: 8, containLabel: true },
      tooltip: { trigger: "axis" },
      xAxis: { type: "value", minInterval: 1 },
      yAxis: { type: "category", data: QUEUE.map((item) => item.name), inverse: true },
      series: [
        {
          type: "bar",
          data: QUEUE.map((item) => item.value),
          itemStyle: { borderRadius: [0, 6, 6, 0] },
          label: { show: true, position: "right" },
        },
      ],
    }),
    [],
  );

  const donut = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "item", formatter: "{b}: {c} ({d} %)" },
      legend: { bottom: 0 },
      series: [
        {
          type: "pie",
          radius: ["52%", "78%"],
          center: ["50%", "44%"],
          label: { show: false },
          data: PHASES.map(({ name, value, tone }, index) => ({
            name,
            value,
            // Dos fases en revisión: la segunda en un ámbar más claro para distinguirlas.
            itemStyle: { color: index === 1 ? "#fbbf24" : statusColor(tone) },
          })),
        },
      ],
    }),
    [],
  );

  const incidents = useMemo<ChartOption>(
    () => ({
      tooltip: { trigger: "item", formatter: "{b}: {c}" },
      legend: { bottom: 0 },
      title: {
        text: String(INCIDENTS.open),
        subtext: "abiertas",
        left: "center",
        top: "34%",
        textStyle: { fontSize: 26, fontWeight: 700 },
        subtextStyle: { fontSize: 12 },
      },
      series: [
        {
          type: "pie",
          radius: ["52%", "78%"],
          center: ["50%", "44%"],
          label: { show: false },
          data: [
            {
              name: "Críticas",
              value: INCIDENTS.critical,
              itemStyle: { color: statusColor("critica") },
            },
            {
              name: "Resto",
              value: INCIDENTS.open - INCIDENTS.critical,
              itemStyle: { color: statusColor("revision") },
            },
          ],
        },
      ],
    }),
    [],
  );

  const visits = useMemo<ChartOption>(
    () => ({
      grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: (value) => `${value} visitas` },
      xAxis: { type: "time" },
      yAxis: { type: "value", minInterval: 1 },
      series: [
        {
          type: "bar",
          name: "Visitas de inspección",
          barMaxWidth: 22,
          data: VISITS.map(([date, value]) => [date, value]),
          itemStyle: { color: statusColor("obra_activa"), borderRadius: [6, 6, 0, 0] },
          markLine: {
            symbol: "none",
            label: { formatter: "Hoy", color: statusColor("revision") },
            lineStyle: { color: statusColor("revision"), type: "dashed" },
            data: [{ xAxis: "2026-11-14" }],
          },
        },
      ],
    }),
    [],
  );

  return (
    <Section
      id="graficos"
      title="Gráficos (ECharts)"
      description={
        <>
          Componente <code>EChart</code> de <code>web/src/ui</code>: tema Costasur (lee los tokens
          del CSS), carga diferida (ECharts no entra en el JS inicial), ajuste al contenedor,
          accesible y sin animación con movimiento reducido. Solo conteos de revisión e inspección:
          ni avance de obra ni nada financiero.
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <ChartCard title="Bandeja de inspección" subtitle="Barras horizontales con etiqueta">
          <EChart option={bar} ariaLabel="Pendientes de inspección y solicitudes" height={240} />
        </ChartCard>
        <ChartCard title="Expedientes por fase" subtitle="Donut con leyenda">
          <EChart option={donut} ariaLabel="Distribución de expedientes por fase" height={240} />
        </ChartCard>
        <ChartCard title="Incidencias abiertas" subtitle="Donut con total al centro">
          <EChart option={incidents} ariaLabel="Incidencias abiertas: 5, 1 crítica" height={240} />
        </ChartCard>
        <ChartCard title="Visitas de inspección" subtitle="Serie temporal con marca de hoy">
          <EChart
            option={visits}
            ariaLabel="Visitas de inspección registradas por mes"
            height={240}
          />
        </ChartCard>
      </div>
    </Section>
  );
}
