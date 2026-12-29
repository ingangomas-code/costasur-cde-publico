import type {
  CalendarSupervisor,
  ContractorProjectRequest,
  ContractorProjectReviewDecision,
  ContractorProjectReviewDepartment,
  ContractorRequestInboxItem,
  ContractorRequestStatus,
  ControlStatus,
  CreateIncidentInput,
  CreateInspectionInput,
  CreateLicenseInput,
  Incident,
  Inspection,
  License,
  ResolveRequestStatus,
  SupervisorAssignment,
  UpdateIncidentInput,
  UpdateInspectionInput,
  UpdateLicenseInput,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import { metricsKeys } from "../metrics/api";
import { projectKeys } from "../projects/api";
import { propertyKeys } from "../properties/api";
import { worksKeys } from "../works/api";

/*
 * Control de Obras (Agente F) sobre los endpoints de obra del contrato (docs/api-contract.md):
 * bandeja de solicitudes, inspecciones, incidencias, licencias, estado operativo, supervisor y
 * solicitudes de nuevo proyecto del contratista. Las claves cuelgan de projectKeys.detail(id) y
 * de ["requests"], igual que features/works, para que una mutación refresque todas las vistas.
 */

export const controlKeys = {
  inbox: (filters: { status?: ContractorRequestStatus; projectId?: string }) =>
    ["requests", "inbox", filters.status ?? "all", filters.projectId ?? "all"] as const,
  supervisor: (projectId: string) => [...projectKeys.detail(projectId), "supervisor"] as const,
  supervisors: ["calendar", "supervisors"] as const,
  projectRequests: ["contractor-project-requests"] as const,
};

/** Refresca el expediente (y todo lo que cuelga de él), bandejas, listados y métricas. */
export function useInvalidateWorks() {
  const queryClient = useQueryClient();
  return (projectId?: string) =>
    Promise.all([
      projectId ? queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }) : null,
      queryClient.invalidateQueries({ queryKey: ["requests"] }),
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
      queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
    ]);
}

// ---- Bandeja de solicitudes del contratista -------------------------------------------------

export function useControlInbox(
  filters: { status?: ContractorRequestStatus; projectId?: string } = {},
) {
  return useQuery({
    queryKey: controlKeys.inbox(filters),
    queryFn: () =>
      api.get<{ requests: ContractorRequestInboxItem[] }>(`/api/requests${qs({ ...filters })}`),
    select: (data) => data.requests,
  });
}

export function useResolveControlRequest() {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: (input: {
      id: string;
      projectId: string;
      status: ResolveRequestStatus;
      comment?: string;
    }) =>
      api.post(`/api/requests/${input.id}/resolve`, {
        status: input.status,
        comment: input.comment || undefined,
      }),
    onSuccess: (_data, input) => invalidate(input.projectId),
  });
}

// ---- Inspecciones ---------------------------------------------------------------------------

export function useProjectInspections(projectId: string) {
  return useQuery({
    queryKey: worksKeys.inspections(projectId),
    queryFn: () => api.get<{ inspections: Inspection[] }>(`/api/projects/${projectId}/inspections`),
    select: (data) => data.inspections,
  });
}

export function useScheduleInspection(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: (input: CreateInspectionInput) =>
      api.post(`/api/projects/${projectId}/inspections`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useChangeInspection(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: ({ id, ...changes }: UpdateInspectionInput & { id: string }) =>
      api.patch(`/api/inspections/${id}`, changes),
    onSuccess: () => invalidate(projectId),
  });
}

// ---- Incidencias ----------------------------------------------------------------------------

export function useProjectIncidents(projectId: string) {
  return useQuery({
    queryKey: worksKeys.incidents(projectId),
    queryFn: () => api.get<{ incidents: Incident[] }>(`/api/projects/${projectId}/incidents`),
    select: (data) => data.incidents,
  });
}

export function useReportProjectIncident(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: (input: CreateIncidentInput) =>
      api.post(`/api/projects/${projectId}/incidents`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useChangeIncident(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: ({ id, ...changes }: UpdateIncidentInput & { id: string }) =>
      api.patch(`/api/incidents/${id}`, changes),
    onSuccess: () => invalidate(projectId),
  });
}

// ---- Licencias ------------------------------------------------------------------------------

export function useProjectLicenses(projectId: string) {
  return useQuery({
    queryKey: worksKeys.licenses(projectId),
    queryFn: () => api.get<{ licenses: License[] }>(`/api/projects/${projectId}/licenses`),
    select: (data) => data.licenses,
  });
}

export function useCreateLicense(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: (input: CreateLicenseInput) =>
      api.post(`/api/projects/${projectId}/licenses`, input),
    onSuccess: () => invalidate(projectId),
  });
}

export function useChangeLicense(projectId: string) {
  const invalidate = useInvalidateWorks();
  return useMutation({
    mutationFn: ({ id, ...changes }: UpdateLicenseInput & { id: string }) =>
      api.patch(`/api/licenses/${id}`, changes),
    onSuccess: () => invalidate(projectId),
  });
}

// ---- Estado operativo -----------------------------------------------------------------------

export function useChangeOperationalStatus(projectId: string) {
  const invalidate = useInvalidateWorks();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { status: ControlStatus; comment?: string }) =>
      api.post(`/api/projects/${projectId}/status`, input),
    onSuccess: () =>
      Promise.all([
        invalidate(projectId),
        queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
      ]),
  });
}

// ---- Supervisor del expediente --------------------------------------------------------------

export function useProjectSupervisor(projectId: string) {
  return useQuery({
    queryKey: controlKeys.supervisor(projectId),
    queryFn: () =>
      api.get<{ assignments: SupervisorAssignment[] }>(`/api/projects/${projectId}/supervisor`),
    select: (data) => data.assignments.find((assignment) => assignment.status === "active") ?? null,
  });
}

export function useControlSupervisors(enabled: boolean) {
  return useQuery({
    queryKey: controlKeys.supervisors,
    queryFn: () => api.get<{ supervisors: CalendarSupervisor[] }>("/api/calendar/supervisors"),
    select: (data) => data.supervisors,
    enabled,
  });
}

export function useAssignSupervisor(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { supervisorId: string; notes?: string }) =>
      api.post(`/api/projects/${projectId}/supervisor`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: controlKeys.supervisor(projectId) }),
  });
}

// ---- Solicitudes de nuevo proyecto del contratista (Legal + Control) -------------------------

export function useContractorProjectRequests() {
  return useQuery({
    queryKey: controlKeys.projectRequests,
    queryFn: () =>
      api.get<{ requests: ContractorProjectRequest[] }>("/api/contractor-project-requests"),
    select: (data) => data.requests,
  });
}

export function useReviewContractorProjectRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id: string;
      department: ContractorProjectReviewDepartment;
      decision: ContractorProjectReviewDecision;
      note?: string;
    }) =>
      api.post(`/api/contractor-project-requests/${input.id}/review`, {
        department: input.department,
        decision: input.decision,
        note: input.note || undefined,
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: controlKeys.projectRequests }),
        queryClient.invalidateQueries({ queryKey: projectKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: metricsKeys.all }),
      ]),
  });
}
