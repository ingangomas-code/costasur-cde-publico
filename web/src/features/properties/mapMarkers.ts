import type { MapMarker } from "../../ui/map";
import type { PropertyWithProjects } from "./api";

/** Convierte latitud/longitud de la API (numeric como texto) en coordenadas; null si faltan. */
export function toLatLon(
  latitude: string | number | null | undefined,
  longitude: string | number | null | undefined,
): { lat: number; lon: number } | null {
  if (latitude === null || latitude === undefined || longitude === null || longitude === undefined)
    return null;
  const lat = Number(latitude);
  const lon = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

/** Color del marcador según el expediente vigente del activo (semántica de BRANDING.md). */
export function markerTone(property: PropertyWithProjects): string {
  const status = property.projects[0]?.operational_status;
  if (!status) return "bg-neutral";
  if (status === "obra_activa") return "bg-brand-blue";
  if (status === "critica" || status === "paralizada") return "bg-danger";
  if (status === "finalizada" || status === "aprobado" || status === "obra_autorizada")
    return "bg-success";
  return "bg-warning-strong";
}

export const MARKER_LEGEND = [
  { tone: "bg-brand-blue", label: "Obra activa" },
  { tone: "bg-warning-strong", label: "En trámite o revisión" },
  { tone: "bg-danger", label: "Crítica o paralizada" },
  { tone: "bg-neutral", label: "Sin expediente activo" },
];

/** Marcadores del mapa para los activos con coordenadas. */
export function propertyMarkers(rows: PropertyWithProjects[]): MapMarker[] {
  return rows.flatMap((property) => {
    const position = toLatLon(property.latitude, property.longitude);
    return position
      ? [
          {
            id: property.id,
            position,
            label: `${property.name} (${property.property_code})`,
            toneClass: markerTone(property),
          },
        ]
      : [];
  });
}
