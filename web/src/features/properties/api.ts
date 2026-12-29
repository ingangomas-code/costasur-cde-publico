import type { OperationalStatus, ProjectPhase, Property, PropertyType } from "@cde/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";

/*
 * Activos (entidad permanente). Contrato: docs/api-contract.md «Inventario y expedientes».
 * Los tipos de respuesta compuestos se definen aquí hasta que el Agente B los publique en
 * shared/src/projects.ts; entonces se sustituyen por los compartidos.
 */

export interface PropertyProjectSummary {
  id: string;
  project_code: string;
  title: string;
  phase: ProjectPhase;
  operational_status: OperationalStatus;
  progress_percent: string;
}

/** Fila de GET /api/properties (✅ implementado). */
export interface PropertyWithProjects extends Property {
  projects: PropertyProjectSummary[];
}

export interface PropertyEvent {
  id: string;
  property_id: string;
  actor_id: string | null;
  event_type: string;
  changes: Record<string, unknown>;
  comment: string | null;
  created_at: string;
}

/** GET /api/properties/:id — provisional (Agente B). */
export interface PropertyDetail {
  property: Property;
  projects: PropertyProjectSummary[];
  events?: PropertyEvent[];
}

export interface PropertyInput {
  propertyCode: string;
  propertyType: PropertyType;
  name: string;
  address?: string;
  sector?: string;
  ownerUserId?: string | null;
  areaM2?: number | null;
}

export const propertyKeys = {
  all: ["properties"] as const,
  list: () => [...propertyKeys.all, "list"] as const,
  detail: (id: string) => [...propertyKeys.all, "detail", id] as const,
};

export function useProperties() {
  return useQuery({
    queryKey: propertyKeys.list(),
    queryFn: () => api.get<{ properties: PropertyWithProjects[] }>("/api/properties"),
    select: (data) => data.properties,
  });
}

/** Todo el inventario visible, sin paginar: lo usa el mapa general. */
export function useMapProperties() {
  return useQuery({
    queryKey: [...propertyKeys.list(), "mapa"],
    queryFn: () => api.get<{ properties: PropertyWithProjects[] }>("/api/properties/mapa"),
    select: (data) => data.properties,
  });
}

export function useProperty(id: string | undefined) {
  return useQuery({
    queryKey: propertyKeys.detail(id ?? ""),
    queryFn: () => api.get<PropertyDetail>(`/api/properties/${id}`),
    enabled: Boolean(id),
  });
}

export function useCreateProperty() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PropertyInput) =>
      api.post<{ property: Property }>("/api/properties", { ...input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
  });
}

export function useUpdateProperty(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<PropertyInput> & { comment?: string }) =>
      api.patch<{ property: Property }>(`/api/properties/${id}`, { ...input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: propertyKeys.all }),
  });
}
