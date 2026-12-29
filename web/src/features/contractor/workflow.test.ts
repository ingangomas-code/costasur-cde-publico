import { describe, expect, it } from "vitest";
import type { ContractorRequest } from "../works/types";
import {
  blockedReason,
  contractorCardStatus,
  contractorGates,
  emptyWorkflowForm,
  hasOpenStartRequest,
  todayIso,
  validateWorkflowForm,
} from "./workflow";

const request = (overrides: Partial<ContractorRequest>): ContractorRequest => ({
  id: "r1",
  project_id: "p1",
  requested_by: "u1",
  request_type: "inicio_obra",
  status: "submitted",
  requested_date: null,
  description: null,
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-01T10:00:00Z",
  ...overrides,
});

describe("bloqueos por fase del contratista (como el MVP; la BD decide)", () => {
  it("antes de inicio de obra todo está bloqueado", () => {
    for (const phase of ["autorizacion_inicial", "anteproyecto", "planos_tecnicos"] as const) {
      const gates = contractorGates(phase);
      expect(gates).toMatchObject({
        inicio_obra: false,
        inspeccion: false,
        bitacora: false,
        incidencia: false,
      });
    }
  });

  it("en inicio de obra solo se solicita el inicio (y se reportan incidencias)", () => {
    expect(contractorGates("inicio_obra")).toMatchObject({
      inicio_obra: true,
      inspeccion: false,
      bitacora: false,
      incidencia: true,
    });
  });

  it("una solicitud de inicio en trámite bloquea otra", () => {
    const gates = contractorGates("inicio_obra", [request({ status: "in_review" })]);
    expect(gates.inicio_obra).toBe(false);
    expect(gates.startPending).toBe(true);
    expect(blockedReason("inicio_obra", gates)).toMatch(/en revisión/);
  });

  it("una solicitud rechazada permite volver a solicitar", () => {
    const gates = contractorGates("inicio_obra", [request({ status: "rejected" })]);
    expect(gates.inicio_obra).toBe(true);
    expect(hasOpenStartRequest([request({ request_type: "inspeccion_tecnica" })])).toBe(false);
  });

  it("en obra activa se habilitan bitácora, inspecciones e incidencias", () => {
    expect(contractorGates("obra_activa")).toMatchObject({
      inicio_obra: false,
      inspeccion: true,
      bitacora: true,
      incidencia: true,
    });
    expect(blockedReason("bitacora", contractorGates("obra_activa"))).toBeNull();
  });

  it("en archivo no se reportan incidencias", () => {
    expect(contractorGates("archivo").incidencia).toBe(false);
  });

  it("la tarjeta marca «En revisión» con inicio de obra en trámite", () => {
    const label = (status: string) => `[${status}]`;
    expect(contractorCardStatus("aprobado", true, label)).toBe("En revisión");
    expect(contractorCardStatus("pendiente_inspeccion", false, label)).toBe("En revisión");
    expect(contractorCardStatus("obra_activa", false, label)).toBe("[obra_activa]");
  });
});

describe("formulario de operaciones", () => {
  const today = "2026-11-14";

  it("la bitácora exige descripción; el avance estimado es opcional y va de 0 a 100", () => {
    const form = { ...emptyWorkflowForm(), description: "" };
    expect(validateWorkflowForm("bitacora", form, today)).toHaveProperty("description");
    expect(validateWorkflowForm("bitacora", { ...form, description: "Losa" }, today)).toEqual({});
    expect(
      validateWorkflowForm("bitacora", { ...form, description: "Losa", progress: "120" }, today),
    ).toHaveProperty("progress");
    expect(
      validateWorkflowForm("bitacora", { ...form, description: "Losa", progress: "40" }, today),
    ).toEqual({});
  });

  it("no parte del avance del expediente: el campo empieza vacío", () => {
    expect(emptyWorkflowForm().progress).toBe("");
  });

  it("la incidencia exige título y descripción", () => {
    const errors = validateWorkflowForm("incidencia", emptyWorkflowForm(), today);
    expect(Object.keys(errors).sort()).toEqual(["description", "title"]);
  });

  it("las solicitudes no admiten fechas pasadas y la descripción es opcional", () => {
    const form = emptyWorkflowForm();
    expect(validateWorkflowForm("inicio_obra", form, today)).toEqual({});
    expect(
      validateWorkflowForm("inspeccion", { ...form, requestedDate: "2026-11-01" }, today),
    ).toHaveProperty("requestedDate");
  });

  it("todayIso usa la fecha local", () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
