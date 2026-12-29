import type { PanelSpecStatus } from "@cde/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { showsPanelSpec } from "./labels";
import { PanelSpecCard } from "./PanelSpecCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/paneles`;

const base: PanelSpecStatus = {
  can_edit: true,
  data: { roof_type: "inclinado", panel_count: 12, capacity_kwp: 6.6, separation_cm: 12 },
  submitted_at: null,
  separation_max_cm: 10,
  parapet_max_cm: 25,
  checks: [
    { key: "roof_type", label: "Tipo de techo", value: "inclinado", result: "cumple", limit: null },
    {
      key: "separation_cm",
      label: "Separación panel–tejas",
      value: "12",
      result: "aviso",
      limit: "≤ 10 cm",
    },
    {
      key: "same_slope",
      label: "Misma inclinación que el techo",
      value: null,
      result: "falta_dato",
      limit: "Sí",
    },
  ],
};

function renderCard(status: PanelSpecStatus) {
  const fetchMock = mockApi({ [URL]: status });
  const view = renderWithProviders(<PanelSpecCard projectId={PROJECT} />, {
    session: fakeSession(["arquitecto"]),
  });
  return { ...view, fetchMock };
}

describe("ficha de paneles solares (R4.2)", () => {
  it("solo en trámites de paneles, desde planos técnicos", () => {
    expect(showsPanelSpec({ project_type: "paneles_solares", phase: "planos_tecnicos" })).toBe(
      true,
    );
    expect(showsPanelSpec({ project_type: "paneles_solares", phase: "anteproyecto" })).toBe(false);
    expect(showsPanelSpec({ project_type: "obra_nueva", phase: "planos_tecnicos" })).toBe(false);
  });

  it("quien tramita ve el formulario del techo inclinado y los criterios con su resultado", async () => {
    const { container } = renderCard(base);
    const list = await screen.findByRole("list", { name: "Criterios de instalación" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[1]).toHaveTextContent("Aviso");
    expect(items[1]).toHaveTextContent("Declarado: 12 cm · pide ≤ 10 cm");
    expect(items[2]).toHaveTextContent("Sin dato · pide Sí");
    expect(items[2]).toHaveTextContent("Falta dato");
    expect(screen.getByLabelText(/Separación panel–tejas/)).toHaveValue(12);
    expect(screen.queryByLabelText(/Altura del antepecho/)).not.toBeInTheDocument();
    expect(screen.getByText("Sin someter")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("someter envía los datos por PUT", async () => {
    const { fetchMock } = renderCard(base);
    fireEvent.click(await screen.findByRole("button", { name: "Someter ficha" }));
    const calls = () =>
      fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit | undefined][];
    const findPut = () => calls().find(([, init]) => init?.method === "PUT");
    await waitFor(() => expect(findPut()).toBeDefined());
    const body = JSON.parse(String(findPut()![1]!.body)) as {
      submit: boolean;
      data: { separation_cm: number };
    };
    expect(body.submit).toBe(true);
    expect(body.data.separation_cm).toBe(12);
  });

  it("Electricidad y Control solo ven el resultado; sometida con avisos", async () => {
    renderCard({ ...base, can_edit: false, submitted_at: "2026-11-21T10:00:00Z" });
    await screen.findByRole("list", { name: "Criterios de instalación" });
    expect(
      screen.queryByRole("form", { name: "Datos de la instalación de paneles" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Sometida · 1 aviso")).toBeInTheDocument();
  });
});
