import type {
  CorrespondenceResponse,
  DocumentUploadResponse,
  ProjectSlots,
  SlotStage,
} from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { uploadWithProgress, type UploadProgress } from "../documents/upload";
import { projectKeys } from "../projects/api";

/*
 * Espacios documentales (migración 0086, ADR 0019): cada documento esperado tiene su espacio.
 * Las reglas viven en la base; aquí solo se piden y se dibujan.
 */

export const slotsKey = (projectId: string) => [...projectKeys.detail(projectId), "slots"] as const;

export function useProjectSlots(projectId: string) {
  return useQuery({
    queryKey: slotsKey(projectId),
    queryFn: () => api.get<ProjectSlots>(`/api/projects/${projectId}/slots`),
  });
}

export const correspondenceKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "correspondence"] as const;

/** Documentación del visor (0090): lo que Costasur emitió y sus avisos sobre el expediente. */
export function useCorrespondence(projectId: string) {
  return useQuery({
    queryKey: correspondenceKey(projectId),
    queryFn: () => api.get<CorrespondenceResponse>(`/api/projects/${projectId}/correspondence`),
    staleTime: 30_000,
  });
}

/** Tras una carga o un cambio de espacio se refresca el expediente entero (incluye espacios). */
function useRefreshProject(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) }),
      queryClient.invalidateQueries({ queryKey: ["documents"] }),
    ]);
}

export interface SlotUploadInput {
  slotKey: string;
  instanceId?: string | null;
  file: File;
  onProgress?: (progress: UploadProgress) => void;
}

/** Carga en un espacio: si ya tiene su documento, la base crea la versión siguiente. */
export function useUploadToSlot(projectId: string) {
  const refresh = useRefreshProject(projectId);
  return useMutation({
    mutationFn: (input: SlotUploadInput) => {
      const form = new FormData();
      if (input.instanceId) form.set("instanceId", input.instanceId);
      form.set("file", input.file); // el archivo al final: el servidor lee los campos primero
      return uploadWithProgress<DocumentUploadResponse>(
        `/api/projects/${projectId}/slot-files/${input.slotKey}`,
        form,
        input.onProgress,
      );
    },
    onSuccess: refresh,
  });
}

interface SheetInput {
  stage: SlotStage;
  sheet: string;
  reason?: string;
}

export function useWaiveSlot(projectId: string) {
  const refresh = useRefreshProject(projectId);
  return useMutation({
    mutationFn: ({ stage, sheet, reason }: SheetInput) =>
      api.post(`/api/projects/${projectId}/slots/${stage}/${sheet}/no-aplica`, { reason }),
    onSuccess: refresh,
  });
}

export function useRevokeWaiver(projectId: string) {
  const refresh = useRefreshProject(projectId);
  return useMutation({
    mutationFn: ({ stage, sheet, reason }: SheetInput) =>
      api.post(`/api/projects/${projectId}/slots/${stage}/${sheet}/aplica`, { reason }),
    onSuccess: refresh,
  });
}

export function useAddLevel(projectId: string) {
  const refresh = useRefreshProject(projectId);
  return useMutation({
    mutationFn: ({ stage, label }: { stage: SlotStage; label: string }) =>
      api.post<{ level: { id: string } }>(`/api/projects/${projectId}/slots/${stage}/niveles`, {
        label,
      }),
    onSuccess: refresh,
  });
}

export function useRemoveLevel(projectId: string) {
  const refresh = useRefreshProject(projectId);
  return useMutation({
    mutationFn: (instanceId: string) => api.post(`/api/slot-levels/${instanceId}/quitar`),
    onSuccess: refresh,
  });
}
