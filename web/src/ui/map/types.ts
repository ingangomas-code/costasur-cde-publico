import type { BaseMap } from "./mapStyles";

export interface MapMarker {
  id: string;
  position: { lat: number; lon: number };
  /** Texto accesible y título del marcador. */
  label: string;
  /** Clase de color del marcador (tokens semánticos: bg-brand-blue, bg-danger…). */
  toneClass: string;
}

export interface CasaDeCampoMapProps {
  markers: MapMarker[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Nombre accesible de la región del mapa. */
  title: string;
  className?: string;
  initialBase?: BaseMap;
}
