import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { ROLE_KEYS } from "../lib/roles";
import { fakeSession, mockApi, renderWithProviders } from "../test/utils";
import { AppRoutes } from "./AppRoutes";
import { AREAS, DESTINATIONS, areaForPath, joinPath } from "./areas";
import { SIDEBAR_ACTION, SIDEBAR_LINKS } from "./navigation";
import { PAGES } from "./pages";

// Las pantallas se cargan de forma diferida: la primera transformación en frío puede tardar.
const WAIT = { timeout: 5000 };

/** Rutas de CDE-COSTASUR-MVP/src/App.tsx (sin la entrada "/"), que deben conservarse tal cual. */
const MVP_ROUTES = [
  "/gobernanza",
  "/gobernanza/solicitudes",
  "/gobernanza/calendario",
  "/propietario",
  "/propietario/mis-propiedades",
  "/propietario/mis-propiedades/:id",
  "/propietario/mis-propiedades/:id/documentos/:documentId",
  "/arquitecto",
  "/arquitecto/mis-proyectos",
  "/contratista",
  "/contratista/obras-activas",
  "/revision-tecnica",
  "/revision-tecnica/revision",
  "/revision-tecnica/proyectos",
  "/revision-tecnica/proyectos/:id",
  "/revision-tecnica/calendario",
  "/control-obras",
  "/control-obras/control",
  "/control-obras/proyectos",
  "/control-obras/proyectos/:id",
  "/control-obras/calendario",
  ...["legal", "electrica", "hidrosanitaria", "paisajismo", "mensura", "seguridad"].flatMap(
    (key) => [
      `/${key}`,
      `/${key}/${key === "legal" ? "validaciones" : "revision"}`,
      `/${key}/proyectos`,
      `/${key}/proyectos/:id`,
      `/${key}/calendario`,
    ],
  ),
  "/admin",
  "/admin/mapa",
  "/admin/dashboard",
  "/admin/proyectos",
  "/admin/departamentos",
  "/admin/proyectos/:id",
  // Añadida en la reorientación: la ficha de Administración es de supervisión; los documentos
  // del expediente se abren aquí.
  "/admin/proyectos/:id/documentos",
  "/admin/calendario",
];

const ROUTES = AREAS.flatMap((area) => area.routes.map((entry) => joinPath(area.base, entry.path)));

describe("mapa de rutas del MVP", () => {
  it("conserva exactamente las rutas de App.tsx", () => {
    expect([...ROUTES].sort()).toEqual([...MVP_ROUTES].sort());
  });

  it("registra todas las pantallas que usan las rutas", () => {
    for (const area of AREAS) {
      for (const entry of area.routes) expect(PAGES[entry.page]).toBeDefined();
    }
  });

  it("lleva a cada uno de los 13 roles a un destino de su área (Login.tsx)", () => {
    expect(ROLE_KEYS).toHaveLength(13);
    for (const role of ROLE_KEYS) {
      expect(areaForPath(DESTINATIONS[role])?.roles).toContain(role);
      expect(ROUTES).toContain(DESTINATIONS[role]);
    }
    expect(DESTINATIONS.propietario).toBe("/propietario/mis-propiedades");
    expect(DESTINATIONS.arquitecto).toBe("/arquitecto/mis-proyectos");
    expect(DESTINATIONS.contratista).toBe("/contratista/obras-activas");
  });

  it("no da dashboard global al propietario", () => {
    const owner = AREAS.find((area) => area.key === "propietario");
    expect(owner?.routes.map((entry) => entry.page)).not.toContain("dashboardAnalytics");
  });

  it("solo enlaza desde el Sidebar a rutas existentes", () => {
    for (const links of Object.values(SIDEBAR_LINKS)) {
      for (const link of links) expect(ROUTES).toContain(link.to);
    }
    for (const action of Object.values(SIDEBAR_ACTION)) {
      if (action.to) expect(ROUTES).toContain(action.to.split("?")[0]);
    }
  });
});

