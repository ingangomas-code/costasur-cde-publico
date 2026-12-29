import type { AnnotationType } from "@cde/shared";
import { useState } from "react";
import { cn, Icon, IconButton } from "../../../ui";
import { ANNOTATION_TYPES } from "../labels";
import { ZOOM_STEPS, zoomLabel } from "./zoom";

interface PdfToolbarProps {
  page: number;
  numPages: number;
  scale: number;
  fit: boolean;
  openByPage: Map<number, number>;
  onPage: (page: number) => void;
  onZoom: (direction: "in" | "out") => void;
  onFit: () => void;
}

interface ToolProps {
  tool: AnnotationType | null;
  onTool: (tool: AnnotationType | null) => void;
}

/** Paginación y zoom del visor PDF. */
export function PdfToolbar(props: PdfToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-full bg-surface px-1.5 py-1 shadow-e1">
      <Pager {...props} />
      <Zoom {...props} />
    </div>
  );
}

/**
 * Barra flotante del visor de tres columnas: herramientas, página y zoom en una sola píldora
 * sobre la lámina. Solo iconos; el nombre aparece al pasar el puntero.
 */
export function FloatingPdfToolbar({
  canAnnotate,
  tool,
  onTool,
  ...props
}: PdfToolbarProps & ToolProps & { canAnnotate: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex flex-col-reverse items-center gap-2 px-4">
      <div
        data-glass="pane"
        className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-surface p-1 shadow-e2 [scrollbar-width:none]"
      >
        {canAnnotate && <ToolButtons tool={tool} onTool={onTool} />}
        {/* Con una sola página no hace falta paginar. */}
        {props.numPages > 1 && (
          <>
            {canAnnotate && <Separator />}
            <Pager {...props} />
          </>
        )}
        {(canAnnotate || props.numPages > 1) && <Separator />}
        <Zoom {...props} />
      </div>
      {canAnnotate && tool && (
        <p className="rounded-full bg-ink/85 px-3 py-1 text-caption text-white shadow-e1">
          {toolHint(tool)}
        </p>
      )}
    </div>
  );
}

function Separator() {
  return <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;
}

function Pager({ page, numPages, openByPage, onPage }: PdfToolbarProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const open = openByPage.get(page) ?? 0;
  return (
    <div className="flex shrink-0 items-center gap-1 text-label font-normal text-ink-soft">
      <IconButton
        icon="chevron_left"
        label="Página anterior"
        size="sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      />
      <label className="flex items-center gap-1">
        <span className="sr-only">Página</span>
        <input
          inputMode="numeric"
          aria-label="Ir a la página"
          className="h-7 w-9 rounded-control border border-line-strong bg-surface text-center text-label font-normal outline-none focus:border-accent focus:ring-3 focus:ring-accent-line"
          value={typed ?? String(page)}
          onChange={(event) => setTyped(event.target.value.replace(/\D/g, ""))}
          onBlur={() => {
            if (typed) onPage(Number(typed));
            setTyped(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        <span className="text-caption text-muted tabular-nums">/ {numPages || "…"}</span>
      </label>
      <IconButton
        icon="chevron_right"
        label="Página siguiente"
        size="sm"
        disabled={!numPages || page >= numPages}
        onClick={() => onPage(page + 1)}
      />
      {open > 0 && (
        <span
          data-tip={`${open} ${open === 1 ? "anotación abierta" : "anotaciones abiertas"} en esta página`}
          className="ml-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning-soft px-1.5 text-caption font-medium text-warning tabular-nums"
        >
          {open}
        </span>
      )}
    </div>
  );
}

function Zoom({ scale, fit, onZoom, onFit }: PdfToolbarProps) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 text-label font-normal">
      <IconButton
        icon="remove"
        label="Alejar"
        size="sm"
        disabled={scale <= ZOOM_STEPS[0]!}
        onClick={() => onZoom("out")}
      />
      <span className="w-12 text-center text-caption tabular-nums text-muted" aria-live="polite">
        {zoomLabel(scale)}
      </span>
      <IconButton
        icon="add"
        label="Acercar"
        size="sm"
        disabled={scale >= ZOOM_STEPS[ZOOM_STEPS.length - 1]!}
        onClick={() => onZoom("in")}
      />
      <IconButton
        icon="fit_width"
        label="Ajustar al ancho"
        size="sm"
        aria-pressed={fit}
        onClick={onFit}
        className={cn(fit && "bg-accent-soft text-accent-strong hover:bg-accent-soft")}
      />
    </div>
  );
}

const TOOLS = Object.keys(ANNOTATION_TYPES) as AnnotationType[];

function toolHint(tool: AnnotationType) {
  return tool === "rectangle" || tool === "highlight"
    ? "Arrastra sobre la página para marcar el área"
    : "Haz clic en la página para colocarla";
}

/** Botones de las herramientas, solo con icono. Volver a pulsar la activa la suelta. */
function ToolButtons({ tool, onTool }: ToolProps) {
  return (
    <div
      role="toolbar"
      aria-label="Herramientas de anotación"
      className="flex shrink-0 items-center gap-0.5"
    >
      {TOOLS.map((value) => {
        const meta = ANNOTATION_TYPES[value];
        const active = tool === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={active}
            aria-label={meta.label}
            data-tip={meta.label}
            onClick={() => onTool(active ? null : value)}
            className={cn(
              "grid h-7 w-7 place-items-center rounded-control transition-colors pointer-coarse:h-9 pointer-coarse:w-9",
              active ? "bg-ink text-white" : "text-muted hover:bg-canvas-sunken hover:text-ink",
            )}
          >
            <Icon name={meta.icon} size={16} />
          </button>
        );
      })}
    </div>
  );
}

/** Herramientas de anotación (visor clásico): solo iconos y, con una activa, cómo se usa. */
export function AnnotationTools({ tool, onTool }: ToolProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-panel bg-surface px-1.5 py-1 shadow-e1">
      <ToolButtons tool={tool} onTool={onTool} />
      {tool && <span className="ml-auto text-caption text-muted">{toolHint(tool)}.</span>}
    </div>
  );
}
