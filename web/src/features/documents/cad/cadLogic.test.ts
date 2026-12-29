import { describe, expect, it } from "vitest";
import {
  findSheets,
  formatArea,
  formatLength,
  guessUnits,
  pathLength,
  polygonArea,
  SnapIndex,
  type DxfEntity,
} from "./cadLogic";

const dim = (m: number): DxfEntity => ({ type: "DIMENSION", actualMeasurement: m });
const line = (x1: number, y1: number, x2: number, y2: number): DxfEntity => ({
  type: "LINE",
  vertices: [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ],
});

describe("unidades del plano", () => {
  it("confirma la cabecera con las cotas (Cerezas 63: metros)", () => {
    const guess = guessUnits({ header: { $INSUNITS: 6 }, entities: [dim(0.15), dim(4.3), dim(4)] });
    expect(guess).toMatchObject({ unit: "m", source: "cabecera", dimensions: 3 });
  });

  it("la cabecera miente: dice pulgadas y las cotas miden en metros (cocina)", () => {
    const guess = guessUnits({
      header: { $INSUNITS: 1 },
      entities: [dim(0.54), dim(0.665), dim(0.93), dim(0.46)],
    });
    expect(guess).toMatchObject({ unit: "m", source: "cotas", headerUnit: "in" });
  });

  it("dibujo en milímetros sin unidad declarada", () => {
    expect(guessUnits({ entities: [dim(3500), dim(4200), dim(150)] }).unit).toBe("mm");
  });

  it("sin cotas ni cabecera se supone metros", () => {
    expect(guessUnits({ entities: [line(0, 0, 1, 1)] })).toMatchObject({
      unit: "m",
      source: "supuesta",
    });
  });
});

describe("láminas en el espacio modelo", () => {
  it("separa dibujos lejanos y abre primero el de más dibujo", () => {
    const planta = Array.from({ length: 40 }, (_, i) => line(i, 0, i, 10));
    const detalle = Array.from({ length: 10 }, (_, i) => line(1000 + i, 0, 1000 + i, 5));
    const sheets = findSheets({ entities: [...detalle, ...planta] });
    expect(sheets).toHaveLength(2);
    expect(sheets[0]!.entities).toBe(40);
    expect(sheets[0]!.box.maxX).toBeLessThan(100);
  });

  it("ignora lo dibujado en el espacio papel", () => {
    const sheets = findSheets({ entities: [{ ...line(0, 0, 5, 5), inPaperSpace: true }] });
    expect(sheets).toHaveLength(0);
  });
});

describe("enganche y medidas", () => {
  it("engancha al vértice más cercano dentro del radio", () => {
    const index = new SnapIndex(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      1,
    );
    expect(index.nearest({ x: 9.8, y: 0.1 }, 0.5)).toEqual({ x: 10, y: 0 });
    expect(index.nearest({ x: 5, y: 5 }, 0.5)).toBeNull();
  });

  it("distancia y área en metros con formato del CDE", () => {
    expect(
      pathLength([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
      ]),
    ).toBe(5);
    const square = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 2.5 },
      { x: 0, y: 2.5 },
    ];
    expect(polygonArea(square)).toBe(10);
    expect(formatLength(2.2, "m")).toBe("2.20 m");
    expect(formatLength(2200, "mm")).toBe("2.20 m");
    expect(formatArea(10, "m")).toBe("10.00 m²");
    expect(formatArea(100_000, "cm")).toBe("10.00 m²");
  });
});
