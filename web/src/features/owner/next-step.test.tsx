import type { WorksRegistrationStatus } from "@cde/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { OwnerNextStep } from "./OwnerNextStep";

const URL = "/api/projects/p-1/registro-obra";
const base: WorksRegistrationStatus = {
  registration: null,
  default_work_type: "obra_nueva",
  contractor_assigned: false,
  induction_required: false,
  has_schedule: false,
  has_fee_receipt: false,
  missing: [],
  fee_reference_rd: 0,
  validity_months: 12,
  minor_works: false,
  platform_url: null,
} as unknown as WorksRegistrationStatus;

describe("siguiente paso del propietario en inicio de obra", () => {
  it("sin contratista: le toca autorizarlo, con enlace a la tarjeta", async () => {
    mockApi({ [URL]: base });
    renderWithProviders(<OwnerNextStep projectId="p-1" phase="inicio_obra" />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText(/Le toca: Autorice a su contratista/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Autorizar contratista/ })).toHaveAttribute(
      "href",
      "#contratista",
    );
  });

  it("el contratista ya aceptó el 01.05: le toca aceptarlo a él", async () => {
    mockApi({
      [URL]: {
        ...base,
        contractor_assigned: true,
        registration: { contractor_accepted_at: "2026-11-20T10:00:00Z", owner_accepted_at: null },
      },
    });
    renderWithProviders(<OwnerNextStep projectId="p-1" phase="inicio_obra" />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText(/Le toca: Su contratista aceptó/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Aceptar el Registro de Obra/ })).toHaveAttribute(
      "href",
      "#registro-obra",
    );
  });

  it("en otras fases, el paso general del trámite", () => {
    renderWithProviders(<OwnerNextStep projectId="p-1" phase="obra_activa" />, {
      session: fakeSession(["propietario"]),
    });
    expect(screen.getByText(/Control de Obras inspecciona/)).toBeInTheDocument();
  });
});
