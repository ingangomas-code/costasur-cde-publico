import type {
  AiStatus,
  AiTakeoffReview,
  AiTakeoffReviewState,
  AssistantReply,
  AssistantTurn,
  OwnerDraft,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const aiStatusKey = ["ia", "estado"] as const;
export const draftsKey = ["asistente", "borradores"] as const;
const reviewKey = (projectId: string) => [...projectKeys.detail(projectId), "ia-revision"] as const;

export function useAiStatus() {
  return useQuery({
    queryKey: aiStatusKey,
    queryFn: () => api.get<AiStatus>("/api/ia/estado"),
    staleTime: 60_000,
  });
}

export function useTakeoffReview(projectId: string) {
  return useQuery({
    queryKey: reviewKey(projectId),
    queryFn: () => api.get<AiTakeoffReviewState>(`/api/projects/${projectId}/ia/revision-takeoff`),
  });
}

export function useRequestTakeoffReview(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<AiTakeoffReview>(`/api/projects/${projectId}/ia/revision-takeoff`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: reviewKey(projectId) }),
  });
}

export function useOwnerDrafts(enabled = true) {
  return useQuery({
    queryKey: draftsKey,
    queryFn: () => api.get<{ drafts: OwnerDraft[] }>("/api/asistente/borradores"),
    enabled,
  });
}

export function useAskAssistant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (messages: AssistantTurn[]) =>
      api.post<AssistantReply>("/api/asistente/mensajes", { messages }),
    onSuccess: (reply) => {
      if (reply.drafts.length) void queryClient.invalidateQueries({ queryKey: draftsKey });
    },
  });
}

export function useDiscardDraft() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/api/asistente/borradores/${id}/descartar`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: draftsKey }),
  });
}
