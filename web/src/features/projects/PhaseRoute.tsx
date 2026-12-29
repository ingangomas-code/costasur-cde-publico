import type { ProcedureTrack, ProjectPhase } from "@cde/shared";
import { usePopover } from "../../layout/usePopover";
import { cn, Icon } from "../../ui";
import { PHASE_LABELS, phasesForTrack } from "./labels";
import { PhaseStepper } from "./PhaseStepper";

/**
 * Ruta del expediente en una línea (ADR 0023): qué toca ahora, el avance por fases y «Fase 5 de
 * 9»; al pulsarla se abre el recorrido completo de su vía.
 */
export function PhaseRoute({
  phase,
  track,
  headline,
  title = "Progreso del trabajo",
}: {
  phase: ProjectPhase;
  track?: ProcedureTrack | null;
  /** Qué toca ahora («Puede someter los planos técnicos»); si se omite, el nombre de la fase. */
  headline?: string;
  title?: string;
}) {
  const { open, setOpen, containerRef, triggerRef } = usePopover();
  const route = phasesForTrack(track).includes(phase) ? phasesForTrack(track) : phasesForTrack();
  const current = route.indexOf(phase);

  return (
    <section
      ref={containerRef}
      aria-label="Progreso del expediente"
      className="relative flex min-w-0 items-center gap-1"
    >
      {headline ? (
        <h2 className="min-w-0 truncate text-label text-ink">{headline}</h2>
      ) : (
        <p className="min-w-0 truncate text-label text-ink">{PHASE_LABELS[phase]}</p>
      )}
      <ol aria-label="Fases del expediente" className="ml-2 flex shrink-0 gap-0.5">
        {route.map((step, index) => (
          <li
            key={step}
            aria-current={index === current ? "step" : undefined}
            className={cn(
              "h-1 w-2.5 rounded-full",
              index < current && "bg-accent-mid",
              index === current && "bg-accent-blue",
              index > current && "bg-line-strong/70",
            )}
          >
            <span className="sr-only">
              {PHASE_LABELS[step]}
              {index < current && " (completada)"}
              {index === current && " (fase actual)"}
            </span>
          </li>
        ))}
      </ol>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full pr-2 pl-2.5 text-caption text-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
      >
        <span className="whitespace-nowrap tabular-nums">
          Fase {current + 1} de {route.length}
        </span>
        <Icon
          name="expand_more"
          size={18}
          className={cn("transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="absolute top-full right-0 z-40 mt-1.5 w-80 max-w-[calc(100vw-2rem)] animate-enter rounded-panel bg-surface p-5 shadow-e2 max-md:right-auto max-md:left-0">
          <p className="text-caption text-muted">Ruta del expediente</p>
          <p className="mt-0.5 text-heading text-ink">{title}</p>
          <PhaseStepper phase={phase} track={track} vertical className="mt-4" />
        </div>
      )}
    </section>
  );
}
