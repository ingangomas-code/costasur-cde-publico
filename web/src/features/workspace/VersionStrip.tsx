import type { DocumentVersionView } from "@cde/shared";
import type { ReactNode } from "react";
import { cn, Icon } from "../../ui";
import { shortDate } from "./costasur";

/**
 * Versiones del documento, debajo de él (0091): las anteriores opacas (solo consulta) y la
 * vigente en verde. El plano no se edita: cambia solo con una versión nueva.
 */
export function VersionStrip({
  versions,
  currentId,
  viewingId,
  onOpen,
  add,
}: {
  /** De la más antigua a la más reciente. */
  versions: DocumentVersionView[];
  currentId: string | null;
  viewingId: string;
  onOpen: (versionId: string) => void;
  /** «+ v3»: someter una versión nueva (solo quien tramita). */
  add?: ReactNode;
}) {
  if (versions.length < 2 && !add) return null;
  return (
    <div
      role="group"
      aria-label="Versiones"
      className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-surface p-1 shadow-e1 [scrollbar-width:none]"
    >
      <span className="inline-flex shrink-0 items-center gap-1.5 px-2 text-caption text-muted">
        <Icon name="history" size={16} className="text-subtle" />
        Versiones
      </span>
      {versions.map((version) => {
        const current = version.id === currentId;
        const viewing = version.id === viewingId;
        return (
          <button
            key={version.id}
            type="button"
            aria-pressed={viewing}
            aria-label={`v${version.version_number}, ${current ? "vigente" : "anterior"}`}
            data-tip={current ? "Versión vigente" : "Versión anterior: solo consulta"}
            onClick={() => onOpen(version.id)}
            className={cn(
              "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-label whitespace-nowrap tabular-nums transition-[opacity,background-color]",
              current
                ? cn("bg-accent text-white", viewing ? "opacity-100" : "opacity-85")
                : viewing
                  ? "bg-surface text-ink opacity-100 shadow-e1"
                  : "opacity-45 hover:opacity-80",
            )}
          >
            <b className="font-semibold">v{version.version_number}</b>
            {shortDate(version.created_at).slice(0, 5)}
          </button>
        );
      })}
      {add && (
        <>
          <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />
          {add}
        </>
      )}
    </div>
  );
}

/** Botón «+ v3» de la tira: abre el selector de archivo de la versión nueva. */
export function AddVersionChip({
  next,
  busy,
  progress,
  onPick,
}: {
  next: number;
  busy: boolean;
  progress: number | null;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={busy}
      data-tip={`Someter la v${next} de este plano`}
      aria-label={`Cargar la v${next}`}
      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-control px-2.5 text-label text-accent-strong transition-colors hover:bg-accent-soft disabled:opacity-40"
    >
      <Icon name="upload" size={16} />
      {progress !== null ? `${Math.round(progress * 100)} %` : `v${next}`}
    </button>
  );
}
