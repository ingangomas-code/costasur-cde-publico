import { PROJECT_PHASES, type MetricsOverview, type ProjectPhase } from "@cde/shared";
import { useMemo, type ReactNode } from "react";
import { EChart, ErrorState, Icon, Skeleton, statusColor } from "../../ui";
import { PHASE_LABELS } from "../projects/labels";
import type { ProjectRow } from "../projects/ProjectsTable";
import { countBarsOption, statusDonutOption, type CountBar } from "./dashboardCharts";
import { PageContainer, PageIntro, SectionTitle } from "./PageLayout";

interface DashboardViewProps {
  title: string;
  description: string;
  projects: ProjectRow[] | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Conteos de GET /api/metrics/overview (inspecciones, solicitudes, incidencias). */
  overview?: MetricsOverview;
  overviewLoading?: boolean;
  /** Panel de indicadores del departamento, encima de los gráficos generales. */
  lead?: ReactNode;
}

/** Fases de revisión y aprobación (Arquitectura y departamentos) frente a las de inspección. */
const REVIEW_PHASES: ReadonlySet<ProjectPhase> = new Set([
  "autorizacion_inicial",
  "anteproyecto",
  "revision_tecnica",
  "directorio",
  "planos_tecnicos",
]);

function phaseColor(phase: ProjectPhase) {
  if (REVIEW_PHASES.has(phase)) return statusColor("revision");
  if (phase === "cierre") return statusColor("finalizada");
  return statusColor("obra_activa");
}

const STATUS_GROUPS: Array<{
  name: string;
  match: (project: ProjectRow) => boolean;
  color: () => string;
}> = [
  {
    name: "Obra activa",
    match: (p) => p.operational_status === "obra_activa",
    color: () => statusColor("obra_activa"),
  },
  {
    name: "En revisión",
    match: (p) => p.operational_status === "en_revision" || p.phase === "revision_tecnica",
    color: () => statusColor("revision"),
  },
  {
    name: "Inspección",
    match: (p) => p.operational_status === "pendiente_inspeccion",
    color: () => "#fbbf24", // ámbar claro: también pendiente, distinto de «En revisión»
  },
  {
    name: "Aprobado",
    match: (p) => p.operational_status === "aprobado" || p.operational_status === "obra_autorizada",
    color: () => statusColor("finalizada"),
  },
  {
    name: "Finalizada",
    match: (p) => p.operational_status === "finalizada",
    color: () => "#7cc29b", // verde claro
  },
  {
    name: "Crítica o paralizada",
    match: (p) => p.operational_status === "critica" || p.operational_status === "paralizada",
    color: () => statusColor("critica"),
  },
];

/**
 * Cuerpo de DashboardAnalytics del MVP: el CDE revisa e inspecciona, no mide avance de obra.
 * KPIs, estado general, expedientes por fase y la bandeja de inspecciones, solicitudes e
 * incidencias. Todo sale de la API; sin datos se dice, nunca se simula.
 */
