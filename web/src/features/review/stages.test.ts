import { describe, expect, it } from "vitest";
import { DEPARTMENTS, departmentConfig, departmentReviewStage, hasWorksView } from "./departments";
import {
  isAwaitingDecision,
  matchesReviewFilter,
  reviewPhaseLabel,
  reviewStageForPhase,
  stageDocuments,
  STAGE_CATEGORIES,
} from "./stages";

describe("etapa de Revisión Técnica según la fase", () => {
  it("cada fase de revisión tiene su etapa", () => {
    expect(reviewStageForPhase("autorizacion_inicial")).toBe("autorizacion");
    expect(reviewStageForPhase("anteproyecto")).toBe("anteproyecto");
    expect(reviewStageForPhase("planos_tecnicos")).toBe("planos_tecnicos");
  });

  it("fuera de las fases de revisión no hay etapa", () => {
    expect(reviewStageForPhase("inicio_obra")).toBeNull();
    expect(reviewStageForPhase("obra_activa")).toBeNull();
    expect(reviewStageForPhase("archivo")).toBeNull();
  });

  it("la carta solo admite documentos de autorización", () => {
    expect(STAGE_CATEGORIES.autorizacion).toEqual(["autorizacion"]);
    expect(STAGE_CATEGORIES.planos_tecnicos).toContain("electrico");
    expect(STAGE_CATEGORIES.anteproyecto).not.toContain("electrico");
  });
});

describe("filtros de la bandeja de Revisión Técnica", () => {
  const projects = [
    { id: "1", phase: "autorizacion_inicial" as const },
    { id: "2", phase: "anteproyecto" as const },
    { id: "3", phase: "planos_tecnicos" as const },
    { id: "4", phase: "obra_activa" as const },
  ];
  const ids = (filter: Parameters<typeof matchesReviewFilter>[1]) =>
    projects.filter((project) => matchesReviewFilter(project, filter)).map((project) => project.id);

  it("«Todos» muestra todo y cada filtro, su fase", () => {
    expect(ids("Todos")).toEqual(["1", "2", "3", "4"]);
    expect(ids("Carta pendiente")).toEqual(["1"]);
    expect(ids("Anteproyecto")).toEqual(["2"]);
    expect(ids("Planos técnicos")).toEqual(["3"]);
  });

  it("etiqueta la fase con los textos del MVP", () => {
    expect(reviewPhaseLabel("autorizacion_inicial")).toBe("Carta pendiente");
    expect(reviewPhaseLabel("obra_activa")).toBe("Obra activa");
  });
});

describe("documentos de una etapa", () => {
  const documents = [
    {
      id: "a",
      category: "autorizacion" as const,
      current_version: { id: "v1", cde_state: "shared" },
    },
    {
      id: "b",
      category: "electrico" as const,
      current_version: { id: "v2", cde_state: "published" },
    },
    { id: "c", category: "electrico" as const, current_version: null },
    {
      id: "d",
      category: "hidrosanitario" as const,
      current_version: { id: "v3", cde_state: "wip" },
    },
  ];

  it("filtra por categoría y exige versión vigente", () => {
    expect(stageDocuments(documents, ["electrico"]).map((document) => document.id)).toEqual(["b"]);
    expect(stageDocuments(documents, ["autorizacion"]).map((document) => document.id)).toEqual([
      "a",
    ]);
  });

  it("ordena según la lista de categorías de la etapa", () => {
    const ids = stageDocuments(documents, ["hidrosanitario", "electrico", "autorizacion"]).map(
      (document) => document.id,
    );
    expect(ids).toEqual(["d", "b", "a"]);
  });

  it("solo la versión sometida espera decisión", () => {
    expect(documents.map(isAwaitingDecision)).toEqual([true, false, false, false]);
  });
});

describe("departamentos", () => {
  it("Legal valida en cualquier fase abierta", () => {
    expect(departmentReviewStage(DEPARTMENTS.legal, "autorizacion_inicial")).toBe("legal");
    expect(departmentReviewStage(DEPARTMENTS.legal, "obra_activa")).toBe("legal");
    expect(departmentReviewStage(DEPARTMENTS.legal, "archivo")).toBeNull();
  });

  it("las disciplinas revisan solo durante los planos técnicos", () => {
    expect(departmentReviewStage(DEPARTMENTS.electrica, "planos_tecnicos")).toBe("planos_tecnicos");
    expect(departmentReviewStage(DEPARTMENTS.electrica, "anteproyecto")).toBeNull();
    expect(departmentReviewStage(DEPARTMENTS.paisajismo, "obra_activa")).toBeNull();
  });

  it("Mensura y Seguridad no dictaminan: consultan la obra", () => {
    expect(departmentReviewStage(DEPARTMENTS.mensura, "planos_tecnicos")).toBeNull();
    expect(DEPARTMENTS.seguridad.kind).toBe("obra");
    expect(hasWorksView("obra_activa")).toBe(true);
    expect(hasWorksView("anteproyecto")).toBe(false);
  });

  it("una clave desconocida no tiene configuración", () => {
    expect(departmentConfig("revision-tecnica")).toBeNull();
    expect(departmentConfig("electrica")?.categories).toEqual(["electrico"]);
  });
});
