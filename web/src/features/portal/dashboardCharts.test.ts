import { describe, expect, it } from "vitest";
import { countBarsOption, statusDonutOption } from "./dashboardCharts";

describe("opciones ECharts del dashboard", () => {
  it("el donut omite estados vacíos y muestra el total en el centro", () => {
    const option = statusDonutOption(
      [
        { name: "Obra activa", value: 2, color: "#0189d3" },
        { name: "Finalizada", value: 0, color: "#4fb06d" },
      ],
      2,
    );
    const series = (option.series as Array<{ data: Array<{ name: string }> }>)[0]!;
    expect(series.data.map((d) => d.name)).toEqual(["Obra activa"]);
    expect((option.title as { text: string }).text).toBe("2");
  });

  it("las barras de conteo muestran cada categoría con su número, sin escala de porcentaje", () => {
    const option = countBarsOption([
      { name: "Anteproyecto", value: 3, color: "#f59e0b" },
      { name: "Obra activa", value: 0, color: "#0189d3" },
      { name: "Cierre", value: 1, color: "#2f9e5b" },
    ]);
    expect((option.yAxis as { data: string[] }).data).toEqual([
      "Anteproyecto",
      "Obra activa",
      "Cierre",
    ]);
    const values = (option.series as Array<{ data: Array<{ value: number }> }>)[0]!.data;
    expect(values.map((v) => v.value)).toEqual([3, 0, 1]);
    const xAxis = option.xAxis as { max?: number; minInterval: number };
    expect(xAxis.max).toBeUndefined();
    expect(xAxis.minInterval).toBe(1);
  });

  it("ni avance de obra ni nada financiero en las opciones", () => {
    const text = JSON.stringify([
      countBarsOption([{ name: "Inspecciones pendientes", value: 2, color: "#f59e0b" }]),
      statusDonutOption([{ name: "Obra activa", value: 1, color: "#0189d3" }], 1),
    ]).toLowerCase();
    for (const word of ["avance", "progress", "cost", "budget", "presupuesto", "cash", "financ"]) {
      expect(text).not.toContain(word);
    }
  });
});
