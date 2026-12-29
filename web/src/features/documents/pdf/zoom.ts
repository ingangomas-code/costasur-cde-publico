/** Zoom del visor PDF: la lámina entera, ajustada al ancho o un factor manual. */
export type Zoom = { mode: "page" } | { mode: "fit" } | { mode: "manual"; value: number };

export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** Escala mínima de «ajustar al ancho»: una lámina A1 cabe entera en un panel de ~300 px. */
export const MIN_FIT_SCALE = 0.1;

/** Siguiente paso de zoom desde la escala actual (también cuando venía de «ajustar»). */
export function nextZoom(current: number, direction: "in" | "out"): Zoom {
  const epsilon = 0.01;
  const steps = ZOOM_STEPS;
  const value =
    direction === "in"
      ? (steps.find((step) => step > current + epsilon) ?? steps[steps.length - 1]!)
      : ([...steps].reverse().find((step) => step < current - epsilon) ?? steps[0]!);
  return { mode: "manual", value };
}

export function zoomLabel(scale: number): string {
  return `${Math.round(scale * 100)} %`;
}
