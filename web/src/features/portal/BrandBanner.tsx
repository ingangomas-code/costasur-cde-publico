import type { ReactNode } from "react";
import { CostasurMark } from "../../brand/CostasurMark";
import { cn } from "../../ui";

/**
 * Cabecera de tarjeta de las fichas del MVP. Donde el MVP usaba una foto genérica externa,
 * aquí va un lienzo claro de puntos con el isotipo como marca de agua (ADR 0020).
 */
export function BrandBanner({
  eyebrow,
  title,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative h-32 overflow-hidden bg-canvas-sunken", className)}>
      <div
        aria-hidden
        className="absolute inset-0 bg-linear-to-br from-accent-soft via-canvas-sunken to-brand-blue-soft"
      />
      <CostasurMark
        tone="color"
        size={132}
        className="absolute -top-3 -right-5 opacity-10 transition-transform duration-500 group-hover:scale-105"
      />
      <div className="absolute right-5 bottom-4 left-5">
        <p className="text-caption font-medium text-muted">{eyebrow}</p>
        <h2 className="mt-1 line-clamp-2 font-display text-title text-ink">{title}</h2>
      </div>
    </div>
  );
}
