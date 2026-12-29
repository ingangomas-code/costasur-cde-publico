import { describe, expect, it } from "vitest";
import { center, fitZoom, osmLink, project, toLatLon, toViewport, visibleTiles } from "./mapMath";

const points = [
  { lat: 18.54021, lon: -68.36541 },
  { lat: 18.53382, lon: -68.35472 },
  { lat: 18.5484, lon: -68.35598 },
];

describe("mapa de teselas", () => {
  it("proyecta el origen al centro del mundo", () => {
    expect(project({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
    expect(project({ lat: 0, lon: 180 }, 1).x).toBe(512);
  });

  it("encaja todos los activos con margen y coloca el centro en el medio del visor", () => {
    const zoom = fitZoom(points, 800, 400);
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThanOrEqual(17);
    const middle = center(points);
    expect(middle).not.toBeNull();
    for (const point of points) {
      const { x, y } = toViewport(point, middle!, zoom, 800, 400);
      expect(x).toBeGreaterThanOrEqual(48 - 0.5);
      expect(x).toBeLessThanOrEqual(800 - 48 + 0.5);
      expect(y).toBeGreaterThanOrEqual(48 - 0.5);
      expect(y).toBeLessThanOrEqual(400 - 48 + 0.5);
    }
    expect(toViewport(middle!, middle!, zoom, 800, 400)).toEqual({ x: 400, y: 200 });
    // Un zoom más ya no cabe.
    expect(fitZoom(points, 800, 400, 48, zoom + 1)).toBe(zoom);
  });

  it("cubre el visor con teselas de OpenStreetMap", () => {
    const tiles = visibleTiles(center(points)!, 15, 800, 400);
    expect(tiles.length).toBeGreaterThanOrEqual(8);
    expect(tiles[0]?.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/15\/\d+\/\d+\.png$/);
    expect(Math.min(...tiles.map((tile) => tile.left))).toBeLessThanOrEqual(0);
    expect(Math.max(...tiles.map((tile) => tile.left + 256))).toBeGreaterThanOrEqual(800);
  });

  it("lee coordenadas numeric de la API y descarta las inválidas", () => {
    expect(toLatLon("18.5402100", "-68.3654100")).toEqual({ lat: 18.54021, lon: -68.36541 });
    expect(toLatLon(null, "-68.3")).toBeNull();
    expect(toLatLon("abc", "1")).toBeNull();
    expect(toLatLon("95", "1")).toBeNull();
    expect(osmLink({ lat: 18.54021, lon: -68.36541 })).toContain("mlat=18.540210");
  });
});
