import type { AnnotationThreadView, AnnotationType, AnnotationVisibility } from "@cde/shared";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSession } from "../../../lib/session";
import { cn, ErrorState } from "../../../ui";
import { useAnnotations, type Annotation } from "../api";
import { isPlaced, openCountByPage, pinNumbers, visibleAnnotations } from "../annotations";
import { ViewerLoading } from "../ViewerLoading";
import { AnnotationComposer } from "./AnnotationComposer";
import { AnnotationList } from "./AnnotationList";
import { AnnotationOverlay, type AnnotationDraft } from "./AnnotationOverlay";
import { AnnotationTools, FloatingPdfToolbar, PdfToolbar } from "./PdfToolbar";
import { renderCapture, usePdfDocument, usePdfPage, useRenderPage } from "./usePdf";
import { MIN_FIT_SCALE, nextZoom, type Zoom } from "./zoom";

interface PdfViewerProps {
  versionId: string;
  url: string;
  canAnnotate: boolean;
  /**
   * «workspace» = visor de tres columnas (0086): la lámina ocupa todo el alto, con la barra
   * flotante encima, y las anotaciones se dibujan en `asideTarget` (la columna derecha; sin él,
   * no se listan). «classic» = lámina y anotaciones lado a lado.
   */
  layout?: "classic" | "workspace";
  asideTarget?: HTMLElement | null;
  /** Acción sobre la propia página (la descarga del visor de tres columnas). */
  pageAction?: ReactNode;
  /**
   * [0091] Visor de tres columnas: los comentarios de todas las versiones del documento. Con
   * ellos, la lámina pinta los de esta versión, debajo va `below` (versiones y comentarios) y en
   * la columna derecha `composer` (escribir y marcar), en vez de la lista clásica.
   */
  threads?: AnnotationThreadView[] | undefined;
  below?: (sheet: SheetContext) => ReactNode;
  composer?: (sheet: SheetContext) => ReactNode;
  /** Versión anterior: la lámina se ve atenuada (solo consulta). */
  dimmed?: boolean;
  /** Se colocó una marca nueva (para abrir la columna donde se escribe). */
  onDraft?: () => void;
}

/** Lo que la lámina comparte con lo de debajo y con el redactor (0091). */
export interface SheetContext {
  versionId: string;
  pageNumber: number;
  selectedId: string | null;
  select: (annotation: { id: string; page_number: number; document_version_id: string }) => void;
  draft: AnnotationDraft | null;
  clearDraft: () => void;
  /** Número de cada marca de esta versión (el mismo que en la lámina). */
  numbers: Map<string, number>;
  /** Captura de la zona marcada (solo marcas de esta versión); null si no se puede. */
  capture: (annotation: Annotation) => Promise<string | null>;
}

/** Zona que enseña la captura: el área marcada con margen, o alrededor del punto. */
function captureArea(annotation: Annotation, width: number, height: number) {
  const x = Number(annotation.x ?? 0);
  const y = Number(annotation.y ?? 0);
  const hasArea = annotation.width != null && annotation.height != null;
  const pad = 12;
  const box = hasArea
    ? {
        x: x - pad,
        y: y - pad,
        width: Number(annotation.width) + pad * 2,
        height: Number(annotation.height) + pad * 2,
      }
    : { x: x - 72, y: y - 60, width: 144, height: 96 };
  // Dentro de la página.
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.min(width, box.x + box.width) - left),
    height: Math.max(1, Math.min(height, box.y + box.height) - top),
  };
}

