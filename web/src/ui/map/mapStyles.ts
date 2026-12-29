/*
 * Mapas base del CDE y capa de contexto de Casa de Campo (MapLibre GL).
 *
 * - Satélite: MapTiler si existe VITE_MAPTILER_KEY; si no, Esri World Imagery (uso de
 *   demostración con atribución; para producción, usar la clave de MapTiler).
 * - Mapa: OpenFreeMap "liberty" (vectorial, datos de OpenStreetMap, sin clave).
 * - Contexto: web/public/geo/casa-de-campo.geojson (golf, aeropuerto, playa, resort, marina,
 *   Altos de Chavón), generado desde OSM con scripts/geo/build-casa-de-campo.mjs.
 */
import type { StyleSpecification } from "maplibre-gl";

export type BaseMap = "satelite" | "mapa";

/** Encuadre inicial: Casa de Campo completo (resort, golf, marina, Altos de Chavón, aeropuerto). */
export const CASA_DE_CAMPO_BOUNDS: [[number, number], [number, number]] = [
  [-68.952, 18.394],
  [-68.882, 18.46],
];

const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const LABEL_FONT_BOLD = ["Noto Sans Bold"];

const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY as string | undefined;

function satelliteSource() {
  if (MAPTILER_KEY) {
    return {
      tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`],
      tileSize: 512,
      maxzoom: 20,
      attribution:
        '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noreferrer">© MapTiler</a>',
    };
  }
  return {
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    ],
    tileSize: 256,
    maxzoom: 19,
    attribution: "Imágenes © Esri, Maxar, Earthstar Geographics",
  };
}

/** Estilo satélite (ráster) con glifos para las etiquetas de la capa de contexto. */
export function satelliteStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: { satelite: { type: "raster", ...satelliteSource() } },
    layers: [{ id: "satelite", type: "raster", source: "satelite" }],
  };
}

export const VECTOR_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export function baseStyle(base: BaseMap): StyleSpecification | string {
  return base === "satelite" ? satelliteStyle() : VECTOR_STYLE_URL;
}

export const CONTEXT_URL = "/geo/casa-de-campo.geojson";
/** Sectores de la Guía de áreas: área ocupada por sus propiedades (db/scripts/generate-casa-de-campo.mjs). */
export const SECTORS_URL = "/geo/sectores-casa-de-campo.geojson";
/** Las propiedades se ubican sobre edificaciones de Google Open Buildings v3 (CC BY 4.0). */
export const OPEN_BUILDINGS_ATTRIBUTION =
  'Edificaciones: <a href="https://sites.research.google/open-buildings/" target="_blank" rel="noreferrer">Google Open Buildings</a> (CC BY 4.0)';
export const SECTOR_COLORS = { lot: "#38bdf8", villaPoint: "#f59e0b" } as const;
export const CONTEXT_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© colaboradores de OpenStreetMap</a>';

/** Colores de la capa de contexto (marca Costasur; legibles sobre satélite y sobre mapa). */
export const CONTEXT_COLORS = {
  golf: "#4fb06d",
  airport: "#94a3b8",
  beach: "#f5d38a",
  resort: "#0189d3",
  label: "#ffffff",
  labelHalo: "#0f172a",
} as const;
