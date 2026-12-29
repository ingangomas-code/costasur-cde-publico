import type {
  MembershipRole,
  OperationalStatus,
  Project,
  ProjectPhase,
  ProjectType,
  Property,
  ReviewDecision,
  WorkflowStage,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { propertyKeys } from "../properties/api";

/*
 * Expedientes y workflow (Agente B). Contrato: docs/api-contract.md.
 * Tipos compuestos provisionales hasta que se publiquen en shared/src/projects.ts.
 */

export interface ProjectListItem extends Project {
  property_code?: string;
  property_name?: string;
}

export interface ProjectMember {
  id: string;
  user_id: string;
  display_name: string;
  email?: string;
  membership_role: MembershipRole;
  department_id: string | null;
  status: "pending" | "active" | "revoked";
  /** Tramitador (R1.4): puede subir y someter los planos. Ausente en respuestas antiguas. */
  can_submit?: boolean;
}

export interface ProjectDetail {
  project: Project;
  property: Property;
  members: ProjectMember[];
  counts?: Record<string, number>;
}

export interface WorkflowEvent {
  id: string;
  project_id: string;
  actor_id: string | null;
  actor_name?: string | null;
  actor_role: string | null;
  event_type: string;
  from_state: string | null;
  to_state: string | null;
  comment: string | null;
  visible_to_owner: boolean;
  created_at: string;
}

export interface Review {
  id: string;
  project_id: string;
  document_version_id: string;
  department_id: string;
  reviewer_id: string;
  workflow_stage: WorkflowStage;
  decision: ReviewDecision | "pendiente";
  comment: string | null;
  created_at: string;
}

export interface ProjectFilters {
  phase?: ProjectPhase;
  status?: OperationalStatus;
  propertyId?: string;
}

export interface CreateProjectInput {
  propertyId: string;
  title: string;
  projectType: ProjectType;
  architectEmail: string;
  projectCode?: string;
}

export const projectKeys = {
  all: ["projects"] as const,
  lists: () => [...projectKeys.all, "list"] as const,
  list: (filters: ProjectFilters = {}) => [...projectKeys.lists(), filters] as const,
  /** Prefijo de todo lo que cuelga de un expediente (documentos, bitácora, solicitudes…). */
  detail: (id: string) => [...projectKeys.all, "detail", id] as const,
  events: (id: string) => [...projectKeys.detail(id), "events"] as const,
  reviews: (id: string) => [...projectKeys.detail(id), "reviews"] as const,
};

export function useProjects(filters: ProjectFilters = {}) {
  return useQuery({
    queryKey: projectKeys.list(filters),
    queryFn: () => api.get<{ projects: ProjectListItem[] }>(`/api/projects${qs({ ...filters })}`),
    select: (data) => data.projects,
  });
}

/**
 * Todos los expedientes visibles, recorriendo las páginas del listado (100 por página). Para
 * los dashboards: con el CDE poblado, la primera página ya no representa la cartera.
 */
export function useAllProjects() {
  return useQuery({
    queryKey: [...projectKeys.lists(), "todas-las-paginas"],
    queryFn: async () => {
      const rows: ProjectListItem[] = [];
      let cursor: string | null = null;
      do {
        const page: { projects: ProjectListItem[]; nextCursor?: string | null } = await api.get(
          `/api/projects${qs({ limit: 100, cursor: cursor ?? undefined })}`,
        );
        rows.push(...page.projects);
        cursor = page.nextCursor ?? null;
      } while (cursor && rows.length < 5000);
      return rows;
    },
  });
}

/*
 * GET /api/projects/:id responde { project: { ...expediente, property, members, summary } }.
 * Se normaliza aquí para que todas las pantallas reciban property y members en la raíz
 * (las versiones anidadas se conservan dentro de project por compatibilidad).
 */
type NestedProjectDetail = ProjectDetail & {
  project: ProjectDetail["project"] & { property?: Property; members?: ProjectMember[] };
};

export function normalizeProjectDetail(detail: ProjectDetail): ProjectDetail {
  const nested = detail as NestedProjectDetail;
  return {
    ...detail,
    property: detail.property ?? nested.project.property,
    members: detail.members ?? nested.project.members ?? [],
  } as ProjectDetail;
}

export function useProject(id: string | undefined) {
  return useQuery({
    queryKey: projectKeys.detail(id ?? ""),
    queryFn: () => api.get<ProjectDetail>(`/api/projects/${id}`),
    select: normalizeProjectDetail,
    enabled: Boolean(id),
  });
}

export function useProjectEvents(id: string) {
  return useQuery({
    queryKey: projectKeys.events(id),
    queryFn: () => api.get<{ events: WorkflowEvent[] }>(`/api/projects/${id}/events`),
    select: (data) => data.events,
  });
}

export function useProjectReviews(id: string) {
  return useQuery({
    queryKey: projectKeys.reviews(id),
    queryFn: () => api.get<{ reviews: Review[] }>(`/api/projects/${id}/reviews`),
    select: (data) => data.reviews,
  });
}

/** Invalida el expediente, los listados y las métricas tras una mutación de workflow. */
function useInvalidateProject() {
  const queryClient = useQueryClient();
  return (id?: string) =>
    Promise.all([
      id ? queryClient.invalidateQueries({ queryKey: projectKeys.detail(id) }) : null,
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
    ]);
}

export function useCreateProject() {
  const invalidate = useInvalidateProject();
  return useMutation({
    mutationFn: (input: CreateProjectInput) =>
      api.post<{ project: Project }>("/api/projects", { ...input }),
    onSuccess: () => invalidate(),
  });
}

export function useSubmitReview(projectId: string) {
  const invalidate = useInvalidateProject();
  return useMutation({
    mutationFn: (input: {
      documentVersionId: string;
      stage: WorkflowStage;
      decision: ReviewDecision;
      comment: string;
    }) => api.post<{ review: Review }>(`/api/projects/${projectId}/reviews`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useAuthorizeContractor(projectId: string) {
  const invalidate = useInvalidateProject();
  return useMutation({
    mutationFn: (input: { contractorEmail: string }) =>
      api.post(`/api/projects/${projectId}/contractor`, input),
    onSuccess: () => invalidate(projectId),
  });
}

/** Tramitador (R1.4): POST /api/projects/:id/tramitadores. */
export function useSetSubmitters(projectId: string) {
  const invalidate = useInvalidateProject();
  return useMutation({
    mutationFn: (input: { userIds: string[] }) =>
      api.post(`/api/projects/${projectId}/tramitadores`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useSetProjectStatus(projectId: string) {
  const invalidate = useInvalidateProject();
  return useMutation({
    mutationFn: (input: { status: OperationalStatus; comment: string }) =>
      api.post<{ project: Project }>(`/api/projects/${projectId}/status`, input),
    onSuccess: () => invalidate(projectId),
  });
}

/** Qué falta para cerrar la etapa actual (GET /api/projects/:id/stage-missing, migración 0012). */
export interface StageMissing {
  phase: ProjectPhase;
  missing: string[];
  complete: boolean;
}

export function useStageMissing(projectId: string) {
  return useQuery({
    // Cuelga de detail(id): cualquier carga o dictamen que invalide el expediente lo refresca.
    queryKey: [...projectKeys.detail(projectId), "stage-missing"] as const,
    queryFn: () => api.get<StageMissing>(`/api/projects/${projectId}/stage-missing`),
    enabled: Boolean(projectId),
  });
}
