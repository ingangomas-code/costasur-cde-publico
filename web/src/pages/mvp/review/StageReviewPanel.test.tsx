import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakeSession, mockApi, renderWithProviders } from "../../../test/utils";
import { StageReviewPanel } from "./StageReviewPanel";

// El interior del centro documental lo implementa el agente H: aquí solo importa el contrato.
vi.mock("../../../features/documents/components", () => ({
  DocumentViewer: ({ documentId }: { documentId: string }) => <p>Visor {documentId}</p>,
  ReviewDecisionPanel: (props: { versionId: string; stage: string; onDecided?: () => void }) => (
    <button type="button" onClick={props.onDecided}>
      Decidir {props.versionId} en {props.stage}
    </button>
  ),
}));

const version = (id: string, cde_state: string) => ({ id, cde_state, version_number: 1 });
const documents = [
  {
    id: "d1",
    title: "Plano eléctrico",
    category: "electrico",
    cde_state: "shared",
    current_version: version("v1", "shared"),
  },
  {
    id: "d2",
    title: "Plano hidrosanitario",
    category: "hidrosanitario",
    cde_state: "shared",
    current_version: version("v2", "shared"),
  },
  {
    id: "d3",
    title: "Plano eléctrico anterior",
    category: "electrico",
    cde_state: "published",
    current_version: version("v3", "published"),
  },
];
const project = { id: "p2", title: "Ampliación", project_code: "CDE-DEMO-002" };

describe("espacio de revisión por etapa", () => {
  it("lista solo las categorías del revisor y decide sobre la versión sometida", async () => {
    const fetchMock = mockApi({ "/api/projects/p2/documents": { documents, nextCursor: null } });
    renderWithProviders(
      <StageReviewPanel
        project={project}
        stage="planos_tecnicos"
        stageLabel="Planos técnicos"
        categories={["electrico"]}
        noStageText="Sin etapa"
      />,
      { session: fakeSession(["electrica"]) },
    );

    expect(await screen.findByText("1 pendientes · 2 archivos")).toBeInTheDocument();
    expect(screen.queryByText("Plano hidrosanitario")).not.toBeInTheDocument();

    // Por defecto se abre la versión pendiente de dictamen.
    const decide = screen.getByRole("button", { name: "Decidir v1 en planos_tecnicos" });
    const callsBefore = fetchMock.mock.calls.length;
    fireEvent.click(decide);
    // La decisión refresca los documentos del expediente (fase y estados salen de la API).
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore));
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).startsWith("/api/projects/p2/documents")),
    ).toBe(true);
  });

  it("una versión ya publicada no ofrece decisión", async () => {
    mockApi({ "/api/projects/p2/documents": { documents, nextCursor: null } });
    renderWithProviders(
      <StageReviewPanel
        project={project}
        stage="planos_tecnicos"
        stageLabel="Planos técnicos"
        categories={["electrico"]}
        noStageText="Sin etapa"
      />,
      { session: fakeSession(["electrica"]) },
    );

    fireEvent.click(await screen.findByRole("button", { name: /Plano eléctrico anterior/ }));
    expect(screen.queryByRole("button", { name: /Decidir/ })).not.toBeInTheDocument();
    expect(screen.getByText(/ya tiene dictamen o sigue en borrador/)).toBeInTheDocument();
  });

  it("fuera de la etapa explica por qué no se decide", async () => {
    mockApi({ "/api/projects/p2/documents": { documents, nextCursor: null } });
    renderWithProviders(
      <StageReviewPanel
        project={project}
        stage={null}
        stageLabel="Obra activa"
        categories={["electrico"]}
        noStageText="Eléctrica dictamina durante los planos técnicos."
      />,
      { session: fakeSession(["electrica"]) },
    );

    expect(
      await screen.findByText("Eléctrica dictamina durante los planos técnicos."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Decidir/ })).not.toBeInTheDocument();
  });
});
