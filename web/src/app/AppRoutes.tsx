import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { Splash } from "../brand/Splash";
import { useSession } from "../lib/session";
import { AREAS, type AreaConfig, type RouteEntry } from "./areas";
import { PAGES } from "./pages";
import { RequireAuth } from "./RequireAuth";

const Layout = lazy(() => import("../layout/Layout"));
const LoginPage = lazy(() => import("../pages/login/LoginPage"));
const UiPreviewPage = lazy(() => import("../pages/ui-preview/UiPreviewPage"));
const NotFoundPage = lazy(() => import("../pages/system/NotFoundPage"));
const VerifySealPage = lazy(() => import("../pages/public/VerifySealPage"));
const VerifyCertificatePage = lazy(() => import("../pages/public/VerifyCertificatePage"));

function Page({ entry }: { entry: RouteEntry }) {
  const Component = PAGES[entry.page].component;
  return (
    <Suspense fallback={<Splash mode="inline" message="Cargando…" />}>
      <Component {...entry.props} />
    </Suspense>
  );
}

/**
 * Biblioteca de normativa (R1.5): disponible en todas las áreas como {base}/normativa. No se
 * añade a la navegación lateral (la navegación la decide el autor); se enlaza desde las fichas.
 */
const NORMATIVA: RouteEntry = { path: "normativa", page: "normativa" };

/** Rutas de un área con su Layout, igual que App.tsx del MVP. */
function areaRoutes(area: AreaConfig) {
  return (
    <Route key={area.key} path={area.base} element={<Layout area={area.key} />}>
      {area.routes.map((entry) =>
        entry.path === "" ? (
          <Route key="index" index element={<Page entry={entry} />} />
        ) : (
          <Route key={entry.path} path={entry.path} element={<Page entry={entry} />} />
        ),
      )}
      <Route key={NORMATIVA.path} path={NORMATIVA.path} element={<Page entry={NORMATIVA} />} />
    </Route>
  );
}

export function AppRoutes() {
  const { authMode } = useSession();
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/" element={<LoginPage />} />
        {/* Verificación pública del QR de los planos sellados (R2.5 / U7): sin sesión. */}
        <Route path="/verificar/:token" element={<VerifySealPage />} />
        {/* Verificación pública del QR del Certificado de Terminación de Obra (0084). */}
        <Route path="/verificar/certificado/:token" element={<VerifyCertificatePage />} />
        {/* Vista previa del sistema de diseño: solo en modo persona (local/demo). */}
        <Route
          path="/_ui"
          element={authMode === "persona" ? <UiPreviewPage /> : <NotFoundPage />}
        />
        <Route element={<RequireAuth />}>{AREAS.map(areaRoutes)}</Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
