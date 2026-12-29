import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ErrorState, Icon, Skeleton } from "../../ui";
import type { ProjectRow } from "../projects/ProjectsTable";
import { ProjectOverviewCard } from "./ProjectOverviewCard";

interface ProjectsGridProps {
  projects: ProjectRow[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry?: () => void;
  statusLabel: (project: ProjectRow) => string;
  href?: (project: ProjectRow) => string;
  onOpen?: (project: ProjectRow) => void;
  contextLabel?: (project: ProjectRow) => string;
  /** Estado vacío del MVP (icono, título y texto). */
  empty: { icon?: string; title: string; text?: ReactNode };
}

/**
 * Lista de expedientes en filas con estados cargando / error / vacío y el filtro de la
 * búsqueda de la TopBar (?search= por título o código), como en el MVP.
 */
export function ProjectsGrid({
  projects,
  loading,
  error,
  onRetry,
  statusLabel,
  href,
  onOpen,
  contextLabel,
  empty,
}: ProjectsGridProps) {
  const [params] = useSearchParams();
  const search = params.get("search")?.trim().toLowerCase() ?? "";

  if (loading) {
    return (
      <div className="space-y-2" role="status" aria-label="Cargando expedientes">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-16 rounded-xl" />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-panel border border-line bg-surface">
        <ErrorState error={error} onRetry={onRetry} />
      </div>
    );
  }

  const visible = (projects ?? []).filter(
    (project) =>
      !search || `${project.title} ${project.project_code}`.toLowerCase().includes(search),
  );
  if (!visible.length) {
    return (
      <div className="rounded-panel bg-canvas-sunken px-6 py-12 text-center">
        <Icon name={empty.icon ?? "inbox"} size={28} className="mx-auto text-subtle" />
        <h2 className="mt-3 text-heading text-ink">{empty.title}</h2>
        {empty.text && (
          <p className="mx-auto mt-1 max-w-prose text-body text-muted">{empty.text}</p>
        )}
      </div>
    );
  }

  return (
    <div className="-mx-3 space-y-0.5">
      {visible.map((project) => (
        <ProjectOverviewCard
          key={project.id}
          project={project}
          href={href?.(project)}
          onClick={onOpen ? () => onOpen(project) : undefined}
          statusLabel={statusLabel(project)}
          contextLabel={contextLabel?.(project)}
        />
      ))}
    </div>
  );
}
