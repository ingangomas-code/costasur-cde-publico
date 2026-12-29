import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { InterventionRequestCard } from "./InterventionRequestCard";

describe("solicitar intervención de Gobernanza", () => {
  it("el personal la envía con el motivo; ya no dice «Próximamente»", async () => {
    const fetchMock = mockApi({ "/api/governance/requests": { request: { id: "g-1" } } });
    const { container } = renderWithProviders(<InterventionRequestCard projectId="p-1" />, {
      session: fakeSession(["control_obras"]),
    });
    expect(screen.queryByText(/Próximamente/)).not.toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Enviar a Gobernanza" });
    expect(send).toBeDisabled();
    await userEvent.type(
      screen.getByLabelText("Qué intervención necesita y por qué"),
      "Conflicto entre áreas sobre el retiro",
    );
    await userEvent.click(send);
    expect(await screen.findByText(/Gobernanza la verá en su bandeja/)).toBeInTheDocument();
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([url]) =>
      String(url).includes("/api/governance/requests"),
    );
    expect(JSON.parse(String(call![1].body))).toEqual({
      requestType: "intervention",
      projectId: "p-1",
      notes: "Conflicto entre áreas sobre el retiro",
    });
    expect(await axeViolations(container)).toEqual([]);
  });

  it("las personas externas no la ven", () => {
    renderWithProviders(<InterventionRequestCard projectId="p-1" />, {
      session: fakeSession(["contratista"]),
    });
    expect(screen.queryByRole("region", { name: /Gobernanza/ })).not.toBeInTheDocument();
  });
});
