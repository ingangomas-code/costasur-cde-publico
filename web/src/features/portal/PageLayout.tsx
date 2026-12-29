import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn, Icon } from "../../ui";

/*
 * Piezas de estructura comunes a las pantallas portadas del MVP: contenedor, cabecera
 * (antetítulo + título + descripción), enlace de vuelta y etiquetas de sección.
 */

const WIDTHS = {
  md: "max-w-[1200px]",
  lg: "max-w-7xl",
  xl: "max-w-[1400px]",
  full: "max-w-[1600px]",
};

export function PageContainer({
  width = "lg",
  className,
  children,
}: {
  width?: keyof typeof WIDTHS;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full space-y-8 px-4 pt-3 pb-16 md:px-10 md:pt-6",
        WIDTHS[width],
        className,
      )}
    >
      {children}
    </div>
  );
}

interface PageIntroProps {
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Botones, chips o datos alineados a la derecha. */
  aside?: ReactNode;
}

export function PageIntro({ eyebrow, title, description, aside }: PageIntroProps) {
  return (
    <header className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
      <div className="min-w-0">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="mt-0.5 font-title text-2xl font-semibold tracking-tight text-balance text-ink md:text-display">
          {title}
        </h1>
        {description && <p className="mt-1.5 max-w-3xl text-body text-muted">{description}</p>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-2 lg:shrink-0">{aside}</div>}
    </header>
  );
}

/** Antetítulo: texto pequeño y apagado, sin mayúsculas espaciadas (ADR 0020). */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-caption text-muted", className)}>{children}</p>;
}

/** Título de sección con antetítulo (patrón «PEQUEÑO / Grande» del MVP). */
export function SectionTitle({
  eyebrow,
  title,
  aside,
}: {
  eyebrow: string;
  title: string;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className="mt-0.5 font-display text-title text-ink">{title}</h2>
      </div>
      {aside}
    </div>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="mb-3 -ml-2 inline-flex h-9 items-center gap-1.5 rounded-full pr-3 pl-2 text-label font-normal text-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
    >
      <Icon name="arrow_back" size={16} />
      {children}
    </Link>
  );
}

export function Chip({
  children,
  tone = "brand",
}: {
  children: ReactNode;
  tone?: "brand" | "warning" | "success";
}) {
  const tones = {
    brand: "bg-accent-soft text-accent-strong",
    warning: "bg-warning-soft text-warning",
    success: "bg-success-soft text-success",
  };
  return (
    <span className={cn("inline-flex rounded-full px-3 py-1 text-label", tones[tone])}>
      {children}
    </span>
  );
}
