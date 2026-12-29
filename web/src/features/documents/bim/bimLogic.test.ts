import { describe, expect, it } from "vitest";
import { elementsByStorey, fitDistance, formatProperty, ifcLabel, type BimData } from "./bimLogic";

const data: BimData = {
  schema: "IFC2X3",
  storeys: [
    { guid: "n0", name: "Planta Baja", elevation: 0 },
    { guid: "n1", name: "1. Piso", elevation: 3 },
  ],
  elements: {
    a: { n: "Muro 1", t: "IfcWallStandardCase", s: "n0", p: {} },
    b: { n: "Losa", t: "IfcSlab", s: "n1", p: {} },
    c: { n: "Poste", t: "IfcColumn", s: null, p: {} },
  },
};

describe("visor IFC", () => {
  it("agrupa los elementos por nivel", () => {
    const groups = elementsByStorey(data);
    expect(groups.get("n0")).toEqual(["a"]);
    expect(groups.get("n1")).toEqual(["b"]);
    expect(groups.get("sin-nivel")).toEqual(["c"]);
  });

  it("nombres en español y valores legibles", () => {
    expect(ifcLabel("IfcWallStandardCase")).toBe("Muro");
    expect(ifcLabel("IfcBuildingElementProxy")).toBe("Elemento genérico");
    expect(ifcLabel("IfcTendon")).toBe("Tendon");
    expect(formatProperty(true)).toBe("Sí");
    expect(formatProperty(null)).toBe("—");
    expect(formatProperty(2.5)).toBe("2.5");
  });

  it("el encuadre aleja la cámara lo suficiente", () => {
    expect(fitDistance(30, 45)).toBeGreaterThan(30);
  });
});
