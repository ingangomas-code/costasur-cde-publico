import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../test/utils";
import { TopBar } from "./TopBar";

const SWITCHER = { name: "Cambiar perfil de demostración" };
const PERSONAS = {
  personas: [
    { id: "p-arquitecto", display_name: "Arquitecto Demo", roles: ["arquitecto"] },
    { id: "p-propietario", display_name: "Propietario Demo", roles: ["propietario"] },
  ],
};

function stubWidth(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query.includes("max-width"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function renderBar(session = fakeSession(["propietario"])) {
  mockApi({ "/api/auth/personas": PERSONAS });
  return renderWithProviders(
    <TopBar
      area="propietario"
      collapsed={false}
      onToggleCollapsed={() => undefined}
      onToggleMobileMenu={() => undefined}
    />,
    { session },
  );
}

describe("selector de perfil en la barra superior", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("en el teléfono está a la vista y cambia de perfil sin abrir el menú", async () => {
    stubWidth(true);
    const session = fakeSession(["propietario"]);
    const { container } = renderBar(session);
    const select = screen.getByRole("combobox", SWITCHER);
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue("propietario");
    await userEvent.selectOptions(select, "arquitecto");
    expect(session.signInAs).toHaveBeenCalledWith("p-arquitecto");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("en escritorio no se duplica: el selector está al pie del menú", () => {
    stubWidth(false);
    renderBar();
    expect(screen.queryByRole("combobox", SWITCHER)).not.toBeInTheDocument();
  });

  it("fuera del modo persona la barra dice quién es, sin selector", () => {
    stubWidth(true);
    renderBar(fakeSession(["propietario"], { authMode: "microsoft" as never }));
    expect(screen.queryByRole("combobox", SWITCHER)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Portal Propietario" })).toBeInTheDocument();
  });
});
