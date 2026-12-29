import { describe, expect, it } from "vitest";
import { isoToLocalInput, localInputToIso, todayInSantoDomingo } from "./dates";

describe("fechas en hora de Santo Domingo", () => {
  it("convierte la hora local del formulario a UTC (UTC−4)", () => {
    expect(localInputToIso("2026-11-20T09:00")).toBe("2026-11-20T13:00:00.000Z");
  });

  it("vuelve de UTC al valor del formulario", () => {
    expect(isoToLocalInput("2026-11-20T13:00:00.000Z")).toBe("2026-11-20T09:00");
  });

  it("hoy en Santo Domingo cambia a medianoche local, no a medianoche UTC", () => {
    expect(todayInSantoDomingo(new Date("2026-11-21T02:00:00Z"))).toBe("2026-11-20");
    expect(todayInSantoDomingo(new Date("2026-11-21T05:00:00Z"))).toBe("2026-11-21");
  });
});
