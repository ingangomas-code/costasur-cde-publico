import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeSession, mockApi, renderWithProviders } from "../../../test/utils";
import { ControlRequestsPanel } from "./ControlRequestsPanel";

const base = {
  project_id: "p1",
  requested_by: "u5",
  requested_by_name: "Contratista Demo",
  requested_date: "2026-11-21",
  description: "Verificación de niveles.",
  metadata: {},
  created_at: "2026-11-14T10:00:00Z",
  updated_at: "2026-11-14T10:00:00Z",
  project_code: "CDE-DEMO-001",
  project_title: "Villa Punta Aguila I #51 (demo)",
  project_phase: "obra_activa",
};

const requests = [
  { ...base, id: "r1", request_type: "inspeccion_topografica", status: "submitted" },
  {
    ...base,
    id: "r2",
    request_type: "inicio_obra",
    status: "in_review",
    project_phase: "inicio_obra",
  },
  { ...base, id: "r3", request_type: "vaciado_hormigon", status: "approved" },
];

function cards() {
  return screen.getAllByRole("article");
}

describe("bandeja de solicitudes de Control de Obras", () => {
  it("ofrece a Control las acciones que permite cada estado", async () => {
    mockApi({ "/api/requests": { requests, nextCursor: null } });
    renderWithProviders(<ControlRequestsPanel />, { session: fakeSession(["control_obras"]) });

    expect(await screen.findByText("Inspección topográfica")).toBeInTheDocument();
    const [inspection, start, closed] = cards();

    const inspectionButtons = within(inspection!)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(inspectionButtons).toEqual([
      "En revisión",
      "Programar inspección",
      "Aprobar",
      "Rechazar",
    ]);

    // En inicio de obra, aprobar activa la obra; ya en revisión no se vuelve a «En revisión».
    const startButtons = within(start!)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(startButtons).toEqual(["Aprobar e iniciar obra", "Rechazar"]);

    expect(within(closed!).queryAllByRole("button")).toHaveLength(0);
    expect(within(closed!).getByText("Aprobada")).toBeInTheDocument();
  });

  it("sin rol de Control no muestra acciones", async () => {
    mockApi({ "/api/requests": { requests, nextCursor: null } });
    renderWithProviders(<ControlRequestsPanel />, { session: fakeSession(["legal"]) });

    expect(await screen.findByText("Inspección topográfica")).toBeInTheDocument();
    for (const card of cards()) expect(within(card).queryAllByRole("button")).toHaveLength(0);
  });

  it("muestra el vacío y el error de la API", async () => {
    mockApi({ "/api/requests": { requests: [], nextCursor: null } });
    const { unmount } = renderWithProviders(<ControlRequestsPanel />, {
      session: fakeSession(["control_obras"]),
    });
    expect(await screen.findByText("No hay solicitudes pendientes.")).toBeInTheDocument();
    unmount();

    mockApi({});
    renderWithProviders(<ControlRequestsPanel />, { session: fakeSession(["control_obras"]) });
    expect(await screen.findByText("Servicio en preparación")).toBeInTheDocument();
  });
});
