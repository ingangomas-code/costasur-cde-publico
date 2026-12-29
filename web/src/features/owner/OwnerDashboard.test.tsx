import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import OwnerDashboard from "../../pages/mvp/OwnerDashboard";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";

const properties = {
  properties: [
    {
      id: "lote-6",
      property_code: "DEMO-LOTE-006",
      property_type: "solar",
      build_status: "solar",
      name: "Solar Riomar #56 (demo)",
      address: "Expansión Norte",
      status: "active",
      projects: [],
    },
    {
      id: "villa-1",
      property_code: "DEMO-VILLA-001",
      property_type: "solar",
      build_status: "villa",
      name: "Villa Punta Aguila I #51 (demo)",
      address: null,
      status: "active",
      projects: [
        {
          id: "p1",
          project_code: "CDE-DEMO-001",
          title: "Expediente integral",
          phase: "obra_activa",
          operational_status: "obra_activa",
          progress_percent: "38.00",
        },
        {
          id: "p2",
          project_code: "CDE-DEMO-002",
          title: "Ampliación",
          phase: "planos_tecnicos",
          operational_status: "en_revision",
          progress_percent: "0.00",
        },
      ],
    },
  ],
  nextCursor: null,
};

const session = fakeSession(["propietario"]);

describe("OwnerDashboard (Mis Propiedades)", () => {
  it("muestra cada activo con todos sus expedientes", async () => {
    mockApi({ "/api/properties": properties });
    renderWithProviders(<OwnerDashboard />, { session, route: "/propietario/mis-propiedades" });
    expect(await screen.findByText("Solar Riomar #56 (demo)")).toBeInTheDocument();
    expect(screen.getByText("Sin expediente de obra registrado todavía.")).toBeInTheDocument();
    const list = screen.getByRole("list", {
      name: "Expedientes de Villa Punta Aguila I #51 (demo)",
    });
    expect(within(list).getAllByRole("button")).toHaveLength(2);
  });

  it("abre el modal con ?nuevo=1 y valida antes de llamar a la API", async () => {
    const fetchMock = mockApi({ "/api/properties": properties });
    const user = userEvent.setup();
    renderWithProviders(<OwnerDashboard />, {
      session,
      route: "/propietario/mis-propiedades?nuevo=1&activo=lote-6",
    });
    const dialog = await screen.findByRole("dialog", { name: "Iniciar proyecto en mi propiedad" });
    expect(within(dialog).getByLabelText(/Propiedad/)).toHaveValue("lote-6");

    await user.click(screen.getByRole("button", { name: "Abrir expediente" }));
    expect(await within(dialog).findByText("Indica el correo del arquitecto.")).toBeVisible();
    // La carta es opcional: el propietario autoriza a su profesional en la ficha (R2.1).
    expect(within(dialog).queryByText("Adjunta la carta de autorización.")).not.toBeInTheDocument();
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await waitFor(() => expect(calls.some(([, init]) => init?.method === "POST")).toBe(false));
  });
});
