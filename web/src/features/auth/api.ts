import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { RoleKey } from "../../lib/roles";

/** Persona demo del selector (GET /api/auth/personas, solo modo persona). */
export interface Persona {
  id: string;
  email: string;
  display_name: string;
  roles: RoleKey[];
}

export const authKeys = {
  me: ["me"] as const,
  personas: ["personas"] as const,
};

export function usePersonas(enabled = true) {
  return useQuery({
    queryKey: authKeys.personas,
    queryFn: () => api.get<{ personas: Persona[] }>("/api/auth/personas"),
    select: (data) => data.personas,
    staleTime: Infinity,
    enabled,
  });
}
