/*
 * Punto único de entrada a pdf.js. Este módulo solo se carga con el visor PDF (chunk diferido).
 * El worker se sirve desde el propio CDE (asset de Vite), nunca desde un CDN.
 */
import { getDocument, GlobalWorkerOptions, PDFWorker } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

let sharedWorker: PDFWorker | null = null;

/** Un solo worker para todos los PDF que se abran: cambiar de versión o de documento no lo recrea. */
export function openPdf(url: string) {
  sharedWorker ??= new PDFWorker();
  return getDocument({
    url,
    withCredentials: true,
    worker: sharedWorker,
    // Fuentes estándar servidas por el CDE (vite.config.ts): sin ellas, los PDF con Helvetica
    // sin incrustar llenan la consola de avisos y se dibujan con una fuente sustituta.
    standardFontDataUrl: "/pdfjs/standard_fonts/",
  });
}
export type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from "pdfjs-dist";
