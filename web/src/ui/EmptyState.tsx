import type { ReactNode } from "react";
import { CostasurMark } from "../brand/CostasurMark";
import { cn } from "./cn";
import { Icon } from "./Icon";

interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** Icono de Material Symbols; si se omite, se muestra el isotipo con olas lentas. */
  icon?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

/** Estado vacío sobrio: isotipo con olas lentas (estático con reduced-motion). */
export function EmptyState({
  title,
  description,
  icon,
  action,
  compact,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "gap-2 px-4 py-8" : "gap-3 px-6 py-14",
        className,
      )}
    >
      {icon ? (
        <span className="grid h-12 w-12 place-items-center rounded-full bg-canvas-sunken text-muted">
          <Icon name={icon} size={22} />
        </span>
      ) : (
        <CostasurMark size={compact ? 44 : 60} animate="waves" className="opacity-90" />
      )}
      <div className="max-w-md">
        <p className="text-heading text-ink">{title}</p>
        {description && <p className="mt-1 text-body text-muted">{description}</p>}
      </div>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
