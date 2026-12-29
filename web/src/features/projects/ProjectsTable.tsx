import { DataTable, type Column } from "../../ui";
import type { Project, ProjectType } from "@cde/shared";
import { PHASE_LABELS, PHASE_NEXT_STEP, PROJECT_TYPE_LABELS } from "./labels";
import { ProjectStatusBadge } from "./ProjectStatusBadge";

/** Lo mínimo para listar un expediente (sirve para GET /api/projects y para el resumen de un activo). */
export type ProjectRow = Pick<
  Project,
  "id" | "project_code" | "title" | "phase" | "operational_status"
> & {
  project_type?: ProjectType;
  property_code?: string;
  property_name?: string;
  target_end_date?: string | null;
};

interface ProjectsTableProps {
  projects: ProjectRow[] | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  onOpen?: (project: ProjectRow) => void;
  emptyDescription?: string;
}

const columns: Column<ProjectRow>[] = [
  {
    key: "project",
    header: "Expediente",
    cell: (project) => (
      <div className="min-w-48">
        <p className="font-medium text-ink">{project.title}</p>
        <p className="text-caption text-muted">
          {project.project_code}
          {project.project_type && ` · ${PROJECT_TYPE_LABELS[project.project_type]}`}
        </p>
      </div>
    ),
  },
  {
    key: "property",
    header: "Activo",
    hideOnMobile: true,
    cell: (project) => (
      <span className="whitespace-nowrap text-ink-soft">
        {project.property_name ?? project.property_code ?? "—"}
      </span>
    ),
  },
  {
    key: "phase",
    header: "Fase",
    hideOnMobile: true,
    cell: (project) => (
      <span className="whitespace-nowrap text-ink-soft">{PHASE_LABELS[project.phase]}</span>
    ),
  },
  {
    key: "status",
    header: "Estado",
    cell: (project) => <ProjectStatusBadge status={project.operational_status} size="sm" />,
  },
  {
    key: "next",
    header: "Siguiente paso",
    hideOnMobile: true,
    className: "max-w-72",
    cell: (project) => (
      <span className="text-xs leading-5 text-ink-soft">{PHASE_NEXT_STEP[project.phase]}</span>
    ),
  },
];

/** Listado de expedientes con su fase, estado semántico y siguiente paso del trámite. */
export function ProjectsTable({
  projects,
  loading,
  error,
  onRetry,
  onOpen,
  emptyDescription,
}: ProjectsTableProps) {
  return (
    <DataTable
      caption="Expedientes"
      columns={columns}
      rows={projects}
      rowKey={(project) => project.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      onRowClick={onOpen}
      emptyTitle="Sin expedientes"
      emptyDescription={emptyDescription ?? "No hay expedientes visibles para tu rol."}
    />
  );
}