export function DashboardView({
  title,
  description,
  projects,
  loading,
  error,
  onRetry,
  overview,
  overviewLoading,
  lead,
}: DashboardViewProps) {
  // Memoizado sobre `projects` para que las opciones de los gráficos solo cambien con los datos.
  const rows = useMemo(
    () => (projects ?? []).filter((project) => project.operational_status !== "archivada"),
    [projects],
  );
  const count = (index: number) => rows.filter(STATUS_GROUPS[index]!.match).length;
  const donut = useMemo(
    () =>
      statusDonutOption(
        STATUS_GROUPS.map((group) => ({
          name: group.name,
          value: rows.filter(group.match).length,
          color: group.color(),
        })),
        rows.length,
      ),
    [rows],
  );
  const phaseBars = useMemo<CountBar[]>(
    () =>
      PROJECT_PHASES.filter((phase) => phase !== "archivo").map((phase) => ({
        name: PHASE_LABELS[phase],
        value: rows.filter((project) => project.phase === phase).length,
        color: phaseColor(phase),
      })),
    [rows],
  );
  const phaseChart = useMemo(() => countBarsOption(phaseBars), [phaseBars]);
  const queueBars = useMemo<CountBar[]>(
    () =>
      overview
        ? [
            {
              name: "Inspecciones pendientes",
              value: overview.inspections.pending,
              color: statusColor("revision"),
            },
            {
              name: "Solicitudes del contratista",
              value: overview.contractorRequests.pending,
              color: statusColor("obra_activa"),
            },
            {
              name: "Solicitudes de vinculación",
              value: overview.contractorProjectRequests.pending,
              color: statusColor("neutral"),
            },
            {
              name: "Incidencias abiertas",
              value: overview.incidents.open,
              color: statusColor("revision"),
            },
            {
              name: "Incidencias críticas",
              value: overview.incidents.critical,
              color: statusColor("critica"),
            },
          ]
        : [],
    [overview],
  );
  const queueChart = useMemo(() => countBarsOption(queueBars, "pendientes"), [queueBars]);
  const summary = (bars: CountBar[]) => bars.map((bar) => `${bar.name} ${bar.value}`).join(", ");
  const statusSummary = STATUS_GROUPS.map((group, index) => `${group.name} ${count(index)}`).join(
    ", ",
  );
  const queueTotal = queueBars.reduce((total, bar) => total + bar.value, 0);
  const fromOverview = (value: number | undefined) =>
    overviewLoading ? "…" : value === undefined ? "—" : value;
  // Los cinco huecos del MVP. El quinto medía avance físico; ahora cuenta las inspecciones
  // pendientes que da /api/metrics/overview.
  const kpis: Array<[string, string | number, string]> = [
    ["Expedientes", rows.length, "folder_open"],
    ["Obras activas", count(0), "construction"],
    ["En revisión", count(1), "rate_review"],
    ["Inspección", count(2), "fact_check"],
    ["Inspecciones pendientes", fromOverview(overview?.inspections.pending), "pending_actions"],
  ];

  return (
    <PageContainer width="md">
      <PageIntro eyebrow="CDE Costasur" title={`Dashboard ${title}`} description={description} />
      {lead}
      {loading && <Skeleton className="h-32 rounded-panel" />}
      {error ? (
        <div className="rounded-panel border border-line bg-surface">
          <ErrorState error={error} onRetry={onRetry} />
        </div>
      ) : null}
      {!loading && !error && (
        <>
          <section className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 lg:grid-cols-5">
            {kpis.map(([label, value, icon]) => (
              <div key={label} className="border-l-2 border-line pl-4">
                <p className="flex items-center gap-1.5 text-caption text-muted">
                  <Icon name={icon} size={16} className="shrink-0" />
                  {label}
                </p>
                <p className="mt-1 font-title text-display text-ink tabular-nums">{value}</p>
              </div>
            ))}
          </section>
          <section className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className="rounded-panel border border-line bg-surface p-6">
              <SectionTitle
                eyebrow="Datos persistentes"
                title="Estado general"
                aside={<Pill>{rows.length} expedientes</Pill>}
              />
              {rows.length ? (
                <div className="mt-4">
                  <EChart
                    option={donut}
                    height={260}
                    ariaLabel={`Estado general: ${statusSummary}`}
                  />
                </div>
              ) : (
                <p className="mt-6 text-sm text-muted">Aún no hay expedientes asignados.</p>
              )}
            </div>
            <div className="rounded-panel border border-line bg-surface p-6">
              <SectionTitle
                eyebrow="Revisión e inspección"
                title="Expedientes por fase"
                aside={<Pill>Fase del trámite</Pill>}
              />
              {rows.length ? (
                <div className="mt-4">
                  <EChart
                    option={phaseChart}
                    height={phaseBars.length * 32 + 40}
                    ariaLabel={`Expedientes por fase: ${summary(phaseBars)}`}
                  />
                </div>
              ) : (
                <p className="mt-6 text-sm text-muted">Aún no hay expedientes en trámite.</p>
              )}
            </div>
          </section>
          <section className="rounded-panel border border-line bg-surface p-6">
            <SectionTitle eyebrow="Pendientes" title="Bandeja de inspección y solicitudes" />
            <p className="mt-2 text-sm text-muted">
              Inspecciones de cumplimiento normativo, solicitudes e incidencias abiertas en los
              expedientes visibles. No se muestran valores simulados.
            </p>
            {overviewLoading ? (
              <Skeleton className="mt-4 h-48 rounded-panel" />
            ) : !overview ? (
              <p className="mt-4 rounded-panel bg-canvas-sunken p-6 text-sm text-muted">
                Los pendientes de inspección no están disponibles en este momento.
              </p>
            ) : queueTotal ? (
              <div className="mt-4">
                <EChart
                  option={queueChart}
                  height={queueBars.length * 36 + 40}
                  ariaLabel={`Bandeja de inspección y solicitudes: ${summary(queueBars)}`}
                />
              </div>
            ) : (
              <p className="mt-4 rounded-panel bg-canvas-sunken p-6 text-sm text-muted">
                No hay inspecciones, solicitudes ni incidencias pendientes.
              </p>
            )}
          </section>
        </>
      )}
    </PageContainer>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return <span className="text-caption text-muted">{children}</span>;
}
