import { describe, expect, it } from "vitest";
import { sheetsForType } from "./plans";

describe("«Planos y hojas» según el tipo de trámite (G3)", () => {
  it("paneles: solo el eléctrico es principal; las demás disciplinas, opcionales", () => {
    const { main, optional } = sheetsForType("planos_tecnicos", "paneles_solares");
    expect(main.map((s) => s.category)).toEqual(["electrico"]);
    expect(optional.map((s) => s.category)).toEqual(
      expect.arrayContaining(["estructural", "hidrosanitario", "climatizacion", "paisajismo"]),
    );
  });

  it("vía mayor: todas las disciplinas, sin opcionales aparte", () => {
    const { main, optional } = sheetsForType("planos_tecnicos", "obra_nueva");
    expect(main.length).toBeGreaterThan(4);
    expect(optional).toEqual([]);
  });
});
