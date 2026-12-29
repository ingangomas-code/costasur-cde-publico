import type { AssignmentStatus, PendingAssignment } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { NewProjectModal } from "../owner/NewProjectModal";
import type { PropertyWithProjects } from "../properties/api";
import { AssignmentNotice } from "./AssignmentNotice";
import { PendingAssignmentsCard } from "./PendingAssignmentsCard";

const item: PendingAssignment = {
  project_id: "p-1",
  project_code: "DEMO-LOTE-008-2026-0001",
  project_title: "Casa en el solar",
  project_type: "obra_nueva",
  property_code: "DEMO-LOTE-008",
  property_name: "Solar Vista Chavon #58 (demo)",
  role: "contratista",
  created_at: "2026-11-28T14:00:00Z",
};

describe("encargos (0085)", () => {
  it("el profesional ve su encargo con la carta y lo acepta", async () => {
    const fetchMock = mockApi({
      "/api/encargos": { items: [item] },
      "/api/projects/p-1/encargo/aceptar": { project: { id: "p-1", phase: "anteproyecto" } },
    });
    const user = userEvent.setup();
    const { container } = renderWithProviders(<PendingAssignmentsCard />, {
      session: fakeSession(["contratista"]),
    });
    const card = await screen.findByRole("region", { name: "Encargos por aceptar" });
    expect(within(card).getByText("Casa en el solar")).toBeInTheDocument();
    expect(
      within(card).getByRole("link", { name: "Descargar la carta de autorización" }),
    ).toHaveAttribute("href", "/api/projects/p-1/autorizacion/carta.pdf");
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(card).getByRole("button", { name: "Aceptar el encargo" }));
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await vi.waitFor(() =>
      expect(
        calls.some(([url, init]) => url.endsWith("/encargo/aceptar") && init?.method === "POST"),
      ).toBe(true),
    );
  });

  it("el propietario ve que ya autorizó y que espera la aceptación", async () => {
    const status: AssignmentStatus = {
      has_letter: true,
      status: "pendiente",
      professional_name: "Contratista Demo",
      professional_role: "contratista",
      created_at: "2026-11-28T14:00:00Z",
      confirmed_at: null,
      pending_for_me: false,
    };
    mockApi({ "/api/projects/p-1/encargo": status });
    renderWithProviders(<AssignmentNotice projectId="p-1" />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText(/Esperando que Contratista Demo acepte/)).toBeInTheDocument();
    expect(screen.getByText(/no tiene que llenar nada más/)).toBeInTheDocument();
  });

  it("al iniciar un proyecto en un solar solo ofrece obra nueva o limpieza", async () => {
    mockApi({});
    const solar = {
      id: "s-1",
      property_code: "DEMO-LOTE-008",
      name: "Solar Vista Chavon #58 (demo)",
      build_status: "solar",
      status: "active",
      projects: [],
    } as unknown as PropertyWithProjects;
    renderWithProviders(<NewProjectModal open onClose={vi.fn()} properties={[solar]} />, {
      session: fakeSession(["propietario"]),
    });
    const dialog = await screen.findByRole("dialog", { name: "Iniciar proyecto en mi propiedad" });
    const type = within(dialog).getByLabelText(/Tipo de obra/);
    expect(
      within(type)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Obra nueva", "Limpieza del solar"]);
    expect(
      within(dialog).getByLabelText(/Correo del arquitecto o del contratista/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Carta de autorización/)).not.toBeInTheDocument();
  });
});
