import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { primaryRole, type RoleKey } from "../lib/roles";
import { SessionContext, type SessionValue } from "../lib/session";
import { ToastProvider } from "../ui/Toast";

/** Sesión falsa para probar pantallas y guardas sin API. */
export function fakeSession(roles: RoleKey[], overrides: Partial<SessionValue> = {}): SessionValue {
  return {
    loading: false,
    error: null,
    profile: roles.length
      ? {
          id: "u-test",
          email: "test@costasur.com",
          display_name: "Persona de Prueba",
          status: "active",
        }
      : null,
    roles: roles.map((role, index) => ({
      id: `r${index}`,
      role_key: role,
      department_id: null,
      department_slug: null,
      is_active: true,
    })),
    roleKeys: roles,
    primaryRole: primaryRole(roles),
    authMode: "persona",
    hasRole: (role) => roles.includes(role),
    signInAs: vi.fn(async () => undefined),
    signOut: vi.fn(async () => undefined),
    ...overrides,
  };
}

/**
 * Respuestas de la API por ruta (sin BD: aquí solo se prueba la web). Una ruta no listada
 * responde como Fastify a una ruta inexistente: 404 { error: "Not Found" }.
 */
export function mockApi(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = url.split("?")[0] ?? url;
    const found = Object.prototype.hasOwnProperty.call(routes, path);
    return new Response(JSON.stringify(found ? routes[path] : { error: "Not Found" }), {
      status: found ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function testQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

interface Options {
  route?: string;
  session?: SessionValue;
}

export function renderWithProviders(ui: ReactElement, { route = "/", session }: Options = {}) {
  const client = testQueryClient();
  const tree = (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <ToastProvider>{ui}</ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return render(
    session ? <SessionContext.Provider value={session}>{tree}</SessionContext.Provider> : tree,
  );
}