/** Visor PDF (pdf.js) con páginas, zoom y capa de anotaciones por página. Chunk diferido. */
export default function PdfViewer({
  versionId,
  url,
  canAnnotate,
  layout = "classic",
  asideTarget = null,
  pageAction,
  threads,
  below,
  composer,
  dimmed = false,
  onDraft,
}: PdfViewerProps) {
  const workspace = layout === "workspace";
  const pdf = usePdfDocument(url);
  // Con los hilos del documento (0091) no hace falta pedir los de la versión.
  const annotations = useAnnotations(threads ? undefined : versionId);
  const { profile, hasRole } = useSession();

  const [pageNumber, setPageNumber] = useState(1);
  const [zoom, setZoom] = useState<Zoom>({ mode: workspace ? "page" : "fit" });
  const [tool, setTool] = useState<AnnotationType | null>(null);
  const [visibility, setVisibility] = useState<AnnotationVisibility>("internal");
  const [draft, setDraft] = useState<AnnotationDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const { page, baseWidth, baseHeight } = usePdfPage(pdf.doc, pageNumber);
  const [setContainer, containerWidth, containerHeight] = useContentSize();
  // Láminas A1/A0 (≈ 2600 pt de ancho) necesitan bajar del 25 % para caber completas al ancho.
  const fitScale = baseWidth ? Math.max(MIN_FIT_SCALE, containerWidth / baseWidth) : 1;
  // Al abrir, la lámina se ve entera (ADR 0023); «Ajustar al ancho» la lleva al ancho del visor.
  const pageScale =
    baseHeight && containerHeight
      ? Math.max(
          MIN_FIT_SCALE,
          Math.min(fitScale, (containerHeight - (below ? 44 : 0)) / baseHeight),
        )
      : fitScale;
  const scale = zoom.mode === "page" ? pageScale : zoom.mode === "fit" ? fitScale : zoom.value;
  const { canvasRef, rendering } = useRenderPage(page, scale);

  const numPages = pdf.doc?.numPages ?? 0;
  const all = threads
    ? threads.filter((item) => item.document_version_id === versionId)
    : (annotations.data ?? []);
  // Un comentario general no tiene posición: no se pinta en la lámina.
  const onPage = visibleAnnotations(all, { page: pageNumber }).filter(
    (item) => !threads || isPlaced(item),
  );
  const numbers = threads ? pinNumbers(threads, versionId) : undefined;
  const isAdmin = hasRole("admin_general");

  function goTo(next: number) {
    setPageNumber(Math.min(Math.max(1, next), numPages || 1));
    setDraft(null);
  }

  function selectFromList(annotation: Pick<Annotation, "id" | "page_number">) {
    setSelectedId(annotation.id);
    if (annotation.page_number !== pageNumber) goTo(annotation.page_number);
  }

  function placeDraft(next: AnnotationDraft) {
    setDraft(next);
    onDraft?.();
  }

  const sheetContext: SheetContext = {
    versionId,
    pageNumber,
    selectedId,
    select: (annotation) => {
      if (annotation.document_version_id === versionId) selectFromList(annotation);
      else setSelectedId(annotation.id);
    },
    draft,
    clearDraft: () => setDraft(null),
    numbers: numbers ?? new Map(),
    capture: async (annotation) => {
      if (!pdf.doc || annotation.document_version_id !== versionId) return null;
      try {
        const page = await pdf.doc.getPage(annotation.page_number);
        const base = page.getViewport({ scale: 1 });
        return await renderCapture(
          pdf.doc,
          annotation.page_number,
          captureArea(annotation, base.width, base.height),
        );
      } catch {
        return null;
      }
    },
  };

  if (pdf.status === "error") {
    return <ErrorState compact title="No fue posible abrir el PDF" error={new Error(pdf.error)} />;
  }

  const toolbarProps = {
    page: pageNumber,
    numPages,
    scale,
    fit: zoom.mode === "fit",
    openByPage: openCountByPage(all),
    onPage: goTo,
    onZoom: (direction: "in" | "out") => setZoom(nextZoom(scale, direction)),
    onFit: () => setZoom({ mode: "fit" }),
  };
  const chooseTool = (next: AnnotationType | null) => {
    setTool(next);
    setDraft(null);
  };

  const sheet = (
    <div className={cn("flex min-w-0 flex-col gap-2", workspace && "relative h-full min-h-0")}>
      {workspace ? (
        <FloatingPdfToolbar
          {...toolbarProps}
          canAnnotate={canAnnotate}
          tool={tool}
          onTool={chooseTool}
        />
      ) : (
        <PdfToolbar {...toolbarProps} />
      )}
      {!workspace && canAnnotate && <AnnotationTools tool={tool} onTool={chooseTool} />}
      <div
        ref={setContainer}
        tabIndex={0}
        role="group"
        data-viewer-scroll
        aria-label="Lámina (desplázate con las flechas)"
        className={cn(
          "overflow-auto focus-visible:ring-3 focus-visible:ring-accent-line focus-visible:outline-none",
          workspace
            ? "min-h-0 flex-1 px-5 pt-5 pb-20 focus-visible:ring-inset"
            : "canvas-dots max-h-[78dvh] rounded-panel p-4",
        )}
      >
        {pdf.status === "loading" || !page ? (
          <ViewerLoading label="Cargando PDF…" />
        ) : (
          <>
            <div
              className="group/doc relative mx-auto bg-surface shadow-e1"
              style={{ width: baseWidth * scale, height: baseHeight * scale }}
            >
              <canvas
                ref={canvasRef}
                aria-label={`Página ${pageNumber} de ${numPages}`}
                role="img"
                className={cn(dimmed && "opacity-50")}
              />
              <AnnotationOverlay
                annotations={onPage}
                scale={scale}
                width={baseWidth * scale}
                height={baseHeight * scale}
                tool={canAnnotate ? tool : null}
                draft={draft}
                selectedId={selectedId}
                onDraft={placeDraft}
                onSelect={setSelectedId}
                numbers={numbers}
              />
              {rendering && (
                <span className="absolute top-2 left-2 rounded-full bg-ink/70 px-2 py-0.5 text-caption text-white">
                  Renderizando…
                </span>
              )}
              {pageAction}
            </div>
            {below && (
              // Debajo de la lámina, con su ancho (sin pasar de una columna cómoda de leer).
              <div
                className="mx-auto mt-3 flex flex-col items-center gap-3"
                style={{ width: Math.min(baseWidth * scale, 560), maxWidth: "100%" }}
              >
                {below(sheetContext)}
              </div>
            )}
          </>
        )}
      </div>
      {!workspace && (
        <p className="text-caption text-muted">
          Las anotaciones son una capa aparte ligada a esta versión, página y autor; el archivo
          original no se modifica.
        </p>
      )}
    </div>
  );

  const aside = (
    <aside className="flex flex-col gap-3" aria-label="Anotaciones del documento">
      {draft && canAnnotate && (
        <AnnotationComposer
          key={`${draft.type}:${draft.rect.x}:${draft.rect.y}`}
          versionId={versionId}
          pageNumber={pageNumber}
          draft={draft}
          visibility={visibility}
          onVisibilityChange={setVisibility}
          onCancel={() => setDraft(null)}
          onSaved={(id) => {
            setDraft(null);
            setSelectedId(id);
          }}
        />
      )}
      {annotations.isError ? (
        <ErrorState compact error={annotations.error} onRetry={() => annotations.refetch()} />
      ) : (
        <AnnotationList
          versionId={versionId}
          annotations={all}
          page={pageNumber}
          selectedId={selectedId}
          canEdit={(annotation) => canAnnotate && (isAdmin || annotation.author_id === profile?.id)}
          onSelect={selectFromList}
        />
      )}
    </aside>
  );

  // Visor de tres columnas: la lámina aquí y, en la columna derecha, el redactor (0091) o la
  // lista clásica de anotaciones.
  if (workspace) {
    return (
      <>
        {sheet}
        {asideTarget && createPortal(composer ? composer(sheetContext) : aside, asideTarget)}
      </>
    );
  }

  // Columnas según el ancho DEL VISOR (consulta de contenedor), no de la ventana: dentro de una
  // ficha con columnas, a 1024 px el visor quedaba en ~60 px de ancho.
  return (
    <div className="@container">
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_300px]">
        {sheet}
        {aside}
      </div>
    </div>
  );
}

/** Ancho y alto útiles (sin relleno) del contenedor, para ajustar la página al espacio que hay. */
function useContentSize() {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, size.width, size.height] as const;
}
