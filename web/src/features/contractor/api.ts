import type {
  ContractorProjectRequest,
  ContractorProjectRequestStatus,
  CreateContractorProjectRequestInput,
} from "@cde/shared";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../../lib/api";
import type { ProjectListItem } from "../projects/api";
import { worksKeys } from "../works/api";
import type { ContractorRequest } from "../works/types";
import { hasOpenStartRequest } from "./workflow";

/*
 * Portal del contratista: solicitudes de proyecto nuevo (migración 0020, Agente B) y estado de
 * las solicitudes de inicio de obra para las tarjetas de «Mis Proyectos».
 */

export const contractorKeys = {
  projectRequests: (status?: ContractorProjectRequestStatus) =>
    ["contractor-project-requests", status ?? "all"] as const,
};

export function useContractorProjectRequests(status?: ContractorProjectRequestStatus) {
  return useQuery({
    queryKey: contractorKeys.projectRequests(status),
    queryFn: () =>
      api.get<{ requests: ContractorProjectRequest[] }>(
        `/api/contractor-project-requests${qs({ status })}`,
      ),
    select: (data) => data.requests,
  });
}

export function useCreateContractorProjectRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateContractorProjectRequestInput) =>
      api.post<{ request: ContractorProjectRequest }>("/api/contractor-project-requests", {
        ...input,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["contractor-project-requests"] }),
  });
}

/**
 * Expedientes con una solicitud de inicio de obra en trámite. Solo se consulta en los que
 * están en inicio de obra (los únicos donde puede existir), con la misma clave de caché que
 * useProjectRequests para que crear una solicitud refresque también las tarjetas.
 */
export function useStartPendingProjects(projects: ProjectListItem[] | undefined): Set<string> {
  const candidates = (projects ?? []).filter((project) => project.phase === "inicio_obra");
  const results = useQueries({
    queries: candidates.map((project) => ({
      queryKey: worksKeys.requests(project.id),
      queryFn: () =>
        api.get<{ requests: ContractorRequest[] }>(`/api/projects/${project.id}/requests`),
      select: (data: { requests: ContractorRequest[] }) => data.requests,
    })),
  });
  const pending = new Set<string>();
  results.forEach((result, index) => {
    const project = candidates[index];
    if (project && hasOpenStartRequest(result.data)) pending.add(project.id);
  });
  return pending;
}
