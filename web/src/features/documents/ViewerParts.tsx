import type { ReactNode } from "react";
import { cn, Icon } from "../../ui";

/*
 * Piezas comunes de los visores de planos y modelos (ADR 0014): mismas formas que la barra y el
 * panel lateral del visor PDF, para que todos los visores del CDE se vean y se usen igual.
 */

export function ToolButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-lg px-2 text-small font-medium transition-colors",
        active ? "bg-accent text-white" : "text-ink-soft hover:bg-canvas-sunken",
      )}
    >
      <Icon name={icon} size={16} />
      {label}
    </button>
  );
}

export function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-8 rounded-lg px-2.5 text-small font-medium",
        active
          ? "bg-accent-soft text-accent-strong"
          : "border border-line text-ink-soft hover:bg-canvas-sunken",
      )}
    >
      {children}
    </button>
  );
}

export function Panel({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-line bg-surface p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {hint && <span className="text-caption text-muted">{hint}</span>}
      </div>
      {children}
    </section>
  );
}