// La primera pantalla compila las rutas diferidas en frío: con la máquina cargada pasa de 5 s.
describe("rutas por rol", { timeout: 15_000 }, () => {
  it("lleva al propietario con sesión desde / a Mis Propiedades", async () => {
    mockApi({ "/api/properties": { properties: [] } });
    renderWithProviders(<AppRoutes />, { route: "/", session: fakeSession(["propietario"]) });
    expect(await screen.findByRole("heading", { name: "Mis Propiedades" }, WAIT)).toBeVisible();
    expect(
      await screen.findByText("Aún no tienes propiedades autorizadas", undefined, WAIT),
    ).toBeVisible();
  });

  it("muestra el Sidebar del MVP para Control de Obras", async () => {
    mockApi({ "/api/projects": { projects: [] } });
    renderWithProviders(<AppRoutes />, {
      route: "/control-obras",
      session: fakeSession(["control_obras"]),
    });
    expect(
      await screen.findByRole("heading", { name: "Dashboard Control de Obras" }, WAIT),
    ).toBeVisible();
    const labels = ["Control de Obras General", "Proyectos", "Dashboard", "Calendario"];
    for (const label of labels) {
      expect(screen.getAllByRole("link", { name: label }).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByRole("button", { name: "Cerrar Sesión" }).length).toBeGreaterThan(0);
  });

  it("muestra «Acceso pendiente de autorización» sin el rol del área", async () => {
    mockApi({});
    renderWithProviders(<AppRoutes />, { route: "/admin", session: fakeSession(["propietario"]) });
    expect(
      await screen.findByRole("heading", { name: "Acceso pendiente de autorización" }, WAIT),
    ).toBeVisible();
  });

  it("deja entrar al Administrador General en las áreas departamentales", async () => {
    mockApi({ "/api/projects": { projects: [] } });
    renderWithProviders(<AppRoutes />, {
      route: "/legal",
      session: fakeSession(["admin_general"]),
    });
    expect(
      await screen.findByRole("heading", { name: "Dashboard Departamento Legal" }, WAIT),
    ).toBeVisible();
  });

  it("no deja al Administrador General en los portales personales (propietario, arquitecto, contratista)", async () => {
    for (const route of [
      "/propietario/mis-propiedades",
      "/arquitecto/mis-proyectos",
      "/contratista/obras-activas",
    ]) {
      mockApi({});
      const { unmount } = renderWithProviders(<AppRoutes />, {
        route,
        session: fakeSession(["admin_general"]),
      });
      expect(
        await screen.findByRole("heading", { name: "Acceso pendiente de autorización" }, WAIT),
      ).toBeVisible();
      unmount();
    }
  });

  it("si la API no responde a /api/me (p. ej. 429) avisa y no expulsa a la entrada", async () => {
    mockApi({});
    renderWithProviders(<AppRoutes />, {
      route: "/admin",
      session: fakeSession([], { error: new ApiError(429, "Demasiadas peticiones") }),
    });
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudo verificar tu sesión");
    expect(screen.getByRole("button", { name: /Reintentar/ })).toBeVisible();
  });

  it("devuelve a la entrada si no hay sesión", async () => {
    mockApi({ "/api/auth/personas": { personas: [] } });
    renderWithProviders(<AppRoutes />, { route: "/admin", session: fakeSession([]) });
    expect(await screen.findByRole("button", { name: /Iniciar Sesión/ }, WAIT)).toBeVisible();
    expect(screen.getByLabelText("Perfil de Demostración")).toHaveValue("propietario");
  });

  it("indica «servicio en preparación» si la ruta de la API aún no existe", async () => {
    mockApi({});
    renderWithProviders(<AppRoutes />, {
      route: "/legal/proyectos",
      session: fakeSession(["legal"]),
    });
    expect(await screen.findByText("Servicio en preparación", undefined, WAIT)).toBeVisible();
  });

  it("solo publica /_ui en modo persona", async () => {
    mockApi({});
    renderWithProviders(<AppRoutes />, {
      route: "/_ui",
      session: fakeSession(["admin_general"], { authMode: "session" }),
    });
    expect(
      await screen.findByRole("heading", { name: "Esta página no existe" }, WAIT),
    ).toBeVisible();
  });
});
