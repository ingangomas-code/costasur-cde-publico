import type { OperationalStatus } from "@cde/shared";
import { Link } from "react-router-dom";
import { Icon, StatusBadge } from "../../ui";
import { OPERATIONAL_STATUS } from "../projects/labels";
import type { ProjectRow } from "../projects/ProjectsTable";

interface ProjectOverviewCardProps {
  project: ProjectRow;
  href?: string;
  onClick?: () => void;
  /** Texto del estado tal como lo muestra cada pantalla del MVP. */
  statusLabel: string;
  contextLabel?: string;
}

const rowClass =
  "group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-canvas-sunken focus-visible:bg-canvas-sunken md:gap-4";

/**
 * Expediente como fila de la bandeja (ADR 0023): el nombre manda, el código y el contexto lo
 * acompañan y el estado queda a la derecha. Antes era una tarjeta de media pantalla.
 */
export function ProjectOverviewCard({
  project,
  href,
  onClick,
  statusLabel,
  contextLabel = "Expediente de proyecto",
}: ProjectOverviewCardProps) {
  const status = OPERATIONAL_STATUS[project.operational_status as OperationalStatus];
  const content = (
    <>
      <span
        aria-hidden
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent max-sm:hidden"
      >
        <Icon name="domain" size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <span className="sr-only">Expediente de proyecto </span>
        <h2 className="line-clamp-2 text-heading text-ink">{project.title}</h2>
        <span className="mt-0.5 flex flex-wrap gap-x-3 text-caption text-muted">
          <span>{project.project_code}</span>
          <span>{contextLabel}</span>
        </span>
        <StatusBadge
          tone={status?.tone ?? "neutral"}
          icon={status?.icon}
          label={statusLabel}
          className="mt-2 sm:hidden"
        />
      </div>
      <StatusBadge
        tone={status?.tone ?? "neutral"}
        icon={status?.icon}
        label={statusLabel}
        className="shrink-0 max-sm:hidden lg:w-40"
      />
      <span className="flex shrink-0 items-center gap-1.5 text-label text-muted group-hover:text-accent-strong">
        <span className="max-lg:sr-only">Entrar al proyecto</span>
        <Icon
          name="arrow_forward"
          size={18}
          className="transition-transform group-hover:translate-x-0.5"
        />
      </span>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={rowClass}>
        {content}
      </button>
    );
  }
  return (
    <Link to={href ?? "#"} className={rowClass}>
      {content}
    </Link>
  );
}
