import type { ProcedureTrack, ProjectPhase } from "@cde/shared";
import { useEffect, useRef } from "react";
import { cn, Icon } from "../../ui";
import { PHASE_LABELS, phasesForTrack } from "./labels";

/**
 * Recorrido del expediente por las fases de SU vía (los gates viven en la BD): en paneles o
 * mantenimiento no aparecen como completadas las fases que esa vía no recorre.
 */
export function PhaseStepper({
  phase,
  track,
  vertical = false,
  className,
}: {
  phase: ProjectPhase;
  track?: ProcedureTrack | null;
  /** Una fase por línea (panel de la ruta) en lugar de la franja horizontal. */
  vertical?: boolean;
  className?: string;
}) {
  const route = phasesForTrack(track).includes(phase) ? phasesForTrack(track) : phasesForTrack();
  const current = route.indexOf(phase);
  const listRef = useRef<HTMLOListElement>(null);

  // En pantallas estrechas el recorrido se desplaza para dejar visible la fase actual.
  useEffect(() => {
    const list = listRef.current;
    const step = list?.querySelector<HTMLElement>('[aria-current="step"]');
    if (list && step)
      list.scrollLeft = step.offsetLeft - list.clientWidth / 2 + step.offsetWidth / 2;
  }, [current]);

  return (
    <ol
      ref={listRef}
      aria-label={vertical ? "Ruta del expediente" : "Fases del expediente"}
      className={cn(
        vertical
          ? "space-y-0.5"
          : "relative flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]",
        className,
      )}
    >
      {route.map((step, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={step}
            aria-current={active ? "step" : undefined}
            className={
              vertical
                ? "flex min-h-8 items-center gap-3"
                : "flex min-w-[92px] flex-1 flex-col gap-2"
            }
          >
            <span
              className={cn(
                vertical ? "h-2 w-2 shrink-0 rounded-full" : "h-1 rounded-full",
                done && "bg-accent-mid",
                active && "bg-accent-blue",
                !done && !active && (vertical ? "bg-line-strong" : "bg-line"),
              )}
            />
            <span
              className={cn(
                "flex items-center gap-1 leading-tight",
                vertical ? "flex-1 text-label font-normal" : "text-caption",
                active ? "font-medium text-ink" : done ? "text-ink-soft" : "text-muted",
              )}
            >
              {done && !vertical && <Icon name="check" size={14} className="text-accent" />}
              {PHASE_LABELS[step]}
              {done && vertical && <Icon name="check" size={18} className="ml-auto text-accent" />}
              {done && <span className="sr-only">(completada)</span>}
              {active && <span className="sr-only">(fase actual)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
