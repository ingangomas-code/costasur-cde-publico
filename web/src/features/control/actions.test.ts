import { describe, expect, it } from "vitest";
import type { ProjectDetail } from "../projects/api";
import {
  approvalStartsWorks,
  controlStatusOptions,
  incidentActions,
  inspectionActions,
  licenseTransitions,
  requestActions,
  statusNeedsComment,
  worksOpen,
} from "./actions";
import { detailParts } from "./projectDetail";

describe("acciones sobre solicitudes del contratista", () => {
  it("una solicitud enviada se puede pasar a revisión, aprobar o rechazar", () => {
    expect(requestActions({ status: "submitted", request_type: "inicio_obra" })).toEqual([
      "in_review",
      "approved",
      "rejected",
    ]);
  });

  it("solo las inspecciones se programan, y en revisión ya no se vuelve a «en revisión»", () => {
    expect(requestActions({ status: "in_review", request_type: "inspeccion_topografica" })).toEqual(
      ["scheduled", "approved", "rejected"],
    );
    expect(requestActions({ status: "submitted", request_type: "vaciado_hormigon" })).not.toContain(
      "scheduled",
    );
  });

  it("las solicitudes cerradas o programadas no ofrecen acciones", () => {
    for (const status of ["scheduled", "approved", "rejected", "completed", "cancelled"] as const) {
      expect(requestActions({ status, request_type: "inspeccion_tecnica" })).toEqual([]);
    }
  });

  it("aprobar el inicio de obra activa la obra solo en la fase de inicio de obra", () => {
    expect(approvalStartsWorks({ request_type: "inicio_obra", project_phase: "inicio_obra" })).toBe(
      true,
    );
    expect(approvalStartsWorks({ request_type: "inicio_obra", project_phase: "obra_activa" })).toBe(
      false,
    );
    expect(
      approvalStartsWorks({ request_type: "inspeccion_tecnica", project_phase: "inicio_obra" }),
    ).toBe(false);
  });
});

describe("acciones sobre inspecciones, incidencias y licencias", () => {
  it("inspecciones: solicitada → programar; programada → iniciar, completar, cancelar", () => {
    expect(inspectionActions("requested")).toEqual(["schedule", "cancel"]);
    expect(inspectionActions("scheduled")).toEqual(["start", "complete", "cancel"]);
    expect(inspectionActions("in_progress")).toEqual(["complete", "cancel"]);
    expect(inspectionActions("completed")).toEqual([]);
    expect(inspectionActions("cancelled")).toEqual([]);
  });

  it("incidencias: se cierran solo tras resolverse y una cerrada no admite cambios", () => {
    expect(incidentActions("open")).toEqual(["assign", "start", "resolve"]);
    expect(incidentActions("in_progress")).toEqual(["assign", "resolve"]);
    expect(incidentActions("resolved")).toEqual(["close"]);
    expect(incidentActions("closed")).toEqual([]);
  });

  it("licencias: mismas transiciones que app.update_license", () => {
    expect(licenseTransitions("draft")).toEqual(["issued", "revoked"]);
    expect(licenseTransitions("issued")).toEqual(["suspended", "expired", "revoked"]);
    expect(licenseTransitions("suspended")).toEqual(["issued", "expired", "revoked"]);
    expect(licenseTransitions("expired")).toEqual([]);
    expect(licenseTransitions("revoked")).toEqual([]);
  });

  it("la obra se gestiona desde el inicio de obra", () => {
    expect(worksOpen("planos_tecnicos")).toBe(false);
    expect(worksOpen("inicio_obra")).toBe(true);
    expect(worksOpen("obra_activa")).toBe(true);
    expect(worksOpen("archivo")).toBe(false);
  });
});

describe("estado operativo", () => {
  it("en obra activa ofrece los otros tres estados", () => {
    expect(
      controlStatusOptions({ phase: "obra_activa", operational_status: "obra_activa" }),
    ).toEqual(["critica", "paralizada", "finalizada"]);
  });

  it("fuera de la obra no ofrece cambios", () => {
    expect(
      controlStatusOptions({ phase: "planos_tecnicos", operational_status: "en_revision" }),
    ).toEqual([]);
  });

  it("todo cambio salvo volver a obra activa pide motivo", () => {
    expect(statusNeedsComment("obra_activa")).toBe(false);
    expect(statusNeedsComment("paralizada")).toBe(true);
  });
});

describe("ficha del expediente", () => {
  it("acepta la forma anidada de la API de la Ola 1", () => {
    const detail = {
      project: {
        id: "p1",
        property: {
          id: "a1",
          name: "Villa Punta Aguila I #51 (demo)",
          property_code: "DEMO-VILLA-001",
        },
        members: [{ id: "m1", user_id: "u1", status: "active" }],
        summary: { open_incidents: 1 },
      },
    } as unknown as ProjectDetail;
    const parts = detailParts(detail);
    expect(parts.property?.name).toBe("Villa Punta Aguila I #51 (demo)");
    expect(parts.members).toHaveLength(1);
    expect(parts.summary.open_incidents).toBe(1);
  });
});
