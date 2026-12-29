import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildCostasurTheme, chartPalette, statusColor } from "./theme";

const setOption = vi.fn();
const dispose = vi.fn();

// ECharts real necesita medir texto en canvas (no existe en jsdom): se sustituye la instancia.
vi.mock("./echarts-setup", () => ({
  echarts: {
    init: vi.fn(() => ({ setOption, dispose, resize: vi.fn(), on: vi.fn(), off: vi.fn() })),
  },
}));

const TOKENS = {
  brand: "#008729",
  brandBlue: "#0189d3",
  ink: "#0f172a",
  inkSoft: "#1e293b",
  muted: "#64748b",
  line: "#e2e8f0",
  surface: "#ffffff",
  warningStrong: "#d97706",
  danger: "#b91c1c",
  neutral: "#475569",
};

describe("tema Costasur de ECharts", () => {
  it("la paleta empieza por los colores de marca (verde y azul)", () => {
    expect(chartPalette(TOKENS).slice(0, 2)).toEqual(["#008729", "#0189d3"]);
  });

  it("los colores de estado siguen la semántica del PRD", () => {
    expect(statusColor("obra_activa", TOKENS)).toBe("#0189d3");
    expect(statusColor("revision", TOKENS)).toBe("#d97706");
    expect(statusColor("critica", TOKENS)).toBe("#b91c1c");
    expect(statusColor("finalizada", TOKENS)).toBe("#008729");
  });

  it("el tema usa la paleta y un fondo transparente", () => {
    const theme = buildCostasurTheme(TOKENS);
    expect(theme.color[0]).toBe("#008729");
    expect(theme.backgroundColor).toBe("transparent");
  });
});

describe("EChart", () => {
  it("carga bajo demanda, es accesible y aplica las opciones con aria", async () => {
    const { EChart } = await import("./EChart");
    const { unmount } = render(<EChart ariaLabel="Expedientes por fase" option={{ series: [] }} />);
    expect(await screen.findByRole("img", { name: "Expedientes por fase" })).toBeVisible();
    await waitFor(() => expect(setOption).toHaveBeenCalled());
    const [applied, settings] = setOption.mock.calls.at(-1)!;
    expect(applied.aria).toEqual({
      enabled: true,
      label: { description: "Expedientes por fase" },
    });
    expect(settings).toEqual({ notMerge: true });
    unmount();
    expect(dispose).toHaveBeenCalled();
  });
});
