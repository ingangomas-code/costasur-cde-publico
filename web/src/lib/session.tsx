import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { authKeys } from "../features/auth/api";
import { api } from "./api";
import { isRoleKey, primaryRole, sortRoles, type RoleKey } from "./roles";

/*
 * Adaptador de identidad en la web: todo acceso a la sesión pasa por aquí (useSession).
 * Hoy: modo persona (selector sin contraseña). Mañana: sesión real, sin tocar las pantallas.
 */

export interface Profile {
  id: string;
  email: string;
  display_name: string;
  status: "pending" | "active" | "suspended";
}

export interface RoleGrant {
  id: string;
  role_key: RoleKey;
  department_id: string | null;
  department_slug: string | null;
  is_active: boolean;
}

export type AuthMode = "persona" | "session";

export interface MeResponse {
  me: { profile: Profile; roles: RoleGrant[] } | null;
  authMode: AuthMode;
}

export interface SessionValue {
  loading: boolean;
  /** La API no respondió a /api/me (sin conexión o caída). */
  error: unknown;
  profile: Profile | null;
  roles: RoleGrant[];
  /** Claves de rol activas, ordenadas por prioridad. */
  roleKeys: RoleKey[];
  primaryRole: RoleKey | null;
  authMode: AuthMode;
  hasRole: (role: RoleKey) => boolean;
  /** Entra como una persona (modo persona, sin contraseña). */
  signInAs: (userId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: authKeys.me,
    queryFn: () => api.get<MeResponse>("/api/me"),
    staleTime: 60_000,
  });

  const value = useMemo<SessionValue>(() => {
    const roles = (data?.me?.roles ?? []).filter(
      (role) => role.is_active && isRoleKey(role.role_key),
    );
    const roleKeys = sortRoles(roles.map((role) => role.role_key));

    // Al cambiar de identidad se descarta toda la caché de la sesión anterior (nada sobrevive) y
    // se fija la nueva identidad de una vez: así no hay parpadeo de «cargando» ni de la entrada.
    const resetSession = async () => {
      const next = await api.get<MeResponse>("/api/me");
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== authKeys.me[0] });
      queryClient.setQueryData(authKeys.me, next);
    };

    return {
      loading: isLoading,
      error,
      profile: data?.me?.profile ?? null,
      roles,
      roleKeys,
      primaryRole: primaryRole(roleKeys),
      authMode: data?.authMode ?? "persona",
      hasRole: (role) => roleKeys.includes(role),
      async signInAs(userId) {
        await api.post("/api/auth/persona", { userId });
        await resetSession();
      },
      async signOut() {
        await api.post("/api/auth/logout");
        await resetSession();
      },
    };
  }, [data, isLoading, error, queryClient]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession debe usarse dentro de SessionProvider");
  return context;
}
