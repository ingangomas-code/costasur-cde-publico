import type { AssignmentStatus, PendingAssignment } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

/** Encargos (migración 0085): abrir el proyecto es la autorización; el profesional acepta. */
export const assignmentKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "encargo"] as const;
export const pendingAssignmentsKey = ["encargos"] as const;

export function useAssignment(projectId: string) {
  return useQuery({
    queryKey: assignmentKey(projectId),
    queryFn: () => api.get<AssignmentStatus>(`/api/projects/${projectId}/encargo`),
  });
}

export function usePendingAssignments() {
  return useQuery({
    queryKey: pendingAssignmentsKey,
    queryFn: () => api.get<{ items: PendingAssignment[] }>("/api/encargos"),
  });
}

/**
 * Aceptar o rechazar cambia la fase y quién ve el expediente: se refresca todo. Antes se cancelan
 * las lecturas en curso: si la lista de expedientes aún estaba en su primera carga, invalidarla
 * reutilizaría esa respuesta (anterior a aceptar) y el expediente aceptado no aparecería.
 */
function useAssignmentMutation<I>(request: (input: I) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: async () => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: pendingAssignmentsKey }),
        queryClient.cancelQueries({ queryKey: projectKeys.all }),
      ]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pendingAssignmentsKey }),
        queryClient.invalidateQueries({ queryKey: projectKeys.all }),
      ]);
    },
  });
}

export const useAcceptAssignment = () =>
  useAssignmentMutation((input: { projectId: string; license?: string }) =>
    api.post(`/api/projects/${input.projectId}/encargo/aceptar`, {
      license: input.license || undefined,
    }),
  );

export const useDeclineAssignment = () =>
  useAssignmentMutation((input: { projectId: string; note?: string }) =>
    api.post(`/api/projects/${input.projectId}/encargo/rechazar`, {
      note: input.note || undefined,
    }),
  );

export const letterUrl = (projectId: string) => `/api/projects/${projectId}/autorizacion/carta.pdf`;
