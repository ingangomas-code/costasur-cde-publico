import { lazy } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { authKeys } from "../features/auth/api";
import { useSession } from "../lib/session";
import { ErrorState } from "../ui";
import { areaForPath } from "./areas";

const AccessPendingPage = lazy(() => import("../pages/system/AccessPendingPage"));

/**
 * Guarda portada de RequireAuth.tsx del MVP: sin sesión vuelve a la entrada; sin el rol del área
 * (o con el perfil no activo) muestra «Acceso pendiente de autorización». La UI refleja la regla;
 * la autorización real sigue en la BD (RLS y gates).
 */
export function RequireAuth() {
  const { pathname } = useLocation();
  const { profile, hasRole, error } = useSession();
  const queryClient = useQueryClient();

  // La API no respondió a /api/me (caída o límite de peticiones): no es «sin sesión», así que no
  // se expulsa a la entrada; se avisa y se ofrece reintentar.
  if (!profile && error)
    return (
      <main className="grid min-h-dvh place-items-center bg-canvas p-6">
        <h1 className="sr-only">Sesión no verificada</h1>
        <ErrorState
          error={error}
          title="No se pudo verificar tu sesión"
          onRetry={() => void queryClient.invalidateQueries({ queryKey: authKeys.me })}
        />
      </main>
    );
  if (!profile) return <Navigate to="/" replace state={{ from: pathname }} />;

  const allowed = areaForPath(pathname)?.roles ?? [];
  const isAllowed = allowed.length === 0 || allowed.some((role) => hasRole(role));
  if (!isAllowed || profile.status !== "active") return <AccessPendingPage />;

  return <Outlet />;
}
