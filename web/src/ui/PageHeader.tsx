import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "./cn";
import { Icon } from "./Icon";

export interface Crumb {
  label: string;
  to?: string;
}

interface PageHeaderProps {
  title: ReactNode;
  /** Texto pequeño sobre el título (área, código de expediente…). */
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  breadcrumbs?: Crumb[];
  /** Contenido extra bajo el título (insignias, metadatos). */
  meta?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  breadcrumbs,
  meta,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn("mb-6", className)}>
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Ruta de navegación" className="mb-3">
          <ol className="flex flex-wrap items-center gap-1 text-label font-normal text-muted">
            {breadcrumbs.map((crumb, index) => (
              <li key={`${crumb.label}-${index}`} className="flex items-center gap-1">
                {index > 0 && <Icon name="chevron_right" size={16} className="text-subtle" />}
                {crumb.to ? (
                  <Link to={crumb.to} className="rounded hover:text-ink">
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="text-ink-soft">
                    {crumb.label}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className="text-caption font-medium text-muted">{eyebrow}</p>}
          <h1 className="mt-1 font-title text-title text-ink sm:text-display">{title}</h1>
          {description && <p className="mt-1.5 max-w-3xl text-body text-muted">{description}</p>}
          {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
