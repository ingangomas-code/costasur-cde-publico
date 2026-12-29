import type { MetricsOverview, Project } from "@cde/shared";
import type { ProjectRow } from "../../features/projects/ProjectsTable";

/*
 * Datos ILUSTRATIVOS solo para la vista previa del sistema de diseño (/_ui, modo persona).
 * Ninguna pantalla de trabajo los usa: allí todo sale de la API.
 */

export const sampleProject: Project = {
  id: "ui-project",
  property_id: "ui-property",
  project_code: "CDE-DEMO-001",
  title: "Punta Aguila I #51 (demo) — Expediente Integral",
  project_type: "obra_nueva",
  procedure_track: "mayor",
  norm_version: "CSD-PLD-POL-01.02 VR.4",
  phase: "obra_activa",
  cde_status: "shared",
  operational_status: "obra_activa",
  progress_percent: "38",
  created_by: "ui",
  start_date: "2026-06-15",
  target_end_date: "2027-04-30",
  created_at: "2026-05-02T12:00:00Z",
  updated_at: "2026-09-18T12:00:00Z",
};

export const sampleProjects: ProjectRow[] = [
  { ...sampleProject, property_name: "Villa Punta Aguila I #51 (demo)" },
  {
    id: "p2",
    project_code: "CDE-DEMO-002",
    title: "Riomar #56 (demo) — Vivienda unifamiliar",
    project_type: "obra_nueva",
    phase: "anteproyecto",
    operational_status: "en_revision",
    property_name: "Solar Riomar #56 (demo)",
  },
  {
    id: "p3",
    project_code: "CDE-DEMO-003",
    title: "Los Mangos #53 (demo) — Ampliación de terraza",
    project_type: "remodelacion",
    phase: "inicio_obra",
    operational_status: "pendiente_inspeccion",
    property_name: "Villa Los Mangos #53 (demo)",
  },
  {
    id: "p4",
    project_code: "CDE-DEMO-004",
    title: "Las Palmas #54 (demo) — Remodelación de cubierta",
    project_type: "remodelacion",
    phase: "obra_activa",
    operational_status: "critica",
    property_name: "Villa Las Palmas #54 (demo)",
  },
  {
    id: "p5",
    project_code: "CDE-DEMO-005",
    title: "Dye Fore #55 (demo) — Área anexa (piscina)",
    project_type: "anexo",
    phase: "cierre",
    operational_status: "finalizada",
    property_name: "Villa Dye Fore #55 (demo)",
  },
];

export const sampleDocuments = [
  { title: "Planta de conjunto", meta: "v3 · 12 sept 2026", state: "published" as const },
  { title: "Planos estructurales", meta: "v2 · 02 sept 2026", state: "shared" as const },
  { title: "Memoria descriptiva", meta: "v1 · 18 ago 2026", state: "wip" as const },
];

/** Conteos ilustrativos (en las pantallas reales salen de /api/metrics/overview). */
export const sampleOverview: MetricsOverview = {
  properties: { total: 5, byType: {}, byBuildStatus: {} },
  projects: {
    total: 5,
    byPhase: { anteproyecto: 1, inicio_obra: 1, obra_activa: 2, cierre: 1 },
    byStatus: {
      en_revision: 1,
      pendiente_inspeccion: 1,
      obra_activa: 1,
      critica: 1,
      finalizada: 1,
    },
  },
  works: { active: 2, averagePhysicalProgress: null },
  incidents: { open: 2, critical: 1 },
  contractorRequests: { pending: 3 },
  inspections: { pending: 4 },
  contractorProjectRequests: { pending: 1 },
};
