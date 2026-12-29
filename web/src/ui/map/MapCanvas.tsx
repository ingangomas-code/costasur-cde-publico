import "maplibre-gl/dist/maplibre-gl.css";
import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  ScaleControl,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useRef, useState } from "react";
import { cn } from "../cn";
import {
  baseStyle,
  CASA_DE_CAMPO_BOUNDS,
  CONTEXT_ATTRIBUTION,
  CONTEXT_COLORS,
  CONTEXT_URL,
  LABEL_FONT_BOLD,
  OPEN_BUILDINGS_ATTRIBUTION,
  SECTOR_COLORS,
  SECTORS_URL,
  type BaseMap,
} from "./mapStyles";
import type { CasaDeCampoMapProps } from "./types";

// El worker de MapLibre se sirve desde el propio origen (CSP: worker-src 'self' blob:).
setWorkerUrl(workerUrl);

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/** Capa de contexto de Casa de Campo: golf, aeropuerto, playa, resort y lugares con nombre. */
function addContextLayers(map: MapLibreMap) {
  if (map.getSource("contexto")) return;
  map.addSource("contexto", {
    type: "geojson",
    data: CONTEXT_URL,
    attribution: CONTEXT_ATTRIBUTION,
  });
  const fill = (id: string, kind: string, color: string, opacity: number) =>
    map.addLayer({
      id,
      type: "fill",
      source: "contexto",
      filter: ["==", ["get", "kind"], kind],
      paint: { "fill-color": color, "fill-opacity": opacity },
    });
  fill("ctx-golf", "golf", CONTEXT_COLORS.golf, 0.28);
  fill("ctx-airport", "airport", CONTEXT_COLORS.airport, 0.3);
  fill("ctx-beach", "beach", CONTEXT_COLORS.beach, 0.55);
  map.addLayer({
    id: "ctx-outline",
    type: "line",
    source: "contexto",
    filter: ["==", ["geometry-type"], "Polygon"],
    paint: {
      "line-color": [
        "match",
        ["get", "kind"],
        "golf",
        CONTEXT_COLORS.golf,
        "resort",
        CONTEXT_COLORS.resort,
        "#ffffff",
      ],
      "line-width": 1.5,
      "line-opacity": 0.9,
    },
  });
  map.addLayer({
    id: "ctx-labels",
    type: "symbol",
    source: "contexto",
    layout: {
      "text-field": ["get", "name"],
      "text-font": LABEL_FONT_BOLD,
      "text-size": ["match", ["get", "kind"], ["golf", "airport", "landmark"], 13, 11],
      "text-max-width": 9,
      "text-allow-overlap": false,
      "symbol-placement": "point",
    },
    paint: {
      "text-color": CONTEXT_COLORS.label,
      "text-halo-color": CONTEXT_COLORS.labelHalo,
      "text-halo-width": 1.6,
    },
  });
}

/**
 * Sectores de la Guía de áreas: solo su nombre, en el centro de sus propiedades. No se dibujan
 * límites (no hay límites oficiales). Los sectores de puntos de villa, en dorado.
 */
function addSectorLayers(map: MapLibreMap) {
  if (map.getSource("sectores")) return;
  map.addSource("sectores", {
    type: "geojson",
    data: SECTORS_URL,
    attribution: OPEN_BUILDINGS_ATTRIBUTION,
  });
  map.addLayer({
    id: "sector-labels",
    type: "symbol",
    source: "sectores",
    minzoom: 13.5,
    layout: {
      "text-field": ["get", "name"],
      "text-font": LABEL_FONT_BOLD,
      "text-size": 12,
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": [
        "case",
        ["get", "is_villa_point"],
        SECTOR_COLORS.villaPoint,
        CONTEXT_COLORS.label,
      ] as unknown as string,
      "text-halo-color": CONTEXT_COLORS.labelHalo,
      "text-halo-width": 1.4,
    },
  });
}

/** Con muchos activos (el CDE poblado tiene ~775) se pintan como capa del mapa, no como botones. */
const DENSE_MARKERS = 150;

/** Color de cada clase de tono de marcador (mismos tokens que index.css). */
const TONE_HEX: Record<string, string> = {
  "bg-brand-blue": "#0189d3",
  "bg-warning-strong": "#d97706",
  "bg-danger": "#b91c1c",
  "bg-success": "#166534",
  "bg-neutral": "#475569",
};

function markersGeoJSON(markers: CasaDeCampoMapProps["markers"]) {
  return {
    type: "FeatureCollection" as const,
    features: markers.map((m) => ({
      type: "Feature" as const,
      properties: {
        id: m.id,
        label: m.label,
        color: TONE_HEX[m.toneClass] ?? TONE_HEX["bg-neutral"],
      },
      geometry: { type: "Point" as const, coordinates: [m.position.lon, m.position.lat] },
    })),
  };
}

/**
 * Propiedades como capa de círculos que crecen con el zoom: deja ver los sectores y no satura
 * el DOM. La selección accesible se hace desde la lista lateral de la pantalla.
 */
function addPropertyLayers(map: MapLibreMap, markers: CasaDeCampoMapProps["markers"]) {
  const data = markersGeoJSON(markers);
  const source = map.getSource("propiedades") as GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource("propiedades", { type: "geojson", data });
  const radius = ["interpolate", ["linear"], ["zoom"], 12, 2.5, 15, 5, 18, 9];
  map.addLayer({
    id: "prop-circles",
    type: "circle",
    source: "propiedades",
    paint: {
      "circle-radius": radius as unknown as number,
      "circle-color": ["get", "color"] as unknown as string,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1,
    },
  });
  map.addLayer({
    id: "prop-selected",
    type: "circle",
    source: "propiedades",
    filter: ["==", ["get", "id"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 6, 18, 14] as unknown as number,
      "circle-color": ["get", "color"] as unknown as string,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 3,
    },
  });
}

