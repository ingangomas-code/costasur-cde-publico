import { describe, expect, it } from "vitest";
import type { PropertyWithProjects } from "./api";
import { markerTone, propertyMarkers, toLatLon } from "./mapMarkers";

const property = (
  code: string,
  lat: string | null,
  lon: string | null,
  status?: string,
): PropertyWithProjects =>
  ({
    id: code,
    property_code: code,
    name: `Activo ${code}`,
    latitude: lat,
    longitude: lon,
    projects: status ? [{ operational_status: status }] : [],
  }) as unknown as PropertyWithProjects;

describe("marcadores del mapa de Casa de Campo", () => {
  it("convierte las coordenadas de la API y descarta las vacías", () => {
    expect(toLatLon("18.4064", "-68.9205")).toEqual({ lat: 18.4064, lon: -68.9205 });
    expect(toLatLon(null, "-68.9")).toBeNull();
    expect(toLatLon("abc", "-68.9")).toBeNull();
  });

  it("solo crea marcadores para activos con coordenadas", () => {
    const markers = propertyMarkers([
      property("DEMO-VILLA-001", "18.4064", "-68.9205", "obra_activa"),
      property("SIN-COORD", null, null),
    ]);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      id: "DEMO-VILLA-001",
      label: "Activo DEMO-VILLA-001 (DEMO-VILLA-001)",
      toneClass: "bg-brand-blue",
    });
  });

  it("colorea por el estado del expediente (semántica del PRD)", () => {
    expect(markerTone(property("a", "1", "1", "obra_activa"))).toBe("bg-brand-blue");
    expect(markerTone(property("b", "1", "1", "paralizada"))).toBe("bg-danger");
    expect(markerTone(property("c", "1", "1", "finalizada"))).toBe("bg-success");
    expect(markerTone(property("d", "1", "1", "en_revision"))).toBe("bg-warning-strong");
    expect(markerTone(property("e", "1", "1"))).toBe("bg-neutral");
  });
});
