import type {
  DeliveryForm,
  DeliveryFormData,
  DeliveryFormOwnerInput,
  DeliveryFormOwnerResponse,
  DeliveryFormResponse,
  TakeoffRow,
} from "@cde/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { projectKeys } from "../projects/api";

export const deliveryFormKey = (projectId: string) =>
  [...projectKeys.detail(projectId), "formulario"] as const;

export function useDeliveryForm(projectId: string) {
  return useQuery({
    queryKey: deliveryFormKey(projectId),
    queryFn: () => api.get<DeliveryFormResponse>(`/api/projects/${projectId}/formulario`),
  });
}

/** Valor que se estabiliza tras `delay` ms sin cambios (para no llamar al takeoff en cada tecla). */
function useDebounced<T>(value: T, delay: number): T {
  const [stable, setStable] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setStable(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return stable;
}

/** Takeoff en vivo de lo que hay en pantalla, sin guardarlo. */
export function useLiveTakeoff(projectId: string, data: DeliveryFormData) {
  const stable = useDebounced(data, 400);
  return useQuery({
    queryKey: [...deliveryFormKey(projectId), "vivo", stable],
    queryFn: () =>
      api.post<{ takeoff: TakeoffRow[] }>(`/api/projects/${projectId}/formulario/takeoff`, {
        data: stable,
      }),
    placeholderData: keepPreviousData,
    select: (result) => result.takeoff,
  });
}

export function useSaveDeliveryForm(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: DeliveryFormData) =>
      api.patch<{ form: DeliveryForm }>(`/api/projects/${projectId}/formulario`, { data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: deliveryFormKey(projectId) }),
  });
}

export function useSubmitDeliveryForm(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api.post<{ form: DeliveryForm }>(`/api/projects/${projectId}/formulario/someter`, {}),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: deliveryFormKey(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectKeys.events(projectId) }),
      ]),
  });
}

export interface Form0101Reading {
  data: DeliveryFormData;
  read: string[];
  noFields: boolean;
  /** Documentos de la lista §5 que el 01.01 no marca como entregados. */
  missingDocuments: string[];
  document: { title: string; version: number };
}

/** Lee el PDF 01.01 cargado en el expediente y devuelve una propuesta (no guarda). */
export function useImportForm0101(projectId: string) {
  return useMutation({
    mutationFn: () =>
      api.post<Form0101Reading>(`/api/projects/${projectId}/formulario/importar`, {}),
  });
}

export const ownerDataKey = (projectId: string) =>
  [...deliveryFormKey(projectId), "propietario"] as const;

/** Datos del propietario (§2). `owner` es null para quien no puede verlos (Administración). */
export function useDeliveryFormOwner(projectId: string) {
  return useQuery({
    queryKey: ownerDataKey(projectId),
    queryFn: () =>
      api.get<DeliveryFormOwnerResponse>(`/api/projects/${projectId}/formulario/propietario`),
  });
}

export function useSaveDeliveryFormOwner(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DeliveryFormOwnerInput) =>
      api.patch<{ ok: true }>(`/api/projects/${projectId}/formulario/propietario`, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: deliveryFormKey(projectId) }),
  });
}
