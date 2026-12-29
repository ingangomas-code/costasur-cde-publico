// [0091] Comentarios bajo el plano, versiones y Documentación del expediente.
import type {
  AnnotationThreadView,
  CorrespondenceResponse,
  DocumentVersionView,
} from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { CommentThreads } from "./CommentThreads";
import { CostasurList } from "./CostasurList";
import { workspaceMode, WorkspaceModeContext, type WorkspaceAudience } from "./mode";
import { VersionStrip } from "./VersionStrip";

const THREADS: AnnotationThreadView[] = [
  {
    id: "a-1",
    document_version_id: "v-2",
    author_id: "u-test",
    author_name: null,
    author_label: "Control de Obras",
    page_number: 1,
    annotation_type: "rectangle",
    x: 10,
    y: 20,
    width: 30,
    height: 15,
    content: "Confirmar la cota del lindero este",
    visibility: "published",
    status: "open",
    created_at: "2026-11-27T10:00:00Z",
    updated_at: "2026-11-27T10:00:00Z",
    version_number: 2,
    replies: [
      {
        id: "r-1",
        annotation_id: "a-1",
        author_id: "u-contratista",
        author_label: "Contratista",
        content: "Confirmado en sitio",
        created_at: "2026-11-28T10:00:00Z",
      },
    ],
  },
  {
    id: "a-0",
    document_version_id: "v-1",
    author_id: "u-otro",
    author_name: null,
    author_label: "Dpto. de Arquitectura",
    page_number: 1,
    annotation_type: "marker",
    x: 5,
    y: 5,
    width: null,
    height: null,
    content: "El retiro lateral norte marca 2,50 m",
    visibility: "published",
    status: "resolved",
    created_at: "2026-11-08T10:00:00Z",
    updated_at: "2026-11-21T10:00:00Z",
    version_number: 1,
    replies: [],
  },
];

function renderThreads(audience: WorkspaceAudience, roles: Parameters<typeof fakeSession>[0]) {
  return renderWithProviders(
    <WorkspaceModeContext.Provider value={workspaceMode(audience)}>
      <CommentThreads
        documentId="d-1"
        threads={THREADS}
        versionNumber={2}
        selectedId={null}
        numbers={new Map([["a-1", 1]])}
        onSelect={() => undefined}
      />
    </WorkspaceModeContext.Provider>,
    { session: fakeSession(roles) },
  );
}

describe("comentarios bajo el plano", () => {
  it("plegados, con lo abierto, la versión y las respuestas", async () => {
    const user = userEvent.setup();
    const { container } = renderThreads("contratista", ["contratista"]);
    expect(screen.getByText("2 en total · 1 en la v2")).toBeInTheDocument();
    expect(screen.getByText("1 abierto")).toBeInTheDocument();
    await user.click(screen.getByText("Comentarios"));
    expect(screen.getByText("En la v2")).toBeInTheDocument();
    expect(screen.getByText("De otras versiones")).toBeInTheDocument();
    expect(screen.getByText(/Rectángulo #1 · v2 · Control de Obras/)).toBeInTheDocument();
    expect(screen.getByText("Confirmado en sitio")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("el contratista responde con Enter; el comentario resuelto ya no se responde", async () => {
    const fetchMock = mockApi({
      "/api/annotations/a-1/replies": { reply: { id: "r-2" } },
      "/api/documents/d-1/annotations": { annotations: THREADS },
    });
    const user = userEvent.setup();
    renderThreads("contratista", ["contratista"]);
    await user.click(screen.getByText("Comentarios"));
    const fields = screen.getAllByRole("textbox", { name: "Responder" });
    expect(fields).toHaveLength(1);
    await user.type(fields[0]!, "Se corrige en la v3{Enter}");
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await vi.waitFor(() =>
      expect(
        calls.some(
          ([url, init]) =>
            url === "/api/annotations/a-1/replies" &&
            init?.method === "POST" &&
            String(init.body).includes("Se corrige en la v3"),
        ),
      ).toBe(true),
    );
  });

  it("el propietario ve los planos y su estado, no los comentarios", () => {
    const owner = workspaceMode("propietario");
    expect(owner.seesComments).toBe(false);
    expect(owner.canReply).toBe(false);
    expect(owner.canAnnotate).toBe(false);
    for (const audience of ["tramita", "contratista", "revision", "inspeccion"] as const) {
      expect(workspaceMode(audience).seesComments).toBe(true);
    }
  });

  it("Costasur resuelve lo que escribió", async () => {
    const user = userEvent.setup();
    renderThreads("inspeccion", ["control_obras"]);
    await user.click(screen.getByText("Comentarios"));
    // Solo el suyo (autor u-test) y abierto.
    expect(screen.getAllByRole("button", { name: "Resolver" })).toHaveLength(1);
  });
});

describe("tira de versiones", () => {
  const version = (id: string, number: number): DocumentVersionView =>
    ({
      id,
      version_number: number,
      created_at: `2026-11-0${number}T12:00:00Z`,
    }) as DocumentVersionView;

  it("la vigente en verde y las anteriores para consultar", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <VersionStrip
        versions={[version("v-1", 1), version("v-2", 2)]}
        currentId="v-2"
        viewingId="v-2"
        onOpen={onOpen}
      />,
    );
    const strip = screen.getByRole("group", { name: "Versiones" });
    const current = within(strip).getByRole("button", { name: "v2, vigente" });
    expect(current).toHaveClass("bg-accent");
    expect(current).toHaveAttribute("aria-pressed", "true");
    await user.click(within(strip).getByRole("button", { name: "v1, anterior" }));
    expect(onOpen).toHaveBeenCalledWith("v-1");
  });

  it("con una sola versión y sin carga, no se muestra", () => {
    renderWithProviders(
      <VersionStrip
        versions={[version("v-1", 1)]}
        currentId="v-1"
        viewingId="v-1"
        onOpen={vi.fn()}
      />,
    );
    expect(screen.queryByRole("group", { name: "Versiones" })).not.toBeInTheDocument();
  });
});

describe("Documentación del expediente", () => {
  it("cartas, formularios y comunicaciones en sus grupos", () => {
    const base = {
      project_id: "p-1",
      description: null,
      cde_state: "published",
      visible_to_owner: true,
      created_by: "u-1",
      created_at: "2026-11-20T12:00:00Z",
      updated_at: "2026-11-20T12:00:00Z",
    };
    const data = {
      documents: [
        {
          ...base,
          id: "c-1",
          category: "carta_directorio",
          title: "Carta de aprobación del Directorio",
          issuer: "Administración General",
          current_version_id: "cv-1",
          current_version: { id: "cv-1", version_number: 1 },
        },
      ],
      forms: [
        {
          ...base,
          id: "f-1",
          category: "formulario_entrega",
          title: "Formulario de Entrega 01.01",
          issuer: "Arquitecto",
          current_version_id: "fv-2",
          current_version: { id: "fv-2", version_number: 2 },
        },
      ],
      messages: [],
    } as unknown as CorrespondenceResponse;
    renderWithProviders(
      <CostasurList data={data} projectType="remodelacion" picked={null} onPick={vi.fn()} />,
    );
    expect(screen.getByText("Documentación del expediente")).toBeInTheDocument();
    expect(screen.getByText("Cartas y aprobaciones")).toBeInTheDocument();
    expect(screen.getByText("Formularios")).toBeInTheDocument();
    expect(screen.getByText("Formulario de Entrega 01.01")).toBeInTheDocument();
    expect(screen.getByText(/Arquitecto · .* · v2/)).toBeInTheDocument();
  });
});
