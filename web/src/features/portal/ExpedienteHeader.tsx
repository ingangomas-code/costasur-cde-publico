import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useTopBarSlot } from "../../layout/topbar-slot";
import { cn, Icon } from "../../ui";

interface ExpedienteHeaderProps {
  /** Vuelta al listado: ruta o, si la pantalla lo guarda en su estado, una acción. */
  backTo?: string;
  onBack?: () => void;
  backLabel: string;
  /** Área o departamento desde el que se mira (se lee en la página del teléfono). */
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
}

/**
 * Cabecera del expediente, la misma para todos los perfiles: vuelta, título y código en una sola
 * línea dentro de la TopBar; en el teléfono, sobre las pestañas (ADR 0023).
 */
export function ExpedienteHeader(props: ExpedienteHeaderProps) {
  const slot = useTopBarSlot();
  if (slot) return createPortal(<BarHeader {...props} />, slot);
  const { backLabel, eyebrow, title, description } = props;
  return (
    <header className="px-4 pt-1 pb-3 md:px-8 md:pt-4">
      <Back {...props} className="-ml-2 gap-1.5 pr-3 pl-2">
        <Icon name="arrow_back" size={18} />
        {backLabel}
      </Back>
      {eyebrow && <p className="mt-2 text-caption text-muted">{eyebrow}</p>}
      <h1 className="mt-0.5 font-title text-title text-balance text-ink">{title}</h1>
      {description && <p className="mt-1 text-body text-muted">{description}</p>}
    </header>
  );
}

function BarHeader({ backLabel, eyebrow, title, description, ...back }: ExpedienteHeaderProps) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Back {...back} label={backLabel} className="w-9 shrink-0 justify-center">
        <Icon name="arrow_back" size={20} />
        <span className="sr-only">{backLabel}</span>
      </Back>
      <div className="min-w-0">
        {eyebrow && <p className="sr-only">{eyebrow}</p>}
        <h1 className="truncate font-title text-heading leading-5 font-semibold tracking-tight text-ink">
          {title}
        </h1>
        {description && <p className="truncate text-caption leading-4 text-muted">{description}</p>}
      </div>
    </div>
  );
}

function Back({
  backTo,
  onBack,
  label,
  className,
  children,
}: {
  backTo?: string;
  onBack?: () => void;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const classes = cn(
    "inline-flex h-9 items-center rounded-full text-label font-normal text-muted transition-colors hover:bg-canvas-sunken hover:text-ink",
    className,
  );
  if (backTo) {
    return (
      <Link to={backTo} className={classes} data-tip={label}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onBack} className={classes} data-tip={label}>
      {children}
    </button>
  );
}
