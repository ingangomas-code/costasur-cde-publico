import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "section" | "article" | "div";
  padding?: "none" | "sm" | "md";
}

const PADDING = { none: "", sm: "p-4", md: "p-5 sm:p-6" };

/** Superficie blanca con borde de 1 px y sin sombra (e0): contenedor base de paneles y fichas. */
export function Card({ as: Tag = "section", padding = "md", className, ...rest }: CardProps) {
  return (
    <Tag
      className={cn("rounded-panel border border-line bg-surface", PADDING[padding], className)}
      {...rest}
    />
  );
}

interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function CardHeader({ title, description, actions, className }: CardHeaderProps) {
  return (
    <div className={cn("mb-4 flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <h2 className="text-heading text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-body text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
