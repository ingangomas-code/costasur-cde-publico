// Supervisión del trabajo de los departamentos (panel de Administración General, migración 0054).
// Sin datos de propietarios: expedientes, departamentos y personal de Costasur.
import type { ProjectPhase } from "./domain";

export type WorkKind = "revision" | "inspeccion" | "solicitud";

export interface WorkItem {
  kind: WorkKind;
  department_slug: string;
  department_name: string;
  project_id: string;
  project_code: string;
  project_phase: ProjectPhase;
  property_code: string;
  sector: string | null;
  title: string;
  responsible_id: string | null;
  responsible_name: string | null;
  since: string;
  business_days: number;
  limit_days: number;
  overdue: boolean;
}

export interface DepartmentLoad {
  slug: string;
  name: string;
  pending: number;
  overdue: number;
  /** Trabajo terminado en los últimos 30 días. */
  done30: number;
  /** Días hábiles medios de respuesta (últimos 30 días); null sin datos. */
  avgResponseDays: number | null;
}

export interface PersonLoad {
  id: string | null;
  name: string;
  department: string;
  pending: number;
  overdue: number;
  /** Días hábiles del trabajo más antiguo. */
  oldestDays: number;
}

export interface PhaseLoad {
  phase: ProjectPhase;
  projects: number;
  /** Expedientes de la fase con algún trabajo atrasado. */
  withOverdue: number;
}

export interface SupervisionResponse {
  generatedAt: string;
  totals: {
    activeProjects: number;
    pending: number;
    overdue: number;
    inspectionsPending: number;
  };
  departments: DepartmentLoad[];
  people: PersonLoad[];
  phases: PhaseLoad[];
  /** Todos los trabajos atrasados, del que más espera al que menos. */
  items: WorkItem[];
}

export interface ProjectWorkRecord {
  kind: "revision" | "inspeccion";
  department_name: string;
  title: string;
  responsible_name: string | null;
  at: string;
  /** Dictamen (aprobado, devuelto…) o resultado de la inspección. */
  result: string;
  detail: string | null;
}

export interface ProjectSupervisionResponse {
  project: {
    id: string;
    project_code: string;
    title: string;
    project_type: string;
    procedure_track: string;
    phase: ProjectPhase;
    norm_version: string | null;
    property_code: string;
    sector: string | null;
  };
  responsibles: { department_name: string; reviewer_name: string }[];
  pending: WorkItem[];
  history: ProjectWorkRecord[];
}
