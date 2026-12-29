// Indicadores de los departamentos (migración 0055, ADR 0010). El CDE mide revisión e
// inspección, no avance de obra.
import type { ProjectPhase } from "./domain";

export interface IndicatorDef {
  name: string;
  unit: "%" | "días" | "puntos" | "versiones";
  /** «higher»: cumple si el valor es mayor o igual que la meta; «lower»: si es menor o igual. */
  better: "higher" | "lower";
  /** La decisión que permite tomar. */
  decides: string;
  /** Si no se calcula todavía, por qué. */
  pending?: string;
  /** Se calcula con una fórmula provisional del CDE, a confirmar con el departamento. */
  provisional?: boolean;
}

/** Panel de Control de Obras: los ocho indicadores del jefe del departamento, con sus textos. */
export const CONTROL_INDICATORS: Record<string, IndicatorDef> = {
  I1: {
    name: "Cobertura de inspección",
    unit: "%",
    better: "higher",
    decides: "Si el sistema está viendo la realidad o volando a ciegas",
  },
  I2: {
    name: "Cumplimiento de hitos",
    unit: "%",
    better: "higher",
    decides: "Mide si el modelo preventivo funciona. El más importante",
  },
  I3: {
    name: "Días promedio de cierre de hallazgo",
    unit: "días",
    better: "lower",
    decides: "Si el seguimiento sirve o los hallazgos mueren solos",
  },
  I4: {
    name: "Hallazgos vencidos sin corregir",
    unit: "%",
    better: "lower",
    decides: "Dónde hay que escalar esta semana",
  },
  I5: {
    name: "ICC promedio de contratistas",
    unit: "puntos",
    better: "higher",
    decides: "A quién citar, a quién exigir garantía, a quién reconocer",
    provisional: true,
  },
  I6: {
    name: "Cartel de obra colocado",
    unit: "%",
    better: "higher",
    decides: "Es el sensor de vida de la cartera. Sin cartel no hay censo",
  },
  I7: {
    name: "Visitas del mes contra la meta a la fecha",
    unit: "%",
    better: "higher",
    decides: "Si el equipo está saliendo al ritmo que la cartera exige",
  },
  I8: {
    name: "Solicitudes sin cerrar fuera de plazo",
    unit: "%",
    better: "lower",
    decides: "Si lo que se pide se responde o se queda dormido",
  },
};

/** Panel de Arquitectura: indicadores propuestos por el CDE según su flujo de revisión. */
export const ARCHITECTURE_INDICATORS: Record<string, IndicatorDef> = {
  A1: {
    name: "Días hábiles de respuesta",
    unit: "días",
    better: "lower",
    decides: "Si el arquitecto recibe su dictamen a tiempo",
  },
  A2: {
    name: "Dictámenes dentro del plazo",
    unit: "%",
    better: "higher",
    decides: "Si el departamento cumple lo que promete al propietario",
  },
  A3: {
    name: "Planos en cola fuera de plazo",
    unit: "%",
    better: "lower",
    decides: "Qué expedientes hay que atender esta semana",
  },
  A4: {
    name: "Planos devueltos",
    unit: "%",
    better: "lower",
    decides: "Si los proyectos llegan bien preparados o hay que orientar a los arquitectos",
  },
  A5: {
    name: "Vueltas por plano aprobado",
    unit: "versiones",
    better: "lower",
    decides: "Cuánto retrabajo cuesta aprobar un plano",
  },
  A6: {
    name: "Días del Comité al Directorio",
    unit: "días",
    better: "lower",
    decides: "Si la aprobación del anteproyecto se atasca entre sesiones",
  },
  A7: {
    name: "Avisos del takeoff sin decidir",
    unit: "%",
    better: "lower",
    decides: "Qué excepciones a la norma esperan decisión",
    pending: "Se mide cuando exista el takeoff (ola R2)",
  },
};

/** Alertas de «Lo que hay que revisar» (count null = sin definición confirmada). */
export const CONTROL_ALERT_LABELS: Record<string, string> = {
  licencias_vencidas: "Licencias vencidas",
  licencias_por_vencer: "Licencias por vencer (60 días)",
  obras_sin_inspeccion: "Obras sin inspección registrada",
  hitos_sin_verificar: "Hitos ejecutados sin verificar",
  hallazgos_abiertos: "Hallazgos abiertos",
  hallazgos_vencidos: "Hallazgos vencidos",
  obras_sin_responsable: "Obras activas sin responsable",
  remodelaciones_sin_clase: "Remodelaciones activas sin clase",
  posibles_duplicados: "Posibles duplicados",
  hallazgos_sin_levantar: "Hallazgos reportados sin levantar",
  obras_sin_zona_ruteo: "Obras activas sin zona de ruteo",
  contratista_fuera_catalogo: "Obras con contratista fuera del catálogo",
};

