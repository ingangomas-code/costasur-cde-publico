import type { ProjectPhase, ProjectType } from "@cde/shared";

/** La ficha de paneles existe desde planos técnicos en los trámites de paneles solares (R4.2). */
export function showsPanelSpec(project: { project_type: ProjectType; phase: ProjectPhase }) {
  return (
    project.project_type === "paneles_solares" &&
    project.phase !== "autorizacion_inicial" &&
    project.phase !== "anteproyecto"
  );
}
