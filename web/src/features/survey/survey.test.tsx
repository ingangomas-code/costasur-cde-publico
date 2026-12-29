import type { SurveyAgendaItem, SurveyPoint, SurveyRequest, SurveyStatus } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { deadlineText, showsSurvey, todayInSantoDomingo } from "./labels";
import { SurveyAgendaCard } from "./SurveyAgendaCard";
import { SurveyCard } from "./SurveyCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/mensura`;
const today = todayInSantoDomingo();

const request = (overrides: Partial<SurveyRequest> = {}): SurveyRequest => ({
  id: "r-1",
  status: "solicitada",
  requested_at: "2026-11-01T14:00:00Z",
  requested_for: "2026-11-20",
  details: "Excavación terminada.",
  short_notice: false,
  response_due: "2026-11-14",
  business_days_left: -4,
  scheduled_on: null,
  extraordinary: null,
  result: null,
  result_at: null,
  findings: null,
  escalated_at: null,
  escalation_note: null,
  proceed_at: null,
  proceed_note: null,
  ...overrides,
});

const point = (
  key: string,
  name: string,
  state: SurveyPoint["state"],
  req: SurveyRequest | null = null,
  separate = false,
): SurveyPoint => ({
  checkpoint_key: key,
  name,
  source: "Manual §6",
  separate,
  state,
  request: req,
});

const status: SurveyStatus = {
  notice_days: 10,
  earliest_date: "2099-01-15",
  points: [
    point(
      "limites_npt",
      "Límites y NPT",
      "verificada",
      request({ status: "realizada", result: "conforme" }),
    ),
    point("excavacion_relleno", "Excavación y relleno", "sin_confirmar", request()),
    point("losas", "Losas", "pendiente"),
    point(
      "techo",
      "Techo",
      "escalada",
      request({ id: "r-2", escalated_at: "2026-11-21T10:00:00Z" }),
    ),
    point(
      "niveles",
      "Niveles",
      "programada",
      request({ id: "r-3", status: "programada", scheduled_on: today, business_days_left: null }),
    ),
    point("acceso_vehicular", "Acceso vehicular", "pendiente", null, true),
  ],
  missing: [],
};

function renderCard(audience: "contratista" | "control" | "mensura" | "lectura", data = status) {
  mockApi({ [URL]: data });
  return renderWithProviders(<SurveyCard projectId={PROJECT} audience={audience} />, {
    session: fakeSession(["contratista"]),
  });
}

