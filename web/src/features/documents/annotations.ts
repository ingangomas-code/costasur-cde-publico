/*
 * Geometría y filtros de anotaciones. Las coordenadas se guardan en unidades de página PDF a
 * escala 1 (puntos, 1/72"), con origen arriba a la izquierda: así no dependen del zoom ni de la
 * pantalla, y coinciden con las anotaciones del seed demo.
 */
import type { AnnotationType, AnnotationView } from "@cde/shared";

export interface PdfPoint {
  x: number;
  y: number;
}

export interface PdfRect extends PdfPoint {
  width: number;
  height: number;
}

/** Herramientas que se dibujan arrastrando (área); el resto se coloca con un clic. */
export function isAreaTool(type: AnnotationType): boolean {
  return type === "rectangle" || type === "highlight";
}

/** Comentario y nota necesitan texto; resaltado, rectángulo y marcador pueden ir sin él. */
export function annotationNeedsContent(type: AnnotationType): boolean {
  return type === "comment" || type === "note";
}

/** Tamaño por defecto de un área creada con un clic sin arrastrar. */
export const DEFAULT_AREA = { width: 120, height: 40 };
const MIN_DRAG = 4;

/** Punto del puntero (cliente) → unidades PDF, dentro de los límites de la página. */
export function toPdfPoint(
  client: { clientX: number; clientY: number },
  rect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  scale: number,
): PdfPoint {
  const x = Math.min(Math.max(client.clientX - rect.left, 0), rect.width) / scale;
  const y = Math.min(Math.max(client.clientY - rect.top, 0), rect.height) / scale;
  return { x: round(x), y: round(y) };
}

/** Rectángulo entre dos esquinas; si apenas se arrastró, uno por defecto desde el inicio. */
export function rectBetween(start: PdfPoint, end: PdfPoint): PdfRect {
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  if (width < MIN_DRAG && height < MIN_DRAG) return { ...start, ...DEFAULT_AREA };
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: round(width),
    height: round(height),
  };
}

/** Caja en píxeles CSS para pintar una anotación a una escala dada. */
export function annotationBox(
  annotation: Pick<AnnotationView, "x" | "y" | "width" | "height" | "annotation_type">,
  scale: number,
) {
  const x = Number(annotation.x ?? 0) * scale;
  const y = Number(annotation.y ?? 0) * scale;
  const hasArea = annotation.width != null && annotation.height != null;
  if (!hasArea || !isAreaTool(annotation.annotation_type)) {
    return { left: x, top: y, width: 0, height: 0, isPoint: true };
  }
  return {
    left: x,
    top: y,
    width: Number(annotation.width) * scale,
    height: Number(annotation.height) * scale,
    isPoint: false,
  };
}

/** Anotaciones visibles en la lista: por página y, salvo que se pidan, sin las archivadas. */
export function visibleAnnotations<T extends Pick<AnnotationView, "page_number" | "status">>(
  annotations: T[],
  options: { page?: number; showArchived?: boolean } = {},
): T[] {
  return annotations.filter(
    (item) =>
      (options.page === undefined || item.page_number === options.page) &&
      (options.showArchived || item.status !== "archived"),
  );
}

/** Tiene posición en la lámina (un comentario general no la tiene: va solo en la lista). */
export function isPlaced(annotation: Pick<AnnotationView, "x" | "y">): boolean {
  return annotation.x != null && annotation.y != null;
}

/**
 * Número de cada marca de una versión (1, 2, 3…) por orden de creación: el mismo en el pin de la
 * lámina y en su comentario de la lista.
 */
export function pinNumbers(
  annotations: Pick<AnnotationView, "id" | "x" | "y" | "created_at" | "document_version_id">[],
  versionId: string,
): Map<string, number> {
  const placed = annotations
    .filter((item) => item.document_version_id === versionId && isPlaced(item))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return new Map(placed.map((item, index) => [item.id, index + 1]));
}

/** Número de anotaciones abiertas por página (para la paginación). */
export function openCountByPage(annotations: Pick<AnnotationView, "page_number" | "status">[]) {
  const counts = new Map<number, number>();
  for (const item of annotations) {
    if (item.status === "open")
      counts.set(item.page_number, (counts.get(item.page_number) ?? 0) + 1);
  }
  return counts;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
