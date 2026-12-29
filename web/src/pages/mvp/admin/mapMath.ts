/*
 * Matemática mínima de un mapa de teselas (Web Mercator, teselas de 256 px como las de
 * OpenStreetMap). Permite pintar las teselas y colocar marcadores exactos sin librerías.
 */

export const TILE_SIZE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Píxel global (a un zoom dado) de una coordenada. */
export function project({ lat, lon }: LatLon, zoom: number): Point {
  const scale = TILE_SIZE * 2 ** zoom;
  const clamped = Math.max(Math.min(lat, 85.05112878), -85.05112878);
  const sin = Math.sin((clamped * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

export function bounds(points: readonly LatLon[]): { min: LatLon; max: LatLon } | null {
  if (!points.length) return null;
  return {
    min: {
      lat: Math.min(...points.map((p) => p.lat)),
      lon: Math.min(...points.map((p) => p.lon)),
    },
    max: {
      lat: Math.max(...points.map((p) => p.lat)),
      lon: Math.max(...points.map((p) => p.lon)),
    },
  };
}

export function center(points: readonly LatLon[]): LatLon | null {
  const box = bounds(points);
  if (!box) return null;
  return { lat: (box.min.lat + box.max.lat) / 2, lon: (box.min.lon + box.max.lon) / 2 };
}

/** Mayor zoom en el que todos los puntos caben en width × height con un margen. */
export function fitZoom(
  points: readonly LatLon[],
  width: number,
  height: number,
  padding = 48,
  maxZoom = 17,
): number {
  const box = bounds(points);
  if (!box || width <= 0 || height <= 0) return 14;
  for (let zoom = maxZoom; zoom > MIN_ZOOM; zoom--) {
    const a = project({ lat: box.max.lat, lon: box.min.lon }, zoom);
    const b = project({ lat: box.min.lat, lon: box.max.lon }, zoom);
    if (b.x - a.x <= width - 2 * padding && b.y - a.y <= height - 2 * padding) return zoom;
  }
  return MIN_ZOOM;
}

export interface Tile {
  key: string;
  url: string;
  left: number;
  top: number;
}

/** Teselas que cubren el visor centrado en `at`. */
export function visibleTiles(at: LatLon, zoom: number, width: number, height: number): Tile[] {
  const middle = project(at, zoom);
  const originX = middle.x - width / 2;
  const originY = middle.y - height / 2;
  const count = 2 ** zoom;
  const tiles: Tile[] = [];
  const firstX = Math.floor(originX / TILE_SIZE);
  const lastX = Math.floor((originX + width) / TILE_SIZE);
  const firstY = Math.max(0, Math.floor(originY / TILE_SIZE));
  const lastY = Math.min(count - 1, Math.floor((originY + height) / TILE_SIZE));
  for (let ty = firstY; ty <= lastY; ty++) {
    for (let tx = firstX; tx <= lastX; tx++) {
      const wrapped = ((tx % count) + count) % count;
      tiles.push({
        key: `${zoom}/${tx}/${ty}`,
        url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${ty}.png`,
        left: tx * TILE_SIZE - originX,
        top: ty * TILE_SIZE - originY,
      });
    }
  }
  return tiles;
}

/** Posición en el visor (px desde la esquina superior izquierda) de una coordenada. */
export function toViewport(
  point: LatLon,
  at: LatLon,
  zoom: number,
  width: number,
  height: number,
): Point {
  const middle = project(at, zoom);
  const target = project(point, zoom);
  return { x: target.x - middle.x + width / 2, y: target.y - middle.y + height / 2 };
}

/** Coordenada numérica de un activo (la API envía numeric como string); null si falta. */
export function toLatLon(latitude: unknown, longitude: unknown): LatLon | null {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined)
    return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/** Enlace a OpenStreetMap con marcador en la coordenada. */
export function osmLink({ lat, lon }: LatLon, zoom = 17): string {
  const la = lat.toFixed(6);
  const lo = lon.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=${zoom}/${la}/${lo}`;
}
