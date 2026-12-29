import type { NormativeAnalytics } from "@cde/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { compliancePct, sanctionsOption, sanctionsPer10 } from "./charts";
import { NormativeAnalyticsPanel } from "./NormativeAnalyticsPanel";

const data: NormativeAnalytics = {
  sanctions_by_section: [
    { section: "9.1", total: 4, saldadas: 3, pendientes: 0, cargadas: 1 },
    { section: "9.3", total: 10, saldadas: 8, pendientes: 1, cargadas: 1 },
  ],
  compliance_by_typology: [
    { typology: "T1", works: 20, surveys: 10, surveys_failed: 1, sanctions: 5 },
    { typology: "T4", works: 0, surveys: 0, surveys_failed: 0, sanctions: 0 },
  ],
  committee_to_board: {
    count: 12,
    median_days: 15,
    p75_days: 19.5,
    buckets: [
      { label: "Hasta 7 días", count: 2 },
      { label: "8 a 14", count: 4 },
      { label: "15 a 21", count: 5 },
      { label: "22 a 28", count: 1 },
      { label: "Más de 28", count: 0 },
    ],
    by_recommendation: [
      { recommendation: "condicionada", count: 3, median_days: 21 },
      { recommendation: "favorable", count: 9, median_days: 14 },
    ],
  },
};

describe("analítica normativa (R4.5)", () => {
  it("las tasas no inventan datos donde no los hay", () => {
    expect(compliancePct(data.compliance_by_typology[0]!)).toBe(90);
    expect(sanctionsPer10(data.compliance_by_typology[0]!)).toBe(2.5);
    expect(compliancePct(data.compliance_by_typology[1]!)).toBeNull();
    expect(sanctionsPer10(data.compliance_by_typology[1]!)).toBeNull();
  });

  it("sanciones por sección: tres estados apilados con el nombre de la sección", () => {
    const option = sanctionsOption(data.sanctions_by_section) as {
      yAxis: { data: string[] };
      series: { name: string; data: number[] }[];
    };
    expect(option.yAxis.data[0]).toBe("9.1 Administrativas y de proyecto");
    expect(option.series.map((s) => s.name)).toEqual([
      "Saldadas",
      "Pendientes",
      "Cargadas a la cuenta",
    ]);
    expect(option.series[2]!.data).toEqual([1, 1]);
  });

  it("panel con cifras del Comité al Directorio, accesible", async () => {
    mockApi({ "/api/analitica/normativa": data });
    const { container } = renderWithProviders(<NormativeAnalyticsPanel />, {
      session: fakeSession(["admin_general"]),
    });
    expect(await screen.findByText("15 días")).toBeInTheDocument();
    expect(screen.getByText("19.5 días")).toBeInTheDocument(); // es-DO usa punto decimal
    expect(
      screen.getByText(/Condicionada 21 días \(3\) · Favorable 14 días \(9\)/),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sanciones por sección" })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
