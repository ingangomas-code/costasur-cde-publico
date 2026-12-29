import { describe, expect, it } from "vitest";
import type { WorkflowEvent } from "../projects/api";
import { canAuthorizeContractor } from "./ContractorAuthorizationPanel";
import { eventDetail, eventTitle } from "./events";
import {
  MAX_LETTER_BYTES,
  emptyNewProjectForm,
  toCreateInput,
  validateNewProject,
} from "./newProjectForm";

const letter = (name = "carta.pdf", size = 2048) => {
  const file = new File(["%PDF-1.4"], name, { type: "application/pdf" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

describe("abrir expediente sobre un activo propio", () => {
  it("exige propiedad y correo del arquitecto; la carta es opcional (se autoriza en la ficha)", () => {
    const errors = validateNewProject(emptyNewProjectForm());
    expect(Object.keys(errors).sort()).toEqual(["architectEmail", "propertyId"]);
  });

  it("rechaza correos inválidos, cartas grandes o de otro formato", () => {
    const base = { ...emptyNewProjectForm("p1"), architectEmail: "arquitecto" };
    expect(validateNewProject({ ...base, letter: letter() })).toHaveProperty("architectEmail");
    const ok = { ...base, architectEmail: "architect.demo@costasur.com" };
    expect(
      validateNewProject({ ...ok, letter: letter("c.pdf", MAX_LETTER_BYTES + 1) }),
    ).toHaveProperty("letter");
    expect(validateNewProject({ ...ok, letter: letter("c.exe") })).toHaveProperty("letter");
    expect(validateNewProject({ ...ok, letter: letter("Carta.PDF") })).toEqual({});
  });

  it("el expediente se llama como la propiedad (sin nombre aparte)", () => {
    const form = {
      ...emptyNewProjectForm("p1"),
      architectEmail: " architect.demo@costasur.com ",
    };
    expect(toCreateInput(form, "Solar Riomar #56 (demo)")).toEqual({
      propertyId: "p1",
      title: "Solar Riomar #56 (demo)",
      projectType: "obra_nueva",
      architectEmail: "architect.demo@costasur.com",
    });
    expect(toCreateInput(form).title).toBe("Proyecto Costasur");
  });
});

describe("autorización del contratista", () => {
  it("solo en inicio de obra (gate de app.authorize_contractor)", () => {
    expect(canAuthorizeContractor("inicio_obra")).toBe(true);
    expect(canAuthorizeContractor("planos_tecnicos")).toBe(false);
    expect(canAuthorizeContractor("obra_activa")).toBe(false);
  });
});

describe("línea de tiempo del propietario", () => {
  const event = (overrides: Partial<WorkflowEvent> & { metadata?: Record<string, unknown> }) => ({
    id: "e1",
    project_id: "p1",
    actor_id: null,
    actor_role: null,
    event_type: "project_update",
    from_state: null,
    to_state: null,
    comment: null,
    visible_to_owner: true,
    created_at: "2026-11-14T10:00:00Z",
    ...overrides,
  });

  it("traduce los tipos de evento", () => {
    expect(eventTitle(event({ event_type: "project_created" }))).toBe("Expediente abierto");
    expect(eventTitle(event({ event_type: "algo_nuevo" }))).toBe("Actividad del expediente");
    expect(eventTitle(event({ event_type: "boundary_confirmed" }))).toBe(
      "Confirmación escrita de límites",
    );
  });

  it("explica el cambio de fase y nunca un porcentaje de avance", () => {
    expect(
      eventDetail(
        event({ metadata: { phase_before: "autorizacion_inicial", phase_after: "anteproyecto" } }),
      ),
    ).toBe("Pasa a Anteproyecto.");
    expect(
      eventDetail(
        event({
          metadata: {
            phase_before: "obra_activa",
            phase_after: "obra_activa",
            progress_before: "30.00",
            progress_after: "38.00",
          },
          comment: null,
        }),
      ),
    ).toBeNull();
    expect(eventDetail(event({ event_type: "review_submitted", comment: "Ok" }))).toBe("Ok");
  });
});
