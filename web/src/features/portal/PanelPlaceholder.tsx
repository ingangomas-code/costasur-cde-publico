import type { ReactNode } from "react";
import { cn, Icon } from "../../ui";
import { SectionTitle } from "./PageLayout";

interface PanelPlaceholderProps {
  /** Antetítulo y título del panel del MVP que ocupa este hueco. */
  eyebrow: string;
  title: string;
  icon?: string;
  /** Qué hará el panel cuando se construya (sin datos inventados). */
  description?: ReactNode;
  className?: string;
}

/** Hueco de un panel del MVP que se construye en la Ola 2: conserva su lugar, título y propósito. */
export function PanelPlaceholder({
  eyebrow,
  title,
  icon = "construction",
  description,
  className,
}: PanelPlaceholderProps) {
  return (
    <section className={cn("rounded-panel border border-line bg-surface p-6", className)}>
      <SectionTitle eyebrow={eyebrow} title={title} />
      <div className="mt-5 flex items-start gap-3 rounded-panel border border-dashed border-line-strong bg-canvas p-5">
        <Icon name={icon} size={22} className="mt-0.5 text-muted" />
        <div className="text-sm text-muted">
          {description && <p>{description}</p>}
          <p className={description ? "mt-1" : undefined}>Próximamente en el CDE.</p>
        </div>
      </div>
    </section>
  );
}
