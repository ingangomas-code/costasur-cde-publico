import type {
  AnnexDecision,
  BoundaryEvaluation,
  BoundaryLimitKind,
  BoundaryStatus,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const boundaryKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "limites"] as const;
export const annexInboxKey = ["limites", "anexas"] as const;

export interface PendingAnnex {
  id: string;
  project_id: string;
  project_code: string;
  proposal_description: string | null;
  evaluation_note: string | null;
  evaluated_at: string;
}

export function useBoundary(projectId: string) {
  return useQuery({
    queryKey: boundaryKey(projectId),
    queryFn: () => api.get<BoundaryStatus>(`/api/projects/${projectId}/limites`),
  });
}

export function useAnnexInbox() {
  return useQuery({
    queryKey: annexInboxKey,
    queryFn: () => api.get<{ annexes: PendingAnnex[] }>("/api/limites/anexas"),
  });
}

export type BoundaryAction =
  | { kind: "request"; note?: string }
  | { kind: "limit"; id: string; limit: BoundaryLimitKind; note?: string }
  | { kind: "proposal"; id: string; outside: boolean; description?: string }
  | { kind: "evaluation"; id: string; decision: BoundaryEvaluation; note?: string }
  | { kind: "annex"; id: string; decision: AnnexDecision; areaM2?: number; note: string }
  | { kind: "withdraw"; id: string; note?: string };

function send(projectId: string, action: BoundaryAction) {
  switch (action.kind) {
    case "request":
      return api.post<BoundaryStatus>(`/api/projects/${projectId}/limites`, { note: action.note });
    case "limit":
      return api.post<BoundaryStatus>(`/api/limites/${action.id}/limite`, {
        kind: action.limit,
        note: action.note,
      });
    case "proposal":
      return api.post<BoundaryStatus>(`/api/limites/${action.id}/propuesta`, {
        outside: action.outside,
        description: action.description,
      });
    case "evaluation":
      return api.post<BoundaryStatus>(`/api/limites/${action.id}/evaluacion`, {
        decision: action.decision,
        note: action.note,
      });
    case "annex":
      return api.post<BoundaryStatus>(`/api/limites/${action.id}/area-anexa`, {
        decision: action.decision,
        areaM2: action.areaM2,
        note: action.note,
      });
    case "withdraw":
      return api.post<BoundaryStatus>(`/api/limites/${action.id}/retirar`, { note: action.note });
  }
}

/** Cada paso puede destrabar la etapa: se refresca el expediente y la bandeja del Directorio. */
export function useBoundaryAction(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: BoundaryAction) => send(projectId, action),
    onSuccess: (status) => {
      queryClient.setQueryData(boundaryKey(projectId), status);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
        queryClient.invalidateQueries({ queryKey: annexInboxKey }),
      ]);
    },
  });
}
