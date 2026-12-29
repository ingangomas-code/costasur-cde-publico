import { SEAL_LOGO, SEAL_TEXT } from "@cde/shared";
import { cn } from "../../ui";

/**
 * Sello «Planos aprobados» de Planificación y Diseño (R2.5), el mismo dibujo que se estampa en
 * el PDF. Siempre con la cinta de simulación hasta que Costasur autorice el sello digital.
 */
export function SealMark({ className }: { className?: string }) {
  return (
    <figure
      className={cn(
        "relative flex items-center gap-3 rounded-panel border border-danger/70 bg-surface px-4 pt-5 pb-3 text-danger",
        className,
      )}
    >
      <span className="absolute -top-2.5 right-4 rounded-full bg-danger px-2.5 py-0.5 text-[10px] font-semibold text-white">
        {SEAL_TEXT.simulation}
      </span>
      <svg viewBox="0 0 100 100" className="h-16 w-16 shrink-0" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          <path d={SEAL_LOGO.sun} />
          <path d={SEAL_LOGO.crest} />
          {SEAL_LOGO.waves.map((d) => (
            <path key={d} d={d} />
          ))}
          <circle cx={SEAL_LOGO.eye.cx} cy={SEAL_LOGO.eye.cy} r={SEAL_LOGO.eye.r} />
        </g>
      </svg>
      <figcaption className="min-w-0 leading-tight">
        <span className="block text-xs">{SEAL_TEXT.organization}</span>
        <span className="block text-xs">{SEAL_TEXT.department}</span>
        <span className="mt-1 block font-display text-lg font-semibold">{SEAL_TEXT.title}</span>
      </figcaption>
    </figure>
  );
}
