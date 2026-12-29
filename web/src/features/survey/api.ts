import type { SurveyAgendaItem, SurveyResult, SurveyStatus } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const surveyKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "mensura"] as const;
export const surveyAgendaKey = ["mensura", "agenda"] as const;

export function useSurvey(projectId: string) {
  return useQuery({
    queryKey: surveyKey(projectId),
    queryFn: () => api.get<SurveyStatus>(`/api/projects/${projectId}/mensura`),
  });
}

export function useSurveyAgenda() {
  return useQuery({
    queryKey: surveyAgendaKey,
    queryFn: () => api.get<{ items: SurveyAgendaItem[] }>("/api/mensura/agenda"),
  });
}

/** Cada acción devuelve el estado nuevo del expediente; la agenda se refresca aparte. */
function useSurveyMutation<I>(projectId: string, request: (input: I) => Promise<SurveyStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: (status) => {
      queryClient.setQueryData(surveyKey(projectId), status);
      void queryClient.invalidateQueries({ queryKey: surveyAgendaKey });
    },
  });
}

export const useRequestSurvey = (projectId: string) =>
  useSurveyMutation(
    projectId,
    (input: { checkpoint: string; requestedFor: string; details: string }) =>
      api.post<SurveyStatus>(`/api/projects/${projectId}/mensura`, input),
  );

export const useScheduleSurvey = (projectId: string) =>
  useSurveyMutation(projectId, ({ id, scheduledOn }: { id: string; scheduledOn: string }) =>
    api.post<SurveyStatus>(`/api/mensura/${id}/programar`, { scheduledOn }),
  );

export const useRescheduleSurvey = (projectId: string) =>
  useSurveyMutation(
    projectId,
    ({ id, scheduledOn, note }: { id: string; scheduledOn: string; note?: string }) =>
      api.post<SurveyStatus>(`/api/mensura/${id}/reprogramar`, { scheduledOn, note }),
  );

export const useSurveyResult = (projectId: string) =>
  useSurveyMutation(
    projectId,
    ({ id, ...input }: { id: string; result: SurveyResult; findings?: string }) =>
      api.post<SurveyStatus>(`/api/mensura/${id}/resultado`, input),
  );

export const useEscalateSurvey = (projectId: string) =>
  useSurveyMutation(projectId, ({ id, note }: { id: string; note?: string }) =>
    api.post<SurveyStatus>(`/api/mensura/${id}/escalar`, { note }),
  );

export const useAuthorizeProceed = (projectId: string) =>
  useSurveyMutation(projectId, ({ id, note }: { id: string; note: string }) =>
    api.post<SurveyStatus>(`/api/mensura/${id}/autorizar`, { note }),
  );
