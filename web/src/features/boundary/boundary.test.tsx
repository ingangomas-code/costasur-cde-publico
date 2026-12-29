import type { BoundaryStatus, BoundaryValidation } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { BoundaryCard } from "./BoundaryCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/limites`;

const none = {
  request: false,
  confirm_limit: false,
  submit_proposal: false,
  evaluate: false,
  decide_annex: false,
  withdraw: false,
};

const base: BoundaryStatus = {
  villa_point: true,
  required: true,
  confirmed: false,
  has_survey_plan: false,
  proposal_plan_ready: false,
  survey_document_id: null,
  proposal_document_id: null,
  can: none,
  active: null,
  history: [],
};

const validation: BoundaryValidation = {
  id: "v-1",
  project_id: PROJECT,
  status: "solicitada",
  round: 1,
  requested_at: "2026-11-22T10:00:00Z",
  request_note: null,
  limit_kind: null,
  limit_note: null,
  limit_confirmed_at: null,
  proposal_outside: null,
  proposal_description: null,
  proposal_submitted_at: null,
  evaluation_decision: null,
  evaluation_note: null,
  evaluated_at: null,
  annex_decision: null,
  annex_area_m2: null,
  annex_note: null,
  annex_decided_at: null,
  confirmation_code: null,
  confirmation_note: null,
  confirmed_at: null,
  closed_at: null,
};

function renderCard(status: BoundaryStatus) {
  mockApi({ [URL]: status });
  return renderWithProviders(<BoundaryCard projectId={PROJECT} />, {
    session: fakeSession(["arquitecto"]),
  });
}

describe("validación de límites del título (R4.4)", () => {
  it("punto de villa obligatoria: lo explica y quien tramita la solicita", async () => {
    const { container } = renderCard({ ...base, can: { ...none, request: true } });
    expect(await screen.findByText(/el anteproyecto no cierra/)).toBeInTheDocument();
    expect(screen.getByText("Obligatoria")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Solicitar validación" })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("en un solar sin nada en curso ni permiso, no se muestra", async () => {
    renderCard({ ...base, villa_point: false, required: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Validación de límites del título" }),
    ).not.toBeInTheDocument();
  });

  it("Mensura: sin levantamiento lo sube; con él confirma huella o recuadro", async () => {
    const { unmount } = renderCard({
      ...base,
      active: validation,
      can: { ...none, confirm_limit: true },
    });
    expect(await screen.findByRole("button", { name: "Subir levantamiento" })).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Confirmar el límite del título" }),
    ).not.toBeInTheDocument();
    unmount();
    renderCard({
      ...base,
      has_survey_plan: true,
      active: validation,
      can: { ...none, confirm_limit: true },
    });
    const form = await screen.findByRole("form", { name: "Confirmar el límite del título" });
    const kinds = within(within(form).getByLabelText("Límite"))
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(kinds).toEqual(["Huella de la vivienda", "Recuadro que encierra la casa"]);
  });

  it("propuesta: exige el plano y describir lo que queda fuera", async () => {
    const active = {
      ...validation,
      status: "limite_confirmado" as const,
      limit_kind: "huella" as const,
    };
    const { unmount } = renderCard({
      ...base,
      active,
      can: { ...none, submit_proposal: true },
    });
    const form = await screen.findByRole("form", { name: "Someter la propuesta de límites" });
    expect(within(form).getByRole("button", { name: "Someter propuesta" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Subir plano" })).toBeInTheDocument();
    unmount();

    renderCard({
      ...base,
      active,
      proposal_plan_ready: true,
      proposal_document_id: "doc-plan",
      can: { ...none, submit_proposal: true },
    });
    const ready = await screen.findByRole("form", { name: "Someter la propuesta de límites" });
    // Con el plano ya cargado: se ve desde la tarjeta y se sube una versión nueva, no otro.
    expect(screen.getByRole("button", { name: "Ver plano propuesto" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Subir nueva versión del plano" }),
    ).toBeInTheDocument();
    await userEvent.selectOptions(within(ready).getByLabelText(/queda fuera del límite\?/), "si");
    const send = within(ready).getByRole("button", { name: "Someter propuesta" });
    expect(send).toBeDisabled();
    await userEvent.type(within(ready).getByLabelText(/Qué queda fuera/), "Terraza de 3 m");
    expect(send).toBeEnabled();
  });

  it("Arquitectura: con algo fuera no hay «procede»; el Directorio decide el área anexa", async () => {
    const submitted = {
      ...validation,
      status: "propuesta_sometida" as const,
      limit_kind: "huella" as const,
      proposal_outside: true,
      proposal_description: "Terraza",
      proposal_submitted_at: "2026-11-22T11:00:00Z",
    };
    const { unmount } = renderCard({
      ...base,
      active: submitted,
      can: { ...none, evaluate: true },
    });
    const group = await screen.findByRole("group", { name: "Evaluar la propuesta de límites" });
    expect(within(group).queryByRole("button", { name: /Procede/ })).not.toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "Evaluar área anexa" })).toBeDisabled();
    unmount();

    renderCard({
      ...base,
      active: { ...submitted, status: "evaluacion_anexa", evaluation_note: "Evaluar compra" },
      can: { ...none, decide_annex: true },
    });
    const annex = await screen.findByRole("group", { name: "Decidir el área anexa" });
    expect(within(annex).getByRole("button", { name: "Aprobar área anexa" })).toBeDisabled();
    expect(screen.getByText(/se gestiona fuera del CDE/)).toBeInTheDocument();
  });

  it("confirmada: queda la confirmación escrita en el historial", async () => {
    renderCard({
      ...base,
      confirmed: true,
      history: [
        {
          ...validation,
          status: "confirmada",
          limit_kind: "recuadro",
          confirmation_code: "VL-X-1",
          confirmation_note: "Dentro del recuadro",
          confirmed_at: "2026-11-22T12:00:00Z",
        },
      ],
    });
    const list = await screen.findByRole("list", { name: "Validaciones anteriores" });
    expect(list).toHaveTextContent("Confirmación escrita VL-X-1");
    expect(list).toHaveTextContent("Recuadro que encierra la casa · Dentro del recuadro");
    expect(screen.getByText("Confirmada")).toBeInTheDocument();
  });
});
