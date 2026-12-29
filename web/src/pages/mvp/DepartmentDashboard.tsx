import { Link } from "react-router-dom";
import type { PageProps } from "../../app/pages";
import { MapPanel } from "../../features/portal/MapPanel";
import { Eyebrow, PageContainer } from "../../features/portal/PageLayout";
import { PropertyInventory } from "../../features/portal/PropertyInventory";
import { useProjects } from "../../features/projects/api";
import { phaseShort, statusLabel } from "../../features/portal/labels";
import { formatDate } from "../../features/projects/labels";
import { ErrorState, Icon, Skeleton, StatCard } from "../../ui";
import { ContractorProjectRequestsPanel } from "./department/ContractorProjectRequestsPanel";
import { SurveyAgendaCard } from "../../features/survey/SurveyAgendaCard";

/** DepartmentDashboard del MVP: bandeja de revisión de cada departamento técnico. */
export default function DepartmentDashboard({
  department = "",
  icon = "apartment",
  type = "",
  deptKey = "revision-tecnica",
}: PageProps) {
  const projects = useProjects();
  const rows = projects.data ?? [];
  const hasPropertyOverview = ["electrica", "hidrosanitaria"].includes(deptKey);
  const summary: Array<[string, number, string]> = [
    ["Expedientes asignados", rows.length, "folder_open"],
    [
      "En revisión",
      rows.filter((p) => p.operational_status === "en_revision" || p.phase === "revision_tecnica")
        .length,
      "rate_review",
    ],
    [
      "Obras activas",
      rows.filter((p) => p.operational_status === "obra_activa").length,
      "construction",
    ],
  ];

  return (
    <PageContainer>
      <div className="flex items-center gap-4">
        <span className="grid h-13 w-13 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
          <Icon name={icon} size={26} />
        </span>
        <div>
          <Eyebrow>CDE Costasur</Eyebrow>
          <h1 className="mt-0.5 font-title text-2xl font-semibold tracking-tight text-balance text-ink md:text-display">
            Departamento {department}
          </h1>
          <p className="mt-1 text-body text-muted capitalize-first">{type}</p>
        </div>
      </div>

      {hasPropertyOverview && (
        <MapPanel
          title={`Mapa GIS de ${department}`}
          subtitle="Casa de Campo · La Romana · ubicación general del proyecto"
        />
      )}
      {hasPropertyOverview && (
        <PropertyInventory contextLabel={`${department} · inventario general`} />
      )}
      {deptKey === "legal" && <ContractorProjectRequestsPanel department="legal" />}
      {deptKey === "mensura" && <SurveyAgendaCard projectBase="/mensura/proyectos" />}

      {projects.isLoading && <Skeleton className="h-40 rounded-panel" />}
      {projects.error ? (
        <div className="rounded-panel border border-line bg-surface">
          <ErrorState error={projects.error} onRetry={() => void projects.refetch()} />
        </div>
      ) : null}
      {projects.data && (
        <>
          <div className="grid grid-cols-3 gap-3 md:gap-4">
            {summary.map(([label, value, symbol]) => (
              <StatCard key={label} label={label} value={value} icon={symbol} />
            ))}
          </div>
          <section className="overflow-hidden rounded-panel border border-line bg-surface">
            <div className="flex items-start justify-between gap-4 border-b border-line p-5 md:p-6">
              <div>
                <h3 className="text-title text-ink">Expedientes asignados</h3>
                <p className="mt-1 text-sm text-muted">
                  Datos obtenidos de membresías activas y proyectos persistidos.
                </p>
              </div>
              <Link
                to={`/${deptKey}/proyectos`}
                className="shrink-0 text-label whitespace-nowrap text-accent-strong hover:underline"
              >
                Ver todos
              </Link>
            </div>
            <div className="divide-y divide-line">
              {rows.slice(0, 8).map((project) => (
                <Link
                  key={project.id}
                  to={`/${deptKey}/proyectos/${project.id}`}
                  className="flex flex-col gap-3 p-5 transition-colors hover:bg-canvas-sunken sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold text-ink">{project.title}</p>
                    <p className="mt-1 text-caption text-muted">
                      {project.project_code} · {phaseShort(project.phase)}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-xs font-semibold text-accent-strong">
                      {statusLabel(project.operational_status)}
                    </span>
                    <span className="text-caption text-muted">
                      Actualizado {formatDate(project.updated_at)}
                    </span>
                  </div>
                </Link>
              ))}
              {!rows.length && (
                <p className="p-8 text-sm text-muted">
                  No hay expedientes con membresía activa para este departamento.
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </PageContainer>
  );
}
