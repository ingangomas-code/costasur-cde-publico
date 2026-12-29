import { useEffect, useRef, useState } from "react";
import { openPdf, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "./pdfjs";

type LoadState =
  | { status: "loading"; doc: null; error: null }
  | { status: "ready"; doc: PDFDocumentProxy; error: null }
  | { status: "error"; doc: null; error: string };

const LOADING: LoadState = { status: "loading", doc: null, error: null };

/** Abre el PDF por URL (con cookie de sesión; pdf.js pide rangos si la API los admite). */
export function usePdfDocument(url: string): LoadState {
  // El estado recuerda a qué URL corresponde: al cambiar de URL se ve «cargando» sin setState extra.
  const [state, setState] = useState<{ url: string; value: LoadState } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const task = openPdf(url);
    task.promise.then(
      (doc) => {
        if (!cancelled) setState({ url, value: { status: "ready", doc, error: null } });
      },
      (reason: unknown) => {
        if (cancelled) return;
        const status = (reason as { status?: number })?.status;
        const message =
          status === 404 || status === 403
            ? "El archivo no está disponible para tu usuario."
            : "No fue posible abrir el PDF. Descárgalo para consultarlo.";
        setState({ url, value: { status: "error", doc: null, error: message } });
      },
    );
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [url]);

  return state?.url === url ? state.value : LOADING;
}

/** Página `pageNumber` del documento y su tamaño a escala 1 (unidades PDF). */
export function usePdfPage(doc: PDFDocumentProxy | null, pageNumber: number) {
  const [page, setPage] = useState<PDFPageProxy | null>(null);

  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    doc.getPage(pageNumber).then(
      (next) => {
        if (!cancelled) setPage(next);
      },
      () => {
        if (!cancelled) setPage(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber]);

  const base = page?.getViewport({ scale: 1 });
  return { page, baseWidth: base?.width ?? 0, baseHeight: base?.height ?? 0 };
}

/** Pinta la página en el lienzo a la escala dada, con nitidez en pantallas de alta densidad. */
export function useRenderPage(page: PDFPageProxy | null, scale: number) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!page || !canvas || scale <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    const viewport = page.getViewport({ scale: scale * ratio });
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
    canvas.style.height = `${Math.floor(viewport.height / ratio)}px`;

    let task: RenderTask | null = page.render({ canvas, viewport });
    setRendering(true);
    task.promise
      // Cancelar al cambiar de página o de zoom es normal (RenderingCancelledException); si
      // falla de verdad, el lienzo queda en blanco y el archivo sigue disponible para descarga.
      .catch(() => undefined)
      .finally(() => {
        task = null;
        setRendering(false);
      });
    return () => task?.cancel();
  }, [page, scale]);

  return { canvasRef, rendering };
}

/** Zona de la página (unidades PDF) que muestra la captura de una marca. */
export interface CaptureArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Captura de una zona de la página (0091): la pinta aparte y la devuelve como imagen. Como una
 * versión nunca cambia, la captura de una marca siempre es la misma y no hace falta guardarla.
 */
export async function renderCapture(
  doc: PDFDocumentProxy,
  pageNumber: number,
  area: CaptureArea,
  outputWidth = 240,
): Promise<string | null> {
  if (typeof document === "undefined" || area.width <= 0 || area.height <= 0) return null;
  const page = await doc.getPage(pageNumber);
  const scale = outputWidth / area.width;
  const viewport = page.getViewport({
    scale,
    offsetX: -area.x * scale,
    offsetY: -area.y * scale,
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(area.width * scale);
  canvas.height = Math.ceil(area.height * scale);
  await page.render({ canvas, viewport }).promise;
  return canvas.toDataURL("image/png");
}
