import type { AnnotationType } from "@cde/shared";
import { useRef, useState, type PointerEvent } from "react";
import { cn, Icon } from "../../../ui";
import type { Annotation } from "../api";
import {
  annotationBox,
  isAreaTool,
  rectBetween,
  toPdfPoint,
  type PdfPoint,
  type PdfRect,
} from "../annotations";
import { ANNOTATION_TYPES } from "../labels";

export interface AnnotationDraft {
  type: AnnotationType;
  rect: PdfRect | PdfPoint;
}

interface AnnotationOverlayProps {
  annotations: Annotation[];
  scale: number;
  width: number;
  height: number;
  /** Herramienta activa; `null` = solo lectura (los clics seleccionan). */
  tool: AnnotationType | null;
  draft: AnnotationDraft | null;
  selectedId: string | null;
  onDraft: (draft: AnnotationDraft) => void;
  onSelect: (id: string) => void;
  /** Número de cada marca (visor de tres columnas): el mismo que en su comentario. */
  numbers?: Map<string, number>;
}

// Pines en forma de gota (ADR 0020): el color identifica el tipo y el icono lo confirma.
const POINT_STYLE: Record<string, string> = {
  marker: "bg-danger",
  note: "bg-warning-strong",
  comment: "bg-ink",
};

/** Capa sobre el lienzo: pinta las anotaciones de la página y captura las nuevas. */
export function AnnotationOverlay({
  annotations,
  scale,
  width,
  height,
  tool,
  draft,
  selectedId,
  onDraft,
  onSelect,
  numbers,
}: AnnotationOverlayProps) {
  const layer = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ start: PdfPoint; end: PdfPoint } | null>(null);

  function point(event: PointerEvent) {
    const rect = layer.current?.getBoundingClientRect();
    return rect ? toPdfPoint(event, rect, scale) : { x: 0, y: 0 };
  }

  function handleDown(event: PointerEvent<HTMLDivElement>) {
    if (!tool || event.button !== 0) return;
    event.preventDefault();
    const start = point(event);
    if (isAreaTool(tool)) {
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDrag({ start, end: start });
    } else {
      onDraft({ type: tool, rect: start });
    }
  }

  function handleMove(event: PointerEvent<HTMLDivElement>) {
    if (drag) setDrag({ ...drag, end: point(event) });
  }

  function handleUp(event: PointerEvent<HTMLDivElement>) {
    if (!drag || !tool) return;
    onDraft({ type: tool, rect: rectBetween(drag.start, point(event)) });
    setDrag(null);
  }

  const preview: AnnotationDraft | null =
    drag && tool ? { type: tool, rect: rectBetween(drag.start, drag.end) } : draft;

  return (
    <div
      ref={layer}
      data-testid="annotation-layer"
      className={cn("absolute inset-0 touch-none", tool && "cursor-crosshair")}
      style={{ width, height }}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
    >
      {annotations.map((annotation) => (
        <AnnotationMark
          key={annotation.id}
          annotation={annotation}
          scale={scale}
          selected={annotation.id === selectedId}
          interactive={!tool}
          number={numbers?.get(annotation.id)}
          onSelect={() => onSelect(annotation.id)}
        />
      ))}
      {preview && <DraftMark draft={preview} scale={scale} />}
    </div>
  );
}

function AnnotationMark({
  annotation,
  scale,
  selected,
  interactive,
  number,
  onSelect,
}: {
  annotation: Annotation;
  scale: number;
  selected: boolean;
  interactive: boolean;
  number?: number | undefined;
  onSelect: () => void;
}) {
  const box = annotationBox(annotation, scale);
  const meta = ANNOTATION_TYPES[annotation.annotation_type];
  const resolved = annotation.status !== "open";
  const label = `${meta.label}${annotation.content ? `: ${annotation.content}` : ""}`;

  if (box.isPoint) {
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        disabled={!interactive}
        onClick={onSelect}
        className={cn(
          "absolute grid h-7 w-7 -translate-x-1/2 -translate-y-[calc(100%+4px)] place-items-center",
          "rounded-full rounded-bl-none -rotate-45 text-white shadow-e1 ring-2 ring-surface transition-transform",
          POINT_STYLE[annotation.annotation_type] ?? "bg-ink",
          resolved && "opacity-45",
          selected && "scale-125",
          !interactive && "pointer-events-none",
        )}
        style={{ left: box.left, top: box.top }}
      >
        <Icon name={meta.icon} size={15} className="rotate-45" />
        {number !== undefined && <PinNumber value={number} className="rotate-45" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={!interactive}
      onClick={onSelect}
      className={cn(
        "absolute rounded-sm",
        annotation.annotation_type === "highlight"
          ? "bg-warning-strong/25 mix-blend-multiply"
          : "border-2 border-danger bg-danger/5",
        resolved && "opacity-45",
        selected && "ring-2 ring-accent ring-offset-1",
        !interactive && "pointer-events-none",
      )}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
    >
      {number !== undefined && <PinNumber value={number} />}
    </button>
  );
}

/** Número de la marca en su esquina (el mismo que en la lista de comentarios). */
function PinNumber({ value, className }: { value: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute -top-2 -right-2 h-4 min-w-4 rounded-full bg-surface px-1 text-center text-caption leading-4 font-bold text-ink shadow-e1",
        className,
      )}
    >
      {value}
    </span>
  );
}

function DraftMark({ draft, scale }: { draft: AnnotationDraft; scale: number }) {
  const rect = draft.rect;
  if (!("width" in rect)) {
    return (
      <span
        className="pointer-events-none absolute grid h-7 w-7 -translate-x-1/2 -translate-y-[calc(100%+4px)] -rotate-45 place-items-center rounded-full rounded-bl-none bg-accent text-white shadow-e1 ring-2 ring-surface"
        style={{ left: rect.x * scale, top: rect.y * scale }}
      >
        <Icon name={ANNOTATION_TYPES[draft.type].icon} size={15} className="rotate-45" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "pointer-events-none absolute rounded-sm border-2 border-dashed border-accent",
        draft.type === "highlight" ? "bg-warning-strong/25" : "bg-accent/5",
      )}
      style={{
        left: rect.x * scale,
        top: rect.y * scale,
        width: rect.width * scale,
        height: rect.height * scale,
      }}
    />
  );
}
