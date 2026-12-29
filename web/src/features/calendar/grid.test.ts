import { describe, expect, it } from "vitest";
import {
  addMonths,
  dateKey,
  groupByDay,
  layoutDay,
  localTime,
  monthGrid,
  periodTitle,
  shiftAnchor,
  viewRange,
  weekGrid,
  zonedIso,
} from "./grid";

const activity = (id: string, startsAt: string, endsAt: string) => ({
  id,
  starts_at: startsAt,
  ends_at: endsAt,
});

describe("rejilla mensual", () => {
  it("tiene 42 días y empieza el lunes de la semana del día 1", () => {
    // 1 de noviembre de 2026 es domingo: la rejilla empieza el lunes 26 de octubre.
    const grid = monthGrid("2026-11-14", "2026-11-14");
    expect(grid).toHaveLength(42);
    expect(grid[0]?.key).toBe("2026-10-26");
    expect(grid[6]).toMatchObject({ key: "2026-11-01", inMonth: true, isWeekend: true });
    expect(grid.at(-1)?.key).toBe("2026-12-06");
    expect(grid.filter((day) => day.inMonth)).toHaveLength(30);
    expect(grid.find((day) => day.isToday)?.key).toBe("2026-11-14");
  });

  it("un mes que empieza en lunes no añade días del mes anterior", () => {
    expect(monthGrid("2027-02-10")[0]?.key).toBe("2027-02-01");
  });

  it("cambia de mes sin saltarse febrero desde un día 31", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-01");
    expect(shiftAnchor("month", "2026-12-15", 1)).toBe("2027-01-01");
    expect(shiftAnchor("month", "2026-01-15", -1)).toBe("2025-12-01");
  });
});

describe("rejilla semanal y rango", () => {
  it("la semana va de lunes a domingo", () => {
    const week = weekGrid("2026-11-18");
    expect(week.map((day) => day.key)).toEqual([
      "2026-11-16",
      "2026-11-17",
      "2026-11-18",
      "2026-11-19",
      "2026-11-20",
      "2026-11-21",
      "2026-11-22",
    ]);
    expect(shiftAnchor("week", "2026-11-18", -1)).toBe("2026-11-11");
  });

  it("pide a la API rangos en hora de Santo Domingo (UTC−4)", () => {
    expect(zonedIso("2026-11-16", "09:30")).toBe("2026-11-16T13:30:00.000Z");
    expect(viewRange("week", "2026-11-18")).toEqual({
      from: "2026-11-16T04:00:00.000Z",
      to: "2026-11-23T04:00:00.000Z",
    });
    const month = viewRange("month", "2026-11-14");
    expect(month.from).toBe("2026-10-26T04:00:00.000Z");
    expect((Date.parse(month.to) - Date.parse(month.from)) / 86_400_000).toBe(42);
  });

  it("titula el periodo en español", () => {
    expect(periodTitle("month", "2026-11-14")).toMatch(/^Noviembre( de)? 2026$/);
    expect(periodTitle("week", "2026-11-18")).toMatch(/16.*22.*2026/);
  });
});

describe("agrupación y bloques del día", () => {
  it("usa el día de Santo Domingo, no el UTC", () => {
    // 02:00 UTC del 17 son las 22:00 del 16 en Santo Domingo.
    expect(dateKey("2026-11-17T02:00:00.000Z")).toBe("2026-11-16");
    expect(localTime("2026-11-17T02:00:00.000Z")).toBe("22:00");
  });

  it("ordena por hora y reparte una actividad que cruza la medianoche", () => {
    const grouped = groupByDay([
      activity("b", zonedIso("2026-11-16", "15:00"), zonedIso("2026-11-16", "16:00")),
      activity("a", zonedIso("2026-11-16", "09:00"), zonedIso("2026-11-16", "10:00")),
      activity("night", zonedIso("2026-11-16", "22:00"), zonedIso("2026-11-17", "02:00")),
      activity("midnight", zonedIso("2026-11-18", "23:00"), zonedIso("2026-11-19", "00:00")),
    ]);
    expect(grouped.get("2026-11-16")?.map((item) => item.id)).toEqual(["a", "b", "night"]);
    expect(grouped.get("2026-11-17")?.map((item) => item.id)).toEqual(["night"]);
    expect(grouped.get("2026-11-19")).toBeUndefined();
  });

  it("coloca bloques en la franja y separa en carriles los que se cruzan", () => {
    const day = "2026-11-16";
    const blocks = layoutDay(
      [
        activity("a", zonedIso(day, "08:00"), zonedIso(day, "09:00")),
        activity("b", zonedIso(day, "08:30"), zonedIso(day, "09:30")),
        activity("c", zonedIso(day, "09:00"), zonedIso(day, "10:00")),
        activity("d", zonedIso(day, "12:00"), zonedIso(day, "13:00")),
        activity("early", zonedIso(day, "05:00"), zonedIso(day, "06:00")),
      ],
      day,
      8,
      18,
    );
    const byId = Object.fromEntries(blocks.map((block) => [block.activity.id, block]));
    expect(Object.keys(byId).sort()).toEqual(["a", "b", "c", "d"]);
    expect(byId.a).toMatchObject({ top: 0, height: 10, lane: 0, lanes: 2 });
    expect(byId.b).toMatchObject({ lane: 1, lanes: 2 });
    // c empieza cuando a termina: reutiliza el carril 0 (intervalos [inicio, fin)).
    expect(byId.c).toMatchObject({ lane: 0, lanes: 2 });
    expect(byId.d).toMatchObject({ top: 40, lane: 0, lanes: 1 });
  });
});
