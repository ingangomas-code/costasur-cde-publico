import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { testQueryClient } from "../test/utils";
import { ApiError, api, isMissingEndpoint, qs } from "./api";
import { SessionProvider, useSession, type MeResponse, type SessionValue } from "./session";

function me(roles: Array<{ role_key: string; is_active?: boolean }>): MeResponse {
  return {
    authMode: "persona",
    me: {
      profile: { id: "u1", email: "a@b.c", display_name: "Control Demo", status: "active" },
      roles: roles.map((role, index) => ({
        id: `r${index}`,
        role_key: role.role_key as never,
        department_id: null,
        department_slug: null,
        is_active: role.is_active ?? true,
      })),
    },
  };
}

function Probe({ onValue }: { onValue: (value: SessionValue) => void }) {
  const session = useSession();
  onValue(session);
  return <p>{session.loading ? "cargando" : (session.profile?.display_name ?? "sin sesión")}</p>;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("SessionProvider", () => {
  it("expone el rol principal según la prioridad e ignora roles inactivos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          me([
            { role_key: "legal" },
            { role_key: "control_obras" },
            { role_key: "gobernanza", is_active: false },
          ]),
        ),
      ),
    );
    let latest: SessionValue | undefined;
    render(
      <QueryClientProvider client={testQueryClient()}>
        <SessionProvider>
          <Probe onValue={(value) => (latest = value)} />
        </SessionProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Control Demo")).toBeInTheDocument();
    expect(latest?.primaryRole).toBe("control_obras");
    expect(latest?.roleKeys).toEqual(["control_obras", "legal"]);
    expect(latest?.hasRole("gobernanza")).toBe(false);
  });

  it("al cambiar de persona descarta la caché anterior y fija la nueva identidad", async () => {
    let current = me([{ role_key: "propietario" }]);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/auth/persona" && init?.method === "POST") {
        current = me([{ role_key: "arquitecto" }]);
        return json({ ok: true });
      }
      return json(current);
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = testQueryClient();
    client.setQueryData(["properties", "list"], { properties: ["de la persona anterior"] });
    let latest: SessionValue | undefined;
    render(
      <QueryClientProvider client={client}>
        <SessionProvider>
          <Probe onValue={(value) => (latest = value)} />
        </SessionProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Control Demo");
    expect(latest?.primaryRole).toBe("propietario");

    await act(async () => {
      await latest!.signInAs("a0000000-0000-4000-8000-000000000004");
    });

    await waitFor(() => expect(latest?.primaryRole).toBe("arquitecto"));
    expect(client.getQueryData(["properties", "list"])).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/persona",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("cliente de la API", () => {
  it("convierte el error de la API en ApiError con su mensaje", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: "No autorizado" }, 403)),
    );
    await expect(api.get("/api/projects")).rejects.toMatchObject({
      status: 403,
      message: "No autorizado",
    });
  });

  it("reconoce una ruta aún no publicada (404 genérico de Fastify)", () => {
    expect(isMissingEndpoint(new ApiError(404, "Not Found"))).toBe(true);
    expect(isMissingEndpoint(new ApiError(404, "Expediente no encontrado"))).toBe(false);
  });

  it("informa la falta de conexión sin lanzar TypeError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(api.get("/api/me")).rejects.toMatchObject({ status: 0 });
  });

  it("construye query strings sin claves vacías", () => {
    expect(qs({ phase: "obra_activa", status: undefined, limit: 20, q: "" })).toBe(
      "?phase=obra_activa&limit=20",
    );
    expect(qs({})).toBe("");
  });
});
