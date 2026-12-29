import type { ReactNode } from "react";

interface SectionProps {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}

/** Bloque de la vista previa con ancla para el índice lateral. */
export function Section({ id, title, description, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 py-10 first:pt-2">
      <h2 id={`${id}-title`} className="font-display text-xl font-semibold text-ink">
        {title}
      </h2>
      {description && <p className="mt-1 max-w-3xl text-body text-muted">{description}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

/** Etiqueta pequeña sobre una muestra. */
export function Specimen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-medium text-muted">{label}</p>
      {children}
    </div>
  );
}
