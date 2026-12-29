// Accesibilidad de pantallas clave con axe-core: entrada, Mis Propiedades, ficha de expediente
// del propietario, bandeja de Control de Obras y biblioteca de normativa (R1.5). Las respuestas de la API son las reales del
// seed demo (fixtures/seed-responses.json, capturadas con fastify.inject; datos ficticios).
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../test/axe";
import seed from "../test/fixtures/seed-responses.json";
import { fakeSession, mockApi, testQueryClient } from "../test/utils";
import { SessionContext, type SessionValue } from "../lib/session";
import { ToastProvider } from "../ui/Toast";
import LoginPage from "./login/LoginPage";
import ControlDeObras from "./mvp/ControlDeObras";
import NormativaPage from "./mvp/NormativaPage";
import OwnerDashboard from "./mvp/OwnerDashboard";
import ProjectDetails from "./mvp/ProjectDetails";

const P1 = "b0000000-0000-4000-8000-000000000001";

/** Pantalla dentro de un <main> con su ruta, como en el Layout real. */
function renderScreen(
  ui: ReactElement,
  { route, path, session }: { route: string; path: string; session: SessionValue },
) {
  return render(
    <SessionContext.Provider value={session}>
      <QueryClientProvider client={testQueryClient()}>
        <MemoryRouter initialEntries={[route]}>
          <ToastProvider>
            <main>
              <Routes>
                <Route path={path} element={ui} />
              </Routes>
            </main>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </SessionContext.Provider>,
  );
}

describe("axe · el arnés detecta infracciones", () => {
  it("un botón sin nombre y una imagen sin alt se reportan", async () => {
    const { container } = render(
      <div>
        <button type="button" />
        <img src="x.png" />
      </div>,
    );
    const ids = (await axeViolations(container)).map((line) => line.split(" ")[0]);
    expect(ids).toEqual(expect.arrayContaining(["button-name", "image-alt"]));
  });
});

describe("axe · pantallas clave", () => {
  it("entrada (selector de persona)", async () => {
    mockApi({ "/api/auth/personas": seed.personas });
    const { container } = renderScreen(<LoginPage />, {
      route: "/login",
      path: "/login",
      session: fakeSession([]),
    });
    expect(await screen.findByRole("button", { name: /Iniciar Sesión/ })).toBeInTheDocument();
    expect(await axeViolations(container, { fullPage: true })).toEqual([]);
  });

  it("Mis Propiedades (propietario)", async () => {
    mockApi({ "/api/properties": seed.ownerProperties });
    const { container } = renderScreen(<OwnerDashboard />, {
      route: "/propietario/mis-propiedades",
      path: "/propietario/mis-propiedades",
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText(seed.ownerProperties.properties[0]!.name)).toBeInTheDocument();
    expect(await axeViolations(container, { fullPage: true })).toEqual([]);
  });

  it("ficha de expediente (propietario)", async () => {
    mockApi({
      [`/api/projects/${P1}`]: seed.ownerProject,
      [`/api/projects/${P1}/documents`]: seed.ownerDocuments,
      [`/api/projects/${P1}/events`]: seed.ownerEvents,
    });
    const { container } = renderScreen(<ProjectDetails />, {
      route: `/propietario/mis-propiedades/${P1}`,
      path: "/propietario/mis-propiedades/:id",
      session: fakeSession(["propietario"]),
    });
    expect(
      await screen.findByRole("heading", { level: 1, name: seed.ownerProject.project.title }),
    ).toBeInTheDocument();
    // [ADR 0021] El visor arriba y el trámite en su pestaña (sin agenda ni reportes).
    const tabs = await screen.findByRole("tablist", { name: "Secciones del expediente" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["layersVisor de Planos y Documentos", "assignmentTrámite"]);
    await userEvent.setup().click(within(tabs).getByRole("tab", { name: /Trámite/ }));
    expect(await screen.findByText("Siguiente paso")).toBeInTheDocument();
    expect(await axeViolations(container, { fullPage: true })).toEqual([]);
  });

  it("bandeja de Control de Obras", async () => {
    mockApi({
      "/api/requests": seed.controlRequests,
      "/api/properties": seed.controlProperties,
      "/api/metrics/overview": seed.controlMetrics,
      "/api/contractor-project-requests": seed.controlProjectRequests,
      "/api/projects": seed.controlProjects,
    });
    const { container } = renderScreen(<ControlDeObras />, {
      route: "/control-obras/control",
      path: "/control-obras/control",
      session: fakeSession(["control_obras"]),
    });
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Inspección de cumplimiento normativo",
      }),
    ).toBeInTheDocument();
    expect(await screen.findAllByRole("article")).not.toHaveLength(0);
    expect(await axeViolations(container, { fullPage: true })).toEqual([]);
  });
  it("biblioteca de normativa (R1.5) con búsqueda citada", async () => {
    mockApi({
      "/api/kb/documentos": {
        documents: [
          {
            code: "CSD-PLD-POL-01.02",
            version: "VR.4",
            title: "Manual integrado de procesos, normas y sanciones para obras",
            effective_from: "2026-01-07",
            supersedes: null,
            prevails: true,
            kind: "normativa",
          },
          {
            code: "CSD-PLD-FOR-01.01",
            version: "v03",
            title: "Formulario de Entrega de Proyectos",
            effective_from: null,
            supersedes: null,
            prevails: false,
            kind: "plantilla",
          },
        ],
      },
      "/api/kb/buscar": {
        hits: [
          {
            id: "csd-pld-pol-01-02-019",
            document_code: "CSD-PLD-POL-01.02",
            document_title: "Manual",
            section: "7.3",
            title: "Cerco perimetral e imagen",
            page: 8,
            excerpt: "El «cerco» perimetral será de madera y zinc verde foresta",
            rank: 0.5,
          },
        ],
      },
    });
    const user = (await import("@testing-library/user-event")).default.setup();
    const { container } = renderScreen(<NormativaPage />, {
      route: "/arquitecto/normativa",
      path: "/arquitecto/normativa",
      session: fakeSession(["arquitecto"]),
    });
    expect(await screen.findByText("Prevalece")).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "cerco");
    expect(await screen.findByText(/§7\.3 · pág\. 8/)).toBeInTheDocument();
    expect(await axeViolations(container, { fullPage: true })).toEqual([]);
  });
});
