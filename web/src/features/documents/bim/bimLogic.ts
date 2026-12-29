/*
 * Lógica del visor de modelos IFC (ADR 0014), sin WebGL: los datos que genera el servidor
 * (api/tools/ifc_convert.py) y cómo se muestran.
 */

export interface BimStorey {
  guid: string;
  name: string;
  /** Metros (la malla también está en metros). */
  elevation: number | null;
}

export interface BimElement {
  /** Nombre */
  n: string;
  /** Clase IFC */
  t: string;
  /** GUID del nivel */
  s: string | null;
  /** Propiedades por conjunto (Pset) */
  p: Record<string, Record<string, string | number | boolean | null>>;
}

export interface BimData {
  schema: string;
  storeys: BimStorey[];
  elements: Record<string, BimElement>;
}

/** Nombres en español de las clases IFC más comunes. */
const IFC_LABEL: Record<string, string> = {
  IfcWall: "Muro",
  IfcWallStandardCase: "Muro",
  IfcSlab: "Losa",
  IfcBeam: "Viga",
  IfcColumn: "Columna",
  IfcDoor: "Puerta",
  IfcWindow: "Ventana",
  IfcRoof: "Techo",
  IfcStair: "Escalera",
  IfcStairFlight: "Tramo de escalera",
  IfcRailing: "Baranda",
  IfcCovering: "Revestimiento",
  IfcCurtainWall: "Muro cortina",
  IfcPlate: "Placa",
  IfcMember: "Elemento estructural",
  IfcFooting: "Zapata",
  IfcPile: "Pilote",
  IfcFurnishingElement: "Mobiliario",
  IfcFlowTerminal: "Aparato (instalaciones)",
  IfcFlowSegment: "Tubería o conducto",
  IfcFlowFitting: "Accesorio (instalaciones)",
  IfcSpace: "Espacio",
  IfcBuildingElementProxy: "Elemento genérico",
};

export function ifcLabel(type: string): string {
  return IFC_LABEL[type] ?? type.replace(/^Ifc/, "");
}

/** Elementos por nivel (GUID del nivel → GUIDs). Los sin nivel van en «sin nivel». */
export function elementsByStorey(data: BimData): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [guid, element] of Object.entries(data.elements)) {
    const key = element.s ?? "sin-nivel";
    const list = map.get(key);
    if (list) list.push(guid);
    else map.set(key, [guid]);
  }
  return map;
}

/** Valor legible de una propiedad. */
export function formatProperty(value: string | number | boolean | null): string {
  if (value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (typeof value === "number") {
    return new Intl.NumberFormat("es-DO", { maximumFractionDigits: 3 }).format(value);
  }
  return value;
}

/** Altura de corte para ver la planta de un nivel: 1,20 m sobre su piso. */
export function sectionHeight(storey: BimStorey): number | null {
  return storey.elevation === null ? null : storey.elevation + 1.2;
}

/** Distancia para encuadrar una caja de tamaño `size` con un campo de visión vertical `fovDeg`. */
export function fitDistance(size: number, fovDeg: number): number {
  const half = (fovDeg * Math.PI) / 360;
  return (size / 2 / Math.tan(half)) * 1.25;
}
