import type { EnforcementAction, Infraction, InfractionsResponse } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { previewAmount, quantityLabel } from "./labels";
import { SanctionsCard } from "./SanctionsCard";

const PROJECT = "p-1";

const infraction = (overrides: Partial<Infraction>): Infraction => ({
  code: "M-9.3-17",
  section: "9.3",
  description: "Horario: fuera de hora/ruido excesivo",
  reference_amount_usd: "1500.00",
  unit: "fijo",
  detail: null,
  severity: "leve",
  cde_control: "externo",
  detecting_role: "seguridad",
  cde_note: "I2: los sábados no se trabaja.",
  ...overrides,
});

const catalog: InfractionsResponse = {
  infractions: [
    infraction({}),
    infraction({
      code: "M-9.1-08",
      section: "9.1",
      description: "Abandono de obra (tras 30 días)",
      reference_amount_usd: "1000.00",
      unit: "por_semana",
      cde_note: "I3 (provisional): por semana.",
    }),
  ],
  rules: { reincidencia_factor: 2, plazo_pago_dias_habiles: 5, nota: "Referencia" },
};

const action = (overrides: Partial<EnforcementAction>): EnforcementAction => ({
  id: "e-1",
  project_id: PROJECT,
  activity_id: null,
  incident_id: null,
  action_type: "sancion",
  status: "issued",
  title: "Horario: fuera de hora/ruido excesivo",
  description: "M-9.3-17",
  recipient_id: "u-c",
  recipient_name: "Contratista Demo",
  created_by: "u-1",
  issued_by: "u-1",
  issued_at: "2026-11-20T10:00:00Z",
  due_at: null,
  response: null,
  responded_at: null,
  resolved_by: null,
  resolved_at: null,
  resolution: null,
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
  infraction_code: "M-9.3-17",
  quantity: "1",
  occurrence: 2,
  reference_amount_usd: "3000.00",
  payment_due: "2026-11-27",
  settlement: "cargada_cuenta",
  settled_at: null,
  settlement_note: null,
  ...overrides,
});

function renderCard(actions: EnforcementAction[]) {
  mockApi({
    [`/api/projects/${PROJECT}/enforcement-actions`]: { actions },
    "/api/kb/infracciones": catalog,
  });
  return renderWithProviders(
    <SanctionsCard
      projectId={PROJECT}
      canIssue
      recipients={[{ user_id: "u-c", label: "Contratista Demo · Contratista" }]}
    />,
    { session: fakeSession(["control_obras"]) },
  );
}

describe("sanciones con catálogo (R3.5)", () => {
  it("quien recibe sanciones solo ve la tarjeta si tiene alguna, sin registrar pagos", async () => {
    mockApi({
      [`/api/projects/${PROJECT}/enforcement-actions`]: { actions: [] },
      "/api/kb/infracciones": catalog,
    });
    const { unmount } = renderWithProviders(
      <SanctionsCard projectId={PROJECT} canIssue={false} recipients={[]} />,
      { session: fakeSession(["contratista"]) },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Sanciones del expediente" }),
    ).not.toBeInTheDocument();
    unmount();
    mockApi({
      [`/api/projects/${PROJECT}/enforcement-actions`]: { actions: [action({})] },
      "/api/kb/infracciones": catalog,
    });
    renderWithProviders(<SanctionsCard projectId={PROJECT} canIssue={false} recipients={[]} />, {
      session: fakeSession(["contratista"]),
    });
    expect(await screen.findByRole("list", { name: "Sanciones registradas" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Registrar pago/ })).not.toBeInTheDocument();
  });

  it("monto de referencia: base × cantidad, ×2 si se repite", () => {
    expect(previewAmount({ reference_amount_usd: "1500.00", unit: "fijo" }, 7, false, 2)).toBe(
      1500,
    );
    expect(previewAmount({ reference_amount_usd: "1000.00", unit: "por_semana" }, 3, true, 2)).toBe(
      6000,
    );
    expect(quantityLabel("por_m2")).toBe("Metros cuadrados");
    expect(quantityLabel("fijo")).toBeNull();
  });

  it("lista con reincidencia y estado de pago; Control registra el pago", async () => {
    const { container } = renderCard([action({})]);
    const list = await screen.findByRole("list", { name: "Sanciones registradas" });
    expect(within(list).getByText(/reincidencia \(2\.ª vez\)/)).toBeInTheDocument();
    expect(within(list).getByText("Cargada a la cuenta de servicios")).toBeInTheDocument();
    expect(screen.getByText("1 por saldar")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Registrar pago: Horario: fuera de hora/ruido excesivo" }),
    ).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("registrar: la nota del CDE, la cantidad por semana y el monto con reincidencia", async () => {
    const { container } = renderCard([action({ settlement: "saldada" })]);
    await userEvent.click(await screen.findByRole("button", { name: "Registrar infracción" }));
    const form = screen.getByRole("form", { name: "Registrar infracción" });
    const send = within(form).getByRole("button", { name: "Registrar sanción" });
    expect(send).toBeDisabled();

    await userEvent.selectOptions(within(form).getByLabelText(/Infracción/), "M-9.3-17");
    expect(within(form).getByRole("note")).toHaveTextContent("los sábados no se trabaja");
    expect(within(form).getByRole("status")).toHaveTextContent("US$3,000 (reincidencia ×2)");
    expect(send).toBeEnabled();

    await userEvent.selectOptions(within(form).getByLabelText(/Infracción/), "M-9.1-08");
    expect(send).toBeDisabled(); // faltan las semanas
    await userEvent.type(within(form).getByLabelText(/Semanas/), "3");
    expect(within(form).getByRole("status")).toHaveTextContent("US$3,000");
    expect(send).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });
});
