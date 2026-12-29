import type { Project } from "@cde/shared";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ContractorWorkflows } from "./ContractorWorkflows";

const project = (phase: Project["phase"]): Project =>
  ({
    id: "p1",
    property_id: "a1",
    project_code: "CDE-DEMO-001",
    title: "Villa Punta Aguila I #51 (demo)",
    project_type: "remodelacion",
    phase,
    cde_status: "shared",
    operational_status: phase === "obra_activa" ? "obra_activa" : "aprobado",
    progress_percent: "38.00",
    created_by: "u1",
    start_date: null,
    target_end_date: null,
    created_at: "2026-10-01T10:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
  }) as Project;

const routes = (requests: unknown[] = []) => ({
  "/api/projects/p1/requests": { requests, request: { id: "r9" } },
  "/api/projects/p1/logbook": { entries: [], entry: { id: "l9" } },
  "/api/projects/p1/incidents": { incidents: [] },
  "/api/projects/p1/inspections": { inspections: [] },
});

const session = fakeSession(["contratista"]);
const button = (name: RegExp) => screen.getByRole("button", { name });

describe("ContractorWorkflows", () => {
  it("bloquea todo antes del inicio de obra", async () => {
    mockApi(routes());
    renderWithProviders(<ContractorWorkflows project={project("planos_tecnicos")} />, { session });
    await waitFor(() => expect(button(/Solicitar Inicio de Obra/)).toBeDisabled());
    expect(button(/Solicitar Inspección/)).toBeDisabled();
    expect(button(/Añadir a Bitácora/)).toBeDisabled();
    expect(button(/Reportar Incidencia/)).toBeDisabled();
  });

  it("en inicio de obra solicita el inicio, salvo si ya hay uno en trámite", async () => {
    mockApi(routes([{ id: "r1", request_type: "inicio_obra", status: "submitted" }]));
    renderWithProviders(<ContractorWorkflows project={project("inicio_obra")} />, { session });
    expect(await screen.findByText(/está en revisión por Control de Obras/)).toBeInTheDocument();
    expect(button(/Solicitar Inicio de Obra/)).toBeDisabled();
  });

  it("registra una entrada de bitácora en obra activa", async () => {
    const fetchMock = mockApi(routes());
    const user = userEvent.setup();
    renderWithProviders(<ContractorWorkflows project={project("obra_activa")} />, { session });
    await waitFor(() => expect(button(/Añadir a Bitácora/)).toBeEnabled());
    expect(button(/Solicitar Inicio de Obra/)).toBeDisabled();

    await user.click(button(/Añadir a Bitácora/));
    const form = screen.getByRole("form", { name: "Registrar visita en bitácora" });
    // El avance estimado es opcional y no se precarga con el del expediente.
    expect(within(form).getByLabelText(/Avance estimado/)).toHaveValue(null);

    await user.click(within(form).getByRole("button", { name: /Enviar al expediente/ }));
    expect(
      await within(form).findByText("Describe lo observado o el hallazgo."),
    ).toBeInTheDocument();

    await user.type(within(form).getByLabelText(/Descripción/), "Vaciado de losa nivel 2");
    await user.click(within(form).getByRole("button", { name: /Enviar al expediente/ }));

    expect(await screen.findByText("Entrada de bitácora guardada en el expediente.")).toBeVisible();
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    const post = calls.find(([, init]) => init?.method === "POST");
    expect(post?.[0]).toBe("/api/projects/p1/logbook");
    const body = JSON.parse(String(post?.[1]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      title: "Visita de obra",
      description: "Vaciado de losa nivel 2",
    });
    expect(body).not.toHaveProperty("progressPercent");
  });
});
