import type { ModificationState } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { architectGates, canUploadSheet, SHEETS } from "../architect/plans";
import { departmentConfig, departmentReviewStage } from "../review/departments";
import { reviewStageForPhase } from "../review/stages";
import { ModificationCard } from "./ModificationCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/modificaciones`;

const base: ModificationState = {
  can_modify: true,
  can_escalate: false,
  open: null,
  open_list: [],
  history: [],
  scope_alert: null,
};
const openItem: NonNullable<ModificationState["open"]> = {
  id: "m-1",
  reason: "Ampliar la terraza posterior",
  opened_at: "2026-11-20T14:00:00Z",
  requested_by_me: true,
  documents: [
    {
      document_id: "d-1",
      title: "Planos arquitectónicos",
      category: "arquitectonico",
      version_number: 2,
      cde_state: "shared",
    },
  ],
};
const open: ModificationState = { ...base, open: openItem, open_list: [openItem] };

describe("modificaciones con obra iniciada (R3.4)", () => {
  it("con una modificación abierta se revisa en «modificacion» y el arquitecto carga planos", () => {
    expect(reviewStageForPhase("obra_activa")).toBeNull();
    expect(reviewStageForPhase("obra_activa", true)).toBe("modificacion");
    expect(reviewStageForPhase("planos_tecnicos", true)).toBe("planos_tecnicos");
    const electrica = departmentConfig("electrica")!;
    expect(departmentReviewStage(electrica, "obra_activa")).toBeNull();
    expect(departmentReviewStage(electrica, "obra_activa", true)).toBe("modificacion");
    expect(architectGates("obra_activa").planosTecnicos).toBe(false);
    expect(architectGates("obra_activa", true).planosTecnicos).toBe(true);
    const structural = SHEETS.planos_tecnicos.find((s) => s.category === "estructural")!;
    expect(canUploadSheet(structural, "obra_activa", true)).toBe(true);
    expect(canUploadSheet(structural, "obra_activa")).toBe(false);
  });

  it("quien tramita la pide con un botón y un motivo", async () => {
    mockApi({ [URL]: base });
    const { container } = renderWithProviders(
      <ModificationCard projectId={PROJECT} audience="tramita" />,
      { session: fakeSession(["arquitecto"]) },
    );
    await userEvent.click(await screen.findByRole("button", { name: "Solicitar modificación" }));
    const form = screen.getByRole("form", { name: "Solicitar modificación" });
    const send = within(form).getByRole("button", { name: "Solicitar modificación" });
    expect(send).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/Motivo/), "Ampliar la terraza");
    expect(send).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("abierta: planos en revisión; Arquitectura rechaza con motivo; con planos no se retira", async () => {
    mockApi({ [URL]: open });
    const { container, unmount } = renderWithProviders(
      <ModificationCard projectId={PROJECT} audience="revision" />,
      { session: fakeSession(["revision_tecnica"]) },
    );
    const list = await screen.findByRole("list", { name: "Planos de la modificación" });
    expect(within(list).getByText("Planos arquitectónicos · v2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rechazar la modificación" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Motivo del rechazo de la modificación"), "Altura");
    expect(screen.getByRole("button", { name: "Rechazar la modificación" })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    mockApi({ [URL]: open });
    renderWithProviders(<ModificationCard projectId={PROJECT} audience="tramita" />, {
      session: fakeSession(["arquitecto"]),
    });
    await screen.findByText("Ampliar la terraza posterior");
    expect(
      screen.queryByRole("button", { name: "Retirar la modificación" }),
    ).not.toBeInTheDocument();
  });

  it("mantenimiento: cambiar a trámite mayor con tipo y motivo", async () => {
    mockApi({ [URL]: { ...base, can_modify: false, can_escalate: true } });
    renderWithProviders(<ModificationCard projectId={PROJECT} audience="tramita" />, {
      session: fakeSession(["propietario"]),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Cambiar a trámite mayor" }));
    const form = screen.getByRole("form", { name: "Cambiar a trámite mayor" });
    const type = within(form).getByLabelText(/Nuevo tipo de trámite/);
    expect(
      within(type)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toHaveLength(3);
    expect(within(form).getByRole("button", { name: "Cambiar a trámite mayor" })).toBeDisabled();
  });

  it("mantenimiento: Control alerta el exceso de alcance; con la alerta, la obra queda paralizada", async () => {
    mockApi({ [URL]: { ...base, can_modify: false, can_escalate: true } });
    const { container, unmount } = renderWithProviders(
      <ModificationCard projectId={PROJECT} audience="control" />,
      { session: fakeSession(["control_obras"]) },
    );
    const form = await screen.findByRole("form", {
      name: "Alertar que el alcance excede el mantenimiento",
    });
    const send = within(form).getByRole("button", { name: "Alertar y paralizar" });
    expect(send).toBeDisabled();
    await userEvent.type(
      within(form).getByLabelText("Qué excede el mantenimiento"),
      "Muros nuevos",
    );
    expect(send).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    mockApi({
      [URL]: {
        ...base,
        can_modify: false,
        can_escalate: true,
        scope_alert: { note: "Muros nuevos", flagged_at: "2026-11-21T10:00:00Z" },
      },
    });
    renderWithProviders(<ModificationCard projectId={PROJECT} audience="control" />, {
      session: fakeSession(["control_obras"]),
    });
    expect(await screen.findByText(/paralizó la obra/)).toHaveTextContent("Muros nuevos");
    expect(
      screen.queryByRole("form", { name: "Alertar que el alcance excede el mantenimiento" }),
    ).not.toBeInTheDocument();
  });

  it("sin nada que hacer ni historial, quien solo consulta no ve la tarjeta", async () => {
    mockApi({ [URL]: { ...base, can_modify: false } });
    renderWithProviders(<ModificationCard projectId={PROJECT} audience="lectura" />, {
      session: fakeSession(["control_obras"]),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Modificaciones del proyecto" }),
    ).not.toBeInTheDocument();
  });
});
