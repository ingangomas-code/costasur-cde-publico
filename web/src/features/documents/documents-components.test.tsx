import type { DocumentListItem, DocumentVersionView } from "@cde/shared";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fakeSession, renderWithProviders } from "../../test/utils";
import { DocumentCenter, DocumentUploadButton, ReviewDecisionPanel } from "./components";

const PROJECT = "p-1";

interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** fetch simulado por «MÉTODO ruta»; registra las llamadas para comprobar cuerpos. */
function stubFetch(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const path = url.split("?")[0] ?? url;
    const method = init?.method ?? "GET";
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const route = routes[`${method} ${path}`];
    return new Response(JSON.stringify(route ? route.body : { error: "Not Found" }), {
      status: route ? (route.status ?? 200) : 404,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

/** XMLHttpRequest mínimo: informa progreso y responde con el estado indicado. */
function stubXhr(status: number, body: unknown) {
  const sent: FormData[] = [];
  class FakeXhr {
    upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
    status = 0;
    responseText = "";
    responseType = "";
    withCredentials = false;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    open() {}
    abort() {
      this.onabort?.();
    }
    getResponseHeader() {
      return "application/json";
    }
    send(form: FormData) {
      sent.push(form);
      queueMicrotask(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent);
        this.status = status;
        this.responseText = JSON.stringify(body);
        this.onload?.();
      });
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

function pdf(name = "plano.pdf", size = 1024) {
  return new File([new Uint8Array(size)], name, { type: "application/pdf" });
}

function version(overrides: Partial<DocumentVersionView> = {}): DocumentVersionView {
  return {
    id: "v1",
    document_id: "d1",
    version_number: 1,
    original_filename: "plano.pdf",
    mime_type: "application/pdf",
    file_size_bytes: 2048,
    checksum_sha256: "b".repeat(64),
    cde_state: "shared",
    uploaded_by: "u1",
    submitted_at: "2026-11-01T10:00:00Z",
    reviewed_at: null,
    approved_at: null,
    rejected_at: null,
    rejection_reason: null,
    created_at: "2026-11-01T10:00:00Z",
    ...overrides,
  };
}

function doc(
  overrides: Partial<DocumentListItem> & { current_version: DocumentVersionView | null },
) {
  return {
    id: "d1",
    project_id: PROJECT,
    category: "electrico",
    title: "Plano eléctrico",
    description: null,
    cde_state: "shared",
    visible_to_owner: false,
    current_version_id: overrides.current_version?.id ?? null,
    created_by: "u1",
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    ...overrides,
  } satisfies DocumentListItem;
}

describe("DocumentUploadButton", () => {
  it("valida antes de subir: formato no admitido bloquea el envío", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderWithProviders(<DocumentUploadButton projectId={PROJECT} category="electrico" />, {
      session: fakeSession(["arquitecto"]),
    });
    await user.click(screen.getByRole("button", { name: "Cargar documento" }));
    await user.upload(screen.getByLabelText("Archivo"), new File(["x"], "virus.exe"));
    expect(screen.getByRole("alert")).toHaveTextContent("Formato no admitido (.exe)");
    expect(screen.getByRole("button", { name: "Subir documento" })).toBeDisabled();
  });

  it("sube la v1 con progreso y avisa al terminar", async () => {
    const sent = stubXhr(201, {
      document: { id: "d-new", title: "plano electrico" },
      version: version({ id: "v-new", cde_state: "shared" }),
    });
    const onUploaded = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <DocumentUploadButton projectId={PROJECT} category="electrico" onUploaded={onUploaded} />,
      { session: fakeSession(["arquitecto"]) },
    );
    await user.click(screen.getByRole("button", { name: "Cargar documento" }));
    await user.upload(screen.getByLabelText("Archivo"), pdf("plano_electrico.pdf"));
    expect(screen.getByLabelText(/^Título/)).toHaveValue("plano electrico");
    await user.click(screen.getByRole("button", { name: "Subir documento" }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("d-new"));
    const form = sent[0]!;
    expect(form.get("category")).toBe("electrico");
    expect(form.get("title")).toBe("plano electrico");
    expect(form.get("submit")).toBe("true");
    expect(form.get("visibleToOwner")).toBe("false");
    expect(await screen.findByText("plano electrico · v1")).toBeInTheDocument();
  });

  it("sube una nueva versión si recibe documentId y explica el 413", async () => {
    const sent = stubXhr(413, { error: "Payload Too Large" });
    const user = userEvent.setup();
    renderWithProviders(
      <DocumentUploadButton projectId={PROJECT} category="electrico" documentId="d1" />,
      { session: fakeSession(["arquitecto"]) },
    );
    await user.click(screen.getByRole("button", { name: "Cargar nueva versión" }));
    expect(screen.queryByLabelText(/^Título/)).not.toBeInTheDocument();
    await user.upload(screen.getByLabelText("Archivo"), pdf());
    await user.click(screen.getByRole("button", { name: "Subir versión" }));

    expect(await screen.findByText(/supera el tamaño máximo permitido/)).toBeInTheDocument();
    expect(sent[0]!.get("category")).toBeNull();
    expect(sent[0]!.get("file")).toBeInstanceOf(File);
  });

  it("muestra el rechazo de la BD (403) en español", async () => {
    stubXhr(403, { error: "No puedes cargar documentos de esta categoría ahora" });
    const user = userEvent.setup();
    renderWithProviders(<DocumentUploadButton projectId={PROJECT} category="paisajismo" />, {
      session: fakeSession(["paisajismo"]),
    });
    await user.click(screen.getByRole("button", { name: "Cargar documento" }));
    await user.upload(screen.getByLabelText("Archivo"), pdf());
    await user.click(screen.getByRole("button", { name: "Subir documento" }));
    expect(
      await screen.findByText(/No tienes permiso para cargar este documento en la fase actual/),
    ).toHaveTextContent("No puedes cargar documentos de esta categoría ahora");
  });
});

describe("ReviewDecisionPanel", () => {
  it("exige comentario al devolver y envía la decisión con la etapa", async () => {
    const calls = stubFetch({
      [`POST /api/projects/${PROJECT}/reviews`]: { status: 201, body: { project: {} } },
    });
    const onDecided = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <ReviewDecisionPanel
        projectId={PROJECT}
        versionId="v1"
        stage="planos_tecnicos"
        onDecided={onDecided}
      />,
      { session: fakeSession(["revision_tecnica"]) },
    );

    const submit = screen.getByRole("button", { name: "Registrar dictamen" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /Devolver/ }));
    await user.click(submit);
    expect(screen.getByRole("alert")).toHaveTextContent("el comentario es obligatorio");
    expect(calls).toHaveLength(0);

    await user.type(screen.getByLabelText(/Comentario/), "Falta la cota del retiro");
    await user.click(submit);
    await waitFor(() => expect(onDecided).toHaveBeenCalled());
    expect(calls[0]).toEqual({
      method: "POST",
      path: `/api/projects/${PROJECT}/reviews`,
      body: {
        documentVersionId: "v1",
        stage: "planos_tecnicos",
        decision: "devuelto",
        comment: "Falta la cota del retiro",
      },
    });
  });

  it("aprueba sin comentario y explica un rechazo de permisos", async () => {
    stubFetch({
      [`POST /api/projects/${PROJECT}/reviews`]: {
        status: 403,
        body: { error: "Solo el revisor asignado puede dictaminar" },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <ReviewDecisionPanel projectId={PROJECT} versionId="v1" stage="anteproyecto" />,
      { session: fakeSession(["electrica"]) },
    );
    await user.click(screen.getByRole("radio", { name: /Aprobar/ }));
    await user.click(screen.getByRole("button", { name: "Registrar dictamen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La base de datos no permite esta acción para tu rol. (Solo el revisor asignado puede dictaminar).",
    );
  });
});

describe("DocumentCenter", () => {
  const listPath = `GET /api/projects/${PROJECT}/documents`;
  const documents = [
    doc({ id: "d1", current_version: version({ id: "v2", version_number: 2, document_id: "d1" }) }),
    doc({
      id: "d2",
      title: "Memoria de cálculo",
      category: "memoria_descriptiva",
      cde_state: "wip",
      current_version: version({
        id: "v9",
        document_id: "d2",
        cde_state: "wip",
        submitted_at: null,
      }),
    }),
    doc({ id: "d3", title: "Contrato", category: "legal", current_version: version({ id: "v5" }) }),
    doc({
      id: "d4",
      title: "Plano viejo",
      cde_state: "archive",
      current_version: version({ id: "v7", cde_state: "archive" }),
    }),
  ];

  it("lista por categorías con estado, historial, someter y dictaminar", async () => {
    const calls = stubFetch({
      [listPath]: { body: { documents, nextCursor: null } },
      "GET /api/documents/d1": {
        body: {
          document: documents[0],
          versions: [
            version({ id: "v2", version_number: 2 }),
            version({ id: "v1", version_number: 1, original_filename: "plano_v1.pdf" }),
          ],
        },
      },
      "POST /api/document-versions/v9/submit": { body: { version: version({ id: "v9" }) } },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <DocumentCenter
        projectId={PROJECT}
        categories={["electrico", "memoria_descriptiva"]}
        canUpload
        reviewStage="planos_tecnicos"
      />,
      { session: fakeSession(["arquitecto"]) },
    );

    const electric = (await screen.findByText("Plano eléctrico")).closest("li")!;
    expect(screen.queryByText("Contrato")).not.toBeInTheDocument(); // otra categoría
    expect(screen.queryByText("Plano viejo")).not.toBeInTheDocument(); // archivado
    expect(within(electric).getByText("Compartido")).toBeInTheDocument();
    expect(within(electric).getByText("En revisión")).toBeInTheDocument();
    expect(within(electric).getByRole("button", { name: "Dictaminar" })).toBeInTheDocument();
    expect(within(electric).queryByRole("button", { name: "Someter" })).not.toBeInTheDocument();

    await user.click(within(electric).getByRole("button", { name: "Historial" }));
    const history = await within(electric).findByRole("list", { name: "Historial de versiones" });
    expect(within(history).getByText("vigente")).toBeInTheDocument();
    expect(within(history).getByText("Sustituida")).toBeInTheDocument();
    expect(within(history).getAllByRole("link", { name: "Descargar" })[1]).toHaveAttribute(
      "href",
      "/api/document-versions/v1/file?download=1",
    );

    const memo = screen.getByText("Memoria de cálculo").closest("li")!;
    expect(within(memo).getByText("Borrador")).toBeInTheDocument();
    expect(within(memo).queryByRole("button", { name: "Dictaminar" })).not.toBeInTheDocument();
    await user.click(within(memo).getByRole("button", { name: "Someter" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/api/document-versions/v9/submit"),
      ).toBe(true),
    );

    fireEvent.click(screen.getByLabelText(/Mostrar archivados/));
    expect(screen.getByText("Plano viejo")).toBeInTheDocument();
  });

  it("sin permiso de carga no ofrece cargar ni someter", async () => {
    stubFetch({ [listPath]: { body: { documents, nextCursor: null } } });
    renderWithProviders(<DocumentCenter projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText("Memoria de cálculo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cargar documento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Someter" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nueva versión" })).not.toBeInTheDocument();
  });

  it("«Ver» sobre un documento que la página ya muestra lo enfoca allí sin abrir otro visor", async () => {
    stubFetch({ [listPath]: { body: { documents, nextCursor: null } } });
    const onOpenCurrent = vi.fn((id: string) => id === "d1");
    const user = userEvent.setup();
    renderWithProviders(<DocumentCenter projectId={PROJECT} onOpenCurrent={onOpenCurrent} />, {
      session: fakeSession(["revision_tecnica"]),
    });
    const electric = (await screen.findByText("Plano eléctrico")).closest("li")!;
    await user.click(within(electric).getByRole("button", { name: "Ver" }));
    expect(onOpenCurrent).toHaveBeenCalledWith("d1");
    expect(screen.queryByRole("button", { name: "Cerrar visor" })).not.toBeInTheDocument();

    // Un documento que no está en el espacio de trabajo sí abre el visor del centro.
    const contract = screen.getByText("Contrato").closest("li")!;
    await user.click(within(contract).getByRole("button", { name: "Ver" }));
    expect(onOpenCurrent).toHaveBeenCalledWith("d3");
    expect(screen.getByRole("button", { name: "Cerrar visor" })).toBeInTheDocument();
  });

  it("muestra el error de permisos de la API", async () => {
    stubFetch({ [listPath]: { status: 403, body: { error: "Sin acceso al expediente" } } });
    renderWithProviders(<DocumentCenter projectId={PROJECT} />, {
      session: fakeSession(["contratista"]),
    });
    expect(await screen.findByText(/Sin acceso al expediente/)).toBeInTheDocument();
  });
});