/** Instancia real de MapLibre. No importar directamente: usar CasaDeCampoMap (carga diferida). */
export default function MapCanvas({
  markers,
  selectedId,
  onSelect,
  title,
  className,
  initialBase = "satelite",
}: CasaDeCampoMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const markerRefs = useRef(
    new globalThis.Map<string, { marker: Marker; element: HTMLButtonElement }>(),
  );
  const [base, setBase] = useState<BaseMap>(initialBase);
  const [ready, setReady] = useState(false);
  const dense = markers.length > DENSE_MARKERS;
  // Valores vigentes para los manejadores del mapa (se crean una sola vez).
  const latest = useRef({ markers, onSelect, dense });
  useEffect(() => {
    latest.current = { markers, onSelect, dense };
  }, [markers, onSelect, dense]);

  // Crear el mapa una sola vez, encuadrado en Casa de Campo.
  useEffect(() => {
    if (!container.current) return;
    const instance = new MapLibreMap({
      container: container.current,
      style: baseStyle(initialBase),
      bounds: CASA_DE_CAMPO_BOUNDS,
      fitBoundsOptions: { padding: 24 },
      attributionControl: false,
      cooperativeGestures: false,
    });
    instance.addControl(new NavigationControl({ visualizePitch: true }), "top-right");
    instance.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    instance.addControl(new AttributionControl({ compact: true }), "bottom-right");
    instance.on("style.load", () => {
      addContextLayers(instance);
      addSectorLayers(instance);
      if (latest.current.dense) addPropertyLayers(instance, latest.current.markers);
      setReady(true);
    });
    instance.on("click", "prop-circles", (event) => {
      const id = event.features?.[0]?.properties?.id;
      if (typeof id === "string") latest.current.onSelect?.(id);
    });
    instance.on("mouseenter", "prop-circles", () => {
      instance.getCanvas().style.cursor = "pointer";
    });
    instance.on("mouseleave", "prop-circles", () => {
      instance.getCanvas().style.cursor = "";
    });
    map.current = instance;
    const refs = markerRefs.current;
    return () => {
      refs.forEach(({ marker }) => marker.remove());
      refs.clear();
      instance.remove();
      map.current = null;
    };
  }, [initialBase]);

  // Cambio de mapa base: la capa de contexto se vuelve a añadir en style.load.
  const appliedBase = useRef<BaseMap>(initialBase);
  useEffect(() => {
    const instance = map.current;
    if (!instance || !ready || appliedBase.current === base) return;
    appliedBase.current = base;
    instance.setStyle(baseStyle(base));
  }, [base, ready]);

  // Marcadores de las propiedades (HTML accesible, color por estado del expediente).
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const refs = markerRefs.current;
    refs.forEach(({ marker }) => marker.remove());
    refs.clear();
    if (dense) {
      if (instance.isStyleLoaded()) addPropertyLayers(instance, markers);
    }
    for (const item of dense ? [] : markers) {
      const element = document.createElement("button");
      element.type = "button";
      element.setAttribute("aria-label", item.label);
      element.title = item.label;
      element.className = cn(
        "h-4 w-4 rounded-full border-2 border-white shadow-lg ring-2 ring-black/20 transition-transform",
        item.toneClass,
      );
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        onSelect?.(item.id);
      });
      const marker = new Marker({ element })
        .setLngLat([item.position.lon, item.position.lat])
        .addTo(instance);
      refs.set(item.id, { marker, element });
    }
    if (markers.length) {
      const bounds = new LngLatBounds(CASA_DE_CAMPO_BOUNDS[0], CASA_DE_CAMPO_BOUNDS[1]);
      markers.forEach((item) => bounds.extend([item.position.lon, item.position.lat]));
      instance.fitBounds(bounds, { padding: 32, duration: prefersReducedMotion() ? 0 : 600 });
    }
  }, [markers, onSelect, dense]);

  // Selección: resaltar el marcador y centrar el mapa en él.
  useEffect(() => {
    markerRefs.current.forEach(({ element }, id) => {
      const selected = id === selectedId;
      element.style.transform = selected ? "scale(1.6)" : "";
      element.style.zIndex = selected ? "2" : "";
      element.setAttribute("aria-pressed", String(selected));
    });
    if (map.current?.getLayer("prop-selected")) {
      map.current.setFilter("prop-selected", ["==", ["get", "id"], selectedId ?? ""]);
    }
    const item = markers.find((marker) => marker.id === selectedId);
    if (item && map.current) {
      map.current.easeTo({
        center: [item.position.lon, item.position.lat],
        zoom: Math.max(map.current.getZoom(), 15),
        duration: prefersReducedMotion() ? 0 : 500,
      });
    }
  }, [selectedId, markers]);

  return (
    <div className={cn("relative overflow-hidden rounded-panel bg-canvas-sunken", className)}>
      <div ref={container} className="h-full w-full" role="region" aria-label={title} />
      <div
        role="group"
        aria-label="Mapa base"
        className="absolute top-3 left-3 z-10 flex gap-0.5 rounded-full bg-surface p-1 text-label shadow-e1"
      >
        {(["satelite", "mapa"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={base === option}
            onClick={() => setBase(option)}
            className={cn(
              "h-8 rounded-full px-3.5 transition-colors",
              base === option
                ? "bg-accent-soft text-accent-strong"
                : "text-ink hover:bg-canvas-sunken",
            )}
          >
            {option === "satelite" ? "Satélite" : "Mapa"}
          </button>
        ))}
      </div>
    </div>
  );
}
