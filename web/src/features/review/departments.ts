import type { DocumentCategory, ProjectPhase, RoleKey, WorkflowStage } from "@cde/shared";

/*
 * Departamentos con portal propio (rutas /legal, /electrica, …). Cada uno revisa un conjunto
 * de documentos o, en el caso de Mensura y Seguridad, consulta la obra. Quién ve qué expediente
 * lo decide la membresía en la BD (RLS); aquí solo se decide qué secciones se muestran.
 */

export type DepartmentKey =
  "legal" | "electrica" | "hidrosanitaria" | "paisajismo" | "mensura" | "seguridad";

export interface DepartmentConfig {
  key: DepartmentKey;
  role: RoleKey;
  /** «review»: emite dictámenes sobre documentos · «obra»: vista de la obra en curso. */
  kind: "review" | "obra";
  /** Categorías de documento que el departamento consulta (y revisa, si kind = review). */
  categories: DocumentCategory[];
  /** Enfoque del departamento (textos del panel operativo del MVP). */
  focus: string;
}

export const DEPARTMENTS: Record<DepartmentKey, DepartmentConfig> = {
  legal: {
    key: "legal",
    role: "legal",
    kind: "review",
    categories: ["autorizacion", "legal"],
    focus: "Validaciones legales y verificación de propietarios",
  },
  electrica: {
    key: "electrica",
    role: "electrica",
    kind: "review",
    categories: ["electrico"],
    focus: "Revisión de planos y criterios eléctricos",
  },
  hidrosanitaria: {
    key: "hidrosanitaria",
    role: "hidrosanitaria",
    kind: "review",
    categories: ["hidrosanitario"],
    focus: "Revisión de redes hidrosanitarias",
  },
  paisajismo: {
    key: "paisajismo",
    role: "paisajismo",
    kind: "review",
    categories: ["paisajismo"],
    focus: "Revisión de paisajismo y áreas exteriores",
  },
  mensura: {
    key: "mensura",
    role: "mensura",
    kind: "obra",
    categories: ["curvas_nivel", "planta_conjunto", "inspeccion"],
    focus: "Revisión topográfica y deslindes",
  },
  seguridad: {
    key: "seguridad",
    role: "seguridad",
    kind: "obra",
    categories: ["inspeccion", "reporte", "fotografia"],
    focus: "Control de accesos y seguridad de obra",
  },
};

export function departmentConfig(key: string | undefined): DepartmentConfig | null {
  return key && key in DEPARTMENTS ? DEPARTMENTS[key as DepartmentKey] : null;
}

/**
 * Etapa con la que el departamento dictamina en esta fase, o null si no le toca revisar.
 * Legal valida en cualquier fase abierta; las disciplinas, solo durante los planos técnicos.
 */
export function departmentReviewStage(
  department: DepartmentConfig,
  phase: ProjectPhase,
  modifying = false,
): WorkflowStage | null {
  if (department.kind !== "review" || phase === "archivo") return null;
  if (department.key === "legal") return "legal";
  // R3.4: con la obra activa y una modificación abierta, las disciplinas revisan sus planos.
  if (phase === "obra_activa" && modifying) return "modificacion";
  return phase === "planos_tecnicos" ? "planos_tecnicos" : null;
}

/** Fases en las que el expediente tiene obra que consultar (Mensura, Seguridad). */
export function hasWorksView(phase: ProjectPhase): boolean {
  return phase === "inicio_obra" || phase === "obra_activa" || phase === "cierre";
}
