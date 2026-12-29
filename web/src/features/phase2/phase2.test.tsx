import type { ExecutiveAreasResponse, ProjectPermitsResponse } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ExecutiveAreasCard, PermitsCard, showsExecutiveAreas, showsPermits } from "./Phase2Cards";

const PROJECT = "p-1";

describe("Fase 2 (R2.4)", () => {
  it("dónde aparece: programa de áreas y permisos solo en la vía mayor, desde planos técnicos", () => {
    expect(showsExecutiveAreas({ procedure_track: "mayor", phase: "planos_tecnicos" })).toBe(true);
    expect(showsExecutiveAreas({ procedure_track: "paneles", phase: "planos_tecnicos" })).toBe(
      false,
    );
    expect(showsPermits({ procedure_track: "mayor", phase: "anteproyecto" })).toBe(false);
    expect(showsPermits({ procedure_track: "mayor", phase: "obra_activa" })).toBe(true);
    // Paneles y mantenimiento no piden licencia del MIVHED, Ayuntamiento ni Ambiente.
    expect(showsPermits({ procedure_track: "paneles", phase: "planos_tecnicos" })).toBe(false);
    expect(showsPermits({ procedure_track: "registro", phase: "obra_activa" })).toBe(false);
  });

  it("el programa de áreas avisa si vuelve a anteproyecto", async () => {
    const before: ExecutiveAreasResponse = {
      declared: null,
      baseline: { huella_m2: 520, construccion_total_m2: 885 },
      thresholdPct: 10,
    };
    mockApi({
      [`/api/projects/${PROJECT}/areas-ejecutivas`]: before,
    });
    const { container } = renderWithProviders(
      <ExecutiveAreasCard projectId={PROJECT} canDeclare />,
      { session: fakeSession(["arquitecto"]) },
    );
    expect(await screen.findByText(/520 m² huella · 885 m² total/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    const form = screen.getByRole("form", { name: "Programa de áreas" });
    const send = within(form).getByRole("button", { name: "Declarar programa de áreas" });
    expect(send).toBeDisabled();
    await userEvent.type(within(form).getByLabelText(/Huella/), "520");
    await userEvent.type(within(form).getByLabelText(/Construcción total/), "1000");
    expect(send).toBeEnabled();
  });

  it("los permisos: estado de cada uno; quien no es el propietario no los edita", async () => {
    const permits: ProjectPermitsResponse = {
      permits: [
        {
          permit_key: "mivhed",
          name: "Licencia de construcción",
          institution: "MIVHED",
          note: null,
          status: "presentado",
          document_id: "d-1",
          document_title: "Licencia de construcción",
          comment: null,
          updated_at: "2026-11-21T10:00:00Z",
        },
        {
          permit_key: "medio_ambiente",
          name: "Autorización ambiental",
          institution: "Medio Ambiente",
          note: "Solo si el proyecto la requiere",
          status: "pendiente",
          document_id: null,
          document_title: null,
          comment: null,
          updated_at: null,
        },
      ],
    };
    mockApi({ [`/api/projects/${PROJECT}/permisos`]: permits });
    const { container, unmount } = renderWithProviders(
      <PermitsCard projectId={PROJECT} canEdit={false} />,
      { session: fakeSession(["revision_tecnica"]) },
    );
    const list = await screen.findByRole("list", { name: "Permisos de instituciones" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("1 de 2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Subir constancia/ })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    renderWithProviders(<PermitsCard projectId={PROJECT} canEdit />, {
      session: fakeSession(["propietario"]),
    });
    await screen.findByRole("list", { name: "Permisos de instituciones" });
    await userEvent.click(
      screen.getByRole("button", { name: "No aplica: Autorización ambiental" }),
    );
    const why = screen.getByRole("form", { name: /Por qué no aplica: Autorización ambiental/ });
    expect(within(why).getByRole("button", { name: "Guardar" })).toBeDisabled();
  });
});