export interface IndicatorValue {
  code: string;
  value: number | null;
  /** Meta (kb.settings «indicadores»); null si aún no hay. */
  goal: number | null;
}

/** Conteos de Control de Obras en un alcance: el departamento o un supervisor. */
export interface ControlMetrics {
  works: number;
  inspected: number;
  weeklyLoad: number;
  signPosted: number;
  signNotPosted: number;
  signUnchecked: number;
  milestonesExecuted: number;
  milestonesVerified: number;
  findingsOpen: number;
  findingsOverdue: number;
  findingsResolved: number;
  /** Días promedio de cierre de los hallazgos cerrados en los últimos 90 días. */
  findingsCloseDays: number | null;
  visits: number;
  requestsOpen: number;
  requestsOverdue: number;
}

/** Un supervisor del equipo, como lo ve el jefe del departamento. */
export interface TeamMember extends ControlMetrics {
  name: string;
  isHead: boolean;
  /** Visitas que le tocan a la fecha (su parte de la meta del equipo). */
  visitsGoal: number | null;
}

/** ICC de un contratista (0–100) y sus componentes en %. Null: sin datos, no se inventa. */
export interface ContractorIcc {
  name: string;
  works: number;
  inspections: number;
  icc: number | null;
  findingsOnTime: number | null;
  cleanInspections: number | null;
  signPosted: number | null;
}

/** Fórmula provisional del ICC (kb.settings «indicadores» → control_obras.icc). */
export interface IccFormula {
  windowDays: number;
  weights: { findingsOnTime: number; cleanInspections: number; sign: number };
}

export interface ControlObrasPanel {
  generatedAt: string;
  /**
   * «departamento»: Administración General y el jefe de Control de Obras (todo el departamento,
   * el equipo y la asignación). «supervisor»: un supervisor ve el mismo panel con sus obras.
   */
  scope: "departamento" | "supervisor";
  supervisorName: string | null;
  portfolio: { activeWorks: number; trafficLight: null };
  indicators: IndicatorValue[];
  /** Desgloses de los indicadores, para los gráficos de pastel. */
  breakdown: {
    coverage: { inspected: number; notInspected: number };
    milestones: { verified: number; unverified: number };
    findings: { openOnTime: number; overdue: number; resolved: number };
    sign: { posted: number; notPosted: number; unchecked: number };
  };
  visits: {
    month: string;
    businessDays: number;
    businessDaysElapsed: number;
    reported: number;
    goalToDate: number;
    goalMonth: number;
    goalPerSupervisor: number | null;
    bySupervisor: { name: string; visits: number }[];
    /** Visitas reportadas por día del mes en curso (YYYY-MM-DD). */
    daily: { day: string; visits: number }[];
  };
  requests: {
    open: number;
    overdue: number;
    unassigned: number;
    oldestDays: number;
    averageDays: number | null;
    byFollowUp: { name: string | null; open: number }[];
  };
  capacity: {
    weeklyDemand: number;
    weeklyCapacity: number;
    loadPct: number | null;
    supervisorsNeeded: number | null;
    supervisorsAvailable: number;
    deficit: number | null;
    bySupervisor: { name: string; works: number; weeklyLoad: number }[];
  };
  alerts: { key: string; count: number | null }[];
  /** Solo para el jefe: cada supervisor con sus cifras. Null en el panel de un supervisor. */
  team: TeamMember[] | null;
  /** ICC de los contratistas con obra en el alcance, del más bajo al más alto. */
  contractors: ContractorIcc[];
  iccFormula: IccFormula | null;
}

export interface SupervisorSuggestion {
  supervisor_id: string;
  name: string;
  works_in_sector: number;
  weekly_load: string;
  suggested: boolean;
}
export interface SupervisorSuggestionResponse {
  suggestions: SupervisorSuggestion[];
}

export interface ArquitecturaPanel {
  generatedAt: string;
  indicators: IndicatorValue[];
  queue: {
    pending: number;
    overdue: number;
    reviewed90: number;
    oldestDays: number;
    byReviewer: { name: string; pending: number; overdue: number }[];
  };
  /** Dictámenes de los últimos 90 días por resultado. */
  decisions: { approved: number; returned: number; rejected: number };
  /** Dictámenes por semana (lunes, YYYY-MM-DD) de las últimas 12 semanas. */
  weekly: { week: string; approved: number; returned: number }[];
  phases: { phase: ProjectPhase; projects: number }[];
  disciplines: { name: string; pending: number; overdue: number }[];
}