describe("Mensura: puntos de control (R3.2)", () => {
  it("dónde aparece y cómo se dice el plazo", () => {
    expect(showsSurvey({ phase: "inicio_obra" })).toBe(false);
    expect(showsSurvey({ phase: "obra_activa" })).toBe(true);
    expect(deadlineText(3)).toBe("faltan 3 días hábiles");
    expect(deadlineText(0)).toBe("vence hoy");
    expect(deadlineText(-1)).toBe("vencida hace 1 día hábil");
  });

  it("el contratista solicita (con aviso si hay poca antelación) y escala lo vencido", async () => {
    const { container } = renderCard("contratista");
    const sequence = await screen.findByRole("list", {
      name: "Puntos de control en orden de obra",
    });
    expect(within(sequence).getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("1 de 5")).toBeInTheDocument();
    expect(screen.getAllByText(/vencida hace 4 días hábiles/).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: "Pedir autorización: Excavación y relleno" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Programar/ })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Solicitar: Losas" }));
    const form = screen.getByRole("form", { name: "Solicitar inspección: Losas" });
    const send = within(form).getByRole("button", { name: "Solicitar inspección" });
    expect(send).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/Qué se verifica/), "Encofrado listo");
    expect(send).toBeEnabled();
    const date = within(form).getByLabelText(/Fecha deseada/);
    await userEvent.clear(date);
    await userEvent.type(date, "2099-01-02");
    expect(within(form).getByRole("status")).toHaveTextContent(/menos de 10 días hábiles/);
  });

  it("Mensura programa lo pedido y registra el resultado de lo programado para hoy", async () => {
    renderCard("mensura");
    expect(
      await screen.findByRole("button", { name: "Programar: Excavación y relleno" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Programar: Techo" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Registrar resultado: Niveles" }));
    const form = screen.getByRole("form", { name: "Registrar resultado: Niveles" });
    const send = within(form).getByRole("button", { name: "Registrar resultado" });
    expect(send).toBeEnabled();
    await userEvent.selectOptions(within(form).getByLabelText(/Resultado/), "no_conforme");
    expect(send).toBeDisabled(); // no conforme exige observaciones
  });

  it("Mensura reprograma una inspección futura; el mismo día no deja guardar", async () => {
    const future = "2099-03-10";
    renderCard("mensura", {
      ...status,
      points: status.points.map((p) =>
        p.checkpoint_key === "niveles"
          ? {
              ...p,
              request: { ...p.request!, scheduled_on: future, requested_for: "2099-03-01" },
            }
          : p,
      ),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Reprogramar: Niveles" }));
    const form = screen.getByRole("form", { name: "Reprogramar inspección: Niveles" });
    const send = within(form).getByRole("button", { name: "Reprogramar" });
    expect(send).toBeDisabled(); // misma fecha
    const date = within(form).getByLabelText(/Nueva fecha/);
    await userEvent.clear(date);
    await userEvent.type(date, "2099-03-15"); // domingo
    // Domingo: aviso claro y confirmación de que se coordinó con el contratista.
    expect(within(form).getByRole("alert")).toHaveTextContent(/domingo/);
    expect(send).toBeDisabled();
    await userEvent.click(within(form).getByLabelText("Lo coordiné con el contratista"));
    expect(send).toBeEnabled();
    expect(within(form).getByText(/queda como inspección extraordinaria/)).toBeInTheDocument();
    // Antes de lo que pidió el contratista: también avisa.
    await userEvent.clear(date);
    await userEvent.type(date, "2099-02-25");
    expect(within(form).getByRole("alert")).toHaveTextContent(/El contratista pidió la inspección/);
  });

  it("Control solo autoriza lo escalado; el propietario solo consulta", async () => {
    const { unmount } = renderCard("control");
    expect(
      await screen.findByRole("button", { name: "Autorizar a proceder: Techo" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Solicitar|Programar|Pedir/ }),
    ).not.toBeInTheDocument();
    unmount();
    renderCard("lectura");
    await screen.findByText("Límites y NPT");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("un trámite sin puntos de control no muestra la tarjeta", async () => {
    renderCard("contratista", { ...status, points: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Puntos de control de Mensura" }),
    ).not.toBeInTheDocument();
  });

  it("la agenda de Mensura marca lo que está fuera de plazo", async () => {
    const item = (overrides: Partial<SurveyAgendaItem>): SurveyAgendaItem => ({
      request_id: "r-1",
      project_id: "p-1",
      project_code: "CDE-DEMO-001",
      checkpoint_key: "losas",
      checkpoint_name: "Losas",
      state: "solicitada",
      requested_at: "2026-11-10T10:00:00Z",
      requested_for: "2026-11-30",
      response_due: "2026-11-24",
      business_days_left: 2,
      scheduled_on: null,
      short_notice: false,
      ...overrides,
    });
    mockApi({
      "/api/mensura/agenda": {
        items: [
          item({ request_id: "a", state: "sin_confirmar", business_days_left: -3 }),
          item({ request_id: "b" }),
        ],
      },
    });
    const { container } = renderWithProviders(
      <SurveyAgendaCard projectBase="/mensura/proyectos" />,
      {
        session: fakeSession(["mensura"]),
      },
    );
    expect(await screen.findByText("1 fuera de plazo")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "CDE-DEMO-001 · Losas" })[0]).toHaveAttribute(
      "href",
      "/mensura/proyectos/p-1",
    );
    expect(screen.getByText(/vencida hace 3 días hábiles/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
