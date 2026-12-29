import type { LicenseValidityStatus, PendingExtension, StatusProposal } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const validityKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "vigencia"] as const;
export const extensionsInboxKey = ["prorrogas"] as const;
export const proposalsKey = ["estatus", "propuestas"] as const;

export function useLicenseValidity(projectId: string) {
  return useQuery({
    queryKey: validityKey(projectId),
    queryFn: () => api.get<LicenseValidityStatus>(`/api/projects/${projectId}/vigencia`),
  });
}

export function useRequestExtension(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { until: string; reason: string; scheduleDocumentId: string }) =>
      api.post<LicenseValidityStatus>(`/api/projects/${projectId}/vigencia/prorroga`, input),
    onSuccess: (status) => {
      queryClient.setQueryData(validityKey(projectId), status);
      void queryClient.invalidateQueries({ queryKey: extensionsInboxKey });
    },
  });
}

export function useExtensionsInbox() {
  return useQuery({
    queryKey: extensionsInboxKey,
    queryFn: () => api.get<{ extensions: PendingExtension[] }>("/api/prorrogas"),
  });
}

export function useDecideExtension() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...input
    }: {
      id: string;
      projectId: string;
      approve: boolean;
      note?: string;
    }) =>
      api.post<LicenseValidityStatus>(`/api/prorrogas/${id}/decision`, {
        approve: input.approve,
        note: input.note,
      }),
    onSuccess: (status, input) => {
      queryClient.setQueryData(validityKey(input.projectId), status);
      void queryClient.invalidateQueries({ queryKey: extensionsInboxKey });
    },
  });
}

export function useStatusProposals() {
  return useQuery({
    queryKey: proposalsKey,
    queryFn: () => api.get<{ proposals: StatusProposal[] }>("/api/estatus/propuestas"),
  });
}

export function useDecideProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; accept: boolean; note?: string }) =>
      api.post(`/api/estatus/propuestas/${id}/decision`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: proposalsKey }),
  });
}
