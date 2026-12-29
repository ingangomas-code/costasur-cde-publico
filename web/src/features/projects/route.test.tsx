import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { approvalEffect } from "../review/stages";
import { phasesForTrack } from "./labels";
import { PhaseStepper } from "./PhaseStepper";

describe("ruta del expediente por vía", () => {
  it("cada vía recorre solo sus fases", () => {
    expect(phasesForTrack("mayor")).toContain("revision_tecnica");
    expect(phasesForTrack("paneles")).toEqual([
      "autorizacion_inicial",
      "planos_tecnicos",
      "inicio_obra",
      "obra_activa",
      "cierre",
      "archivo",
    ]);
    expect(phasesForTrack("registro")).toEqual([
      "autorizacion_inicial",
      "inicio_obra",
      "obra_activa",
      "cierre",
      "archivo",
    ]);
  });

  it("en paneles no marca como completadas el anteproyecto ni el Comité", () => {
    render(<PhaseStepper phase="inicio_obra" track="paneles" />);
    const steps = within(screen.getByRole("list", { name: "Fases del expediente" }));
    expect(steps.queryByText("Anteproyecto")).not.toBeInTheDocument();
    expect(steps.queryByText("Comité de Diseño")).not.toBeInTheDocument();
    expect(steps.getAllByText("(completada)")).toHaveLength(2); // autorización y planos técnicos
  });

  it("aprobar la carta dice a qué fase pasa según la vía", () => {
    expect(approvalEffect("autorizacion", "mayor")).toMatch(/a anteproyecto/);
    expect(approvalEffect("autorizacion", "paneles")).toMatch(/a planos técnicos/);
    expect(approvalEffect("autorizacion", "registro")).toMatch(/a inicio de obra/);
  });
});
