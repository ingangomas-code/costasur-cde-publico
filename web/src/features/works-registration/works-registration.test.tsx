import type { WorksRegistration, WorksRegistrationStatus } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { showsWorksRegistration, todayInSantoDomingo } from "./labels";
import { WorksRegistrationCard } from "./WorksRegistrationCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/registro-obra`;

const filled: WorksRegistration = {
  work_type: "remodelacion_anexos",
  estimated_end_date: "2027-09-30",
  contractor_tax_id: "1-00-00000-1",
  contractor_representative: "Ing. Tomás Rivas Almonte",
  platform_code: "PC-2026-0042",
  owner_accepted_at: "2026-11-20T14:00:00Z",
  contractor_accepted_at: null,
  no_objection_at: null,
  no_objection_note: null,
  site_meeting_on: null,
  induction_on: null,
  license_id: null,
  scope_description: null,
  scope_validated_at: null,
  updated_at: "2026-11-20T14:00:00Z",
};

function statusWith(overrides: Partial<WorksRegistrationStatus> = {}): WorksRegistrationStatus {
  return {
    registration: filled,
    default_work_type: "remodelacion_anexos",
    contractor_assigned: true,
    induction_required: false,
    has_schedule: true,
    has_fee_receipt: false,
    missing: ["Comprobante de la tasa de licencia", "Aceptación del contratista"],
    fee_reference_rd: 1000,
    validity_months: 12,
    minor_works: false,
    platform_url: null,
    ...overrides,
  };
}

describe("Registro de Obra 01.05 (R3.1)", () => {
  it("dónde aparece: inicio de obra y después, como consulta", () => {
    expect(showsWorksRegistration({ phase: "planos_tecnicos" })).toBe(false);
    expect(showsWorksRegistration({ phase: "inicio_obra" })).toBe(true);
    expect(showsWorksRegistration({ phase: "obra_activa" })).toBe(true);
  });

  it("hoy es la fecha de Casa de Campo, no la de UTC", () => {
    // 22/11 a las 02:00 UTC todavía es 21/11 en Santo Domingo (UTC−4).
    expect(todayInSantoDomingo(new Date("2026-11-22T02:00:00Z"))).toBe("2026-11-21");
  });

  it("el contratista llena los datos y acepta; ve lo que falta", async () => {
    mockApi({ [URL]: statusWith() });
    const { container } = renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="contratista" />,
      { session: fakeSession(["contratista"]) },
    );
    const form = await screen.findByRole("form", { name: "Datos del Registro de Obra" });
    expect(within(form).getByLabelText(/Representante/)).toHaveValue("Ing. Tomás Rivas Almonte");
    expect(screen.getByText(/Ya hay aceptaciones/)).toBeInTheDocument();
    expect(screen.getByText("Tasa de licencia de obra · RD$1,000")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Acepto el Registro de Obra" })).toBeEnabled();
    const pending = screen.getByRole("list", { name: "Pendientes del registro" });
    expect(within(pending).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Emitir licencia/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("form", { name: /Registrar:/ })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("el propietario no edita los datos; si ya aceptó, no vuelve a ver el botón", async () => {
    mockApi({ [URL]: statusWith() });
    renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="propietario" />,
      { session: fakeSession(["propietario"]) },
    );
    expect(await screen.findByText("Remodelación / anexos")).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Datos del Registro de Obra" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Acepto el Registro de Obra" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Subir comprobante" })).toBeInTheDocument();
  });

  it("mantenimiento: descripción de los trabajos y alcance validado por Control", async () => {
    mockApi({
      [URL]: statusWith({
        minor_works: true,
        validity_months: 3,
        default_work_type: "mantenimiento",
        registration: { ...filled, work_type: "mantenimiento", contractor_accepted_at: null },
      }),
    });
    const { unmount } = renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="contratista" />,
      { session: fakeSession(["contratista"]) },
    );
    expect(
      await screen.findByLabelText(/Descripción detallada de los trabajos/),
    ).toBeInTheDocument();
    unmount();

    mockApi({ [URL]: statusWith({ minor_works: true, registration: filled }) });
    renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="control" />,
      { session: fakeSession(["control_obras"]) },
    );
    expect(
      await screen.findByRole("form", { name: "Registrar: Alcance de mantenimiento validado" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Registrar: Reunión de inicio en sitio" }),
    ).not.toBeInTheDocument();
  });

  it("Control de Obras registra sus comprobaciones y emite la licencia solo con todo completo", async () => {
    mockApi({ [URL]: statusWith({ induction_required: true }) });
    const { container, unmount } = renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="control" />,
      { session: fakeSession(["control_obras"]) },
    );
    expect(
      await screen.findByRole("form", { name: "Registrar: No objeción interna" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Registrar: Reunión de inicio en sitio" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("form", { name: "Registrar: Inducción del contratista" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Emitir licencia e iniciar obra" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Subir comprobante" })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    mockApi({ [URL]: statusWith({ missing: [], has_fee_receipt: true }) });
    renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="inicio_obra" audience="control" />,
      { session: fakeSession(["control_obras"]) },
    );
    const issue = await screen.findByRole("button", { name: "Emitir licencia e iniciar obra" });
    expect(issue).toBeEnabled();
    await userEvent.click(issue);
    expect(await screen.findByText("No fue posible emitir la licencia")).toBeInTheDocument();
  });

  it("en obra activa, un expediente sin registro (anterior a R3.1) no muestra la tarjeta", async () => {
    mockApi({ [URL]: statusWith({ registration: null }) });
    renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="obra_activa" audience="propietario" />,
      { session: fakeSession(["propietario"]) },
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("region", { name: "Registro de Obra" })).not.toBeInTheDocument();
  });

  it("en obra activa, con registro, queda como ficha de consulta con la licencia", async () => {
    mockApi({
      [URL]: statusWith({
        registration: {
          ...filled,
          contractor_accepted_at: "2026-11-21T14:00:00Z",
          license_id: "l-1",
        },
        missing: [],
      }),
    });
    renderWithProviders(
      <WorksRegistrationCard projectId={PROJECT} phase="obra_activa" audience="contratista" />,
      { session: fakeSession(["contratista"]) },
    );
    expect(await screen.findByText("Licencia emitida")).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Datos del Registro de Obra" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Pendientes del registro" })).not.toBeInTheDocument();
  });
});
