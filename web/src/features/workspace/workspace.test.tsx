import type { DocumentSlot, ProjectSlots } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ExpedienteWorkspace } from "./ExpedienteWorkspace";
import { chooseStage, firstWithDocument, groupsOf } from "./logic";

function slot(
  partial: Partial<DocumentSlot> & Pick<DocumentSlot, "key" | "sheet_key" | "label">,
): DocumentSlot {
  return {
    stage: "planos_tecnicos",
    stage_state: "actual",
    group: "arquitectonicos",
    format: "pdf",
    extensions: ["pdf"],
    category: "arquitectonico",
    rule: "obligatorio",
    multiple: false,
    repeatable: false,
    instance_id: null,
    hint: null,
    sort: 1,
    status: "falta",
    waiver: null,
    pdf_version: null,
    documents: [],
    can_upload: true,
    ...partial,
  };
}

const STRUCTURAL_DOC = {
  id: "d-1",
  title: "Estructural · PDF",
  cde_state: "published" as const,
  version_id: "v-1",
  version_number: 2,
  filename: "estructural.png",
  mime_type: "image/png",
  uploaded_at: "2026-11-28T10:00:00Z",
  rejection_reason: null,
  open_annotations: 1,
};

const DATA: ProjectSlots = {
  project_id: "p-1",
  project_type: "remodelacion",
  phase: "planos_tecnicos",
  stages: [
    {
      stage: "anteproyecto",
      state: "cerrada",
      can_waive: false,
      can_revoke_waiver: false,
      can_add_level: false,
    },
    {
      stage: "planos_tecnicos",
      state: "actual",
      can_waive: true,
      can_revoke_waiver: true,
      can_add_level: true,
    },
  ],
  slots: [
    slot({ key: "tec_planta_n1_pdf", sheet_key: "planta_n1", label: "Planta 1er nivel" }),
    slot({
      key: "tec_planta_n1_dwg",
      sheet_key: "planta_n1",
      label: "Planta 1er nivel",
      format: "dwg",
      extensions: ["dwg", "dxf"],
    }),
    slot({
      key: "tec_planta_sotano_pdf",
      sheet_key: "planta_sotano",
      label: "Planta de sótano",
      rule: "condicional",
      sort: 2,
    }),
    slot({
      key: "tec_estructural_pdf",
      sheet_key: "estructural",
      label: "Estructural",
      group: "ingenierias",
      category: "estructural",
      status: "aprobado",
      documents: [STRUCTURAL_DOC],
      sort: 3,
    }),
    slot({
      key: "tec_estructural_dwg",
      sheet_key: "estructural",
      label: "Estructural",
      group: "ingenierias",
      category: "estructural",
      format: "dwg",
      extensions: ["dwg", "dxf"],
      sort: 4,
    }),
  ],
  missing: ["Falta el PDF de Planta 1er nivel", "Falta el DWG de Estructural"],
  unassigned: [],
};

function routes(extra: Record<string, unknown> = {}) {
  return mockApi({
    "/api/projects/p-1/slots": DATA,
    "/api/documents/d-1": {
      document: {
        id: "d-1",
        project_id: "p-1",
        category: "estructural",
        title: "Estructural · PDF",
        cde_state: "published",
        current_version_id: "v-1",
      },
      versions: [
        {
          id: "v-1",
          document_id: "d-1",
          version_number: 2,
          original_filename: "estructural.png",
          mime_type: "image/png",
          file_size_bytes: 1024,
          checksum_sha256: "a".repeat(64),
          cde_state: "published",
          created_at: "2026-11-28T10:00:00Z",
        },
      ],
      sealable: false,
    },
    ...extra,
  });
}

describe("lógica de los espacios", () => {
  it("agrupa por grupo y cuenta las hojas que piden aprobación", () => {
    const groups = groupsOf(DATA.slots, "planos_tecnicos");
    expect(groups.map((g) => [g.group, g.done, g.need])).toEqual([
      ["arquitectonicos", 0, 2],
      ["ingenierias", 0, 1],
    ]);
    expect(chooseStage(DATA.stages).current?.stage).toBe("planos_tecnicos");
    expect(chooseStage(DATA.stages).previous.map((s) => s.stage)).toEqual(["anteproyecto"]);
  });
});

describe("visor de tres columnas del arquitecto", () => {
  it("muestra los grupos, lo que falta, las tarjetas de carga y abre el plano cargado", async () => {
    routes();
    const { container } = renderWithProviders(
      <ExpedienteWorkspace projectId="p-1" reviews={[]} />,
      {
        session: fakeSession(["arquitecto"]),
      },
    );
    const docs = await screen.findByRole("complementary", { name: "Documentos del expediente" });
    expect(within(docs).getByText("Planos arquitectónicos")).toBeInTheDocument();
    expect(within(docs).getByText("Planos de ingenierías")).toBeInTheDocument();
    expect(within(docs).getByText("Para aprobar faltan 2")).toBeInTheDocument();
    expect(
      within(docs).getByRole("button", { name: "Cargar PDF Planta 1er nivel" }),
    ).toBeInTheDocument();
    expect(
      within(docs).getByRole("button", { name: "Cargar DWG Estructural" }),
    ).toBeInTheDocument();
    // El primer plano cargado se abre solo en el centro, con su nombre en la barra del visor.
    const open = await screen.findByRole("group", { name: "Documento abierto" });
    expect(await within(open).findByText("PDF Estructural")).toBeInTheDocument();
    expect(within(open).getByRole("link", { name: "Descargar" })).toHaveAttribute(
      "href",
      "/api/document-versions/v-1/file?download=1",
    );
    // [0091] El arquitecto no marca: la derecha son los detalles y empieza plegada.
    expect(
      screen.getByRole("complementary", { name: "Detalles de la lámina" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mostrar los detalles" })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marca un espacio condicional como «no aplica» con su motivo", async () => {
    const fetchMock = routes({
      "/api/projects/p-1/slots/planos_tecnicos/planta_sotano/no-aplica": { waiver: {} },
    });
    const user = userEvent.setup();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    await user.click(await screen.findByRole("button", { name: "Marcar «no aplica»" }));
    const dialog = await screen.findByRole("dialog", { name: "«Planta de sótano» no aplica" });
    await user.type(within(dialog).getByRole("textbox"), "La villa no tiene sótano");
    await user.click(within(dialog).getByRole("button", { name: "Marcar «no aplica»" }));
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await vi.waitFor(() =>
      expect(
        calls.some(
          ([url, init]) =>
            url.endsWith("/slots/planos_tecnicos/planta_sotano/no-aplica") &&
            init?.method === "POST" &&
            String(init.body).includes("La villa no tiene sótano"),
        ),
      ).toBe(true),
    );
  });

  it("«Añadir otro nivel» pide el nombre y lo crea", async () => {
    const fetchMock = routes({
      "/api/projects/p-1/slots/planos_tecnicos/niveles": { level: { id: "i-1" } },
    });
    const user = userEvent.setup();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    await user.click(await screen.findByRole("button", { name: "Añadir otro nivel" }));
    const dialog = await screen.findByRole("dialog", { name: "Añadir otro nivel" });
    await user.type(within(dialog).getByRole("textbox"), "Azotea");
    await user.click(within(dialog).getByRole("button", { name: "Añadir nivel" }));
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await vi.waitFor(() =>
      expect(
        calls.some(
          ([url, init]) =>
            url.endsWith("/slots/planos_tecnicos/niveles") && init?.method === "POST",
        ),
      ).toBe(true),
    );
  });
});

describe("versión nueva de un plano aprobado", () => {
  it("solo se ofrece con una modificación abierta (obra autorizada)", async () => {
    routes();
    const { unmount } = renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    await within(await screen.findByRole("group", { name: "Documento abierto" })).findByText(
      "PDF Estructural",
    );
    expect(
      screen.queryByRole("button", { name: "Cargar una versión nueva de PDF Estructural" }),
    ).not.toBeInTheDocument();
    unmount();

    mockApi({
      "/api/projects/p-1/slots": { ...DATA, phase: "obra_activa" },
      "/api/documents/d-1": { document: { id: "d-1" }, versions: [], sealable: false },
    });
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    expect(
      await screen.findByRole("button", { name: "Cargar una versión nueva de PDF Estructural" }),
    ).toBeInTheDocument();
  });
});

describe("versión nueva del contratista", () => {
  it("con una modificación abierta (obra activa) carga la versión nueva, como quien tramita", async () => {
    routes({ "/api/projects/p-1/slots": { ...DATA, phase: "obra_activa" } });
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" audience="contratista" />, {
      session: fakeSession(["contratista"]),
    });
    expect(
      await screen.findByRole("button", { name: "Cargar una versión nueva de PDF Estructural" }),
    ).toBeInTheDocument();
    // «+ v3» en la tira de versiones, debajo del documento.
    expect(await screen.findByRole("button", { name: "Cargar la v3" })).toBeInTheDocument();
  });

  it("sin modificación ni ser quien tramita, no carga", async () => {
    routes();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" audience="contratista" />, {
      session: fakeSession(["contratista"]),
    });
    await within(await screen.findByRole("group", { name: "Documento abierto" })).findByText(
      "PDF Estructural",
    );
    expect(
      screen.queryByRole("button", { name: "Cargar una versión nueva de PDF Estructural" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Cargar la v/ })).not.toBeInTheDocument();
  });
});

describe("el mismo visor para todos los perfiles (cambia el rol)", () => {
  const IN_REVIEW: ProjectSlots = {
    ...DATA,
    slots: DATA.slots.map((item) =>
      item.key === "tec_estructural_pdf" ? { ...item, status: "en_revision" } : item,
    ),
  };
  const DOCUMENTS = {
    documents: [
      {
        id: "d-1",
        project_id: "p-1",
        category: "estructural",
        title: "Estructural · PDF",
        cde_state: "shared",
        visible_to_owner: false,
        current_version: {
          id: "v-1",
          version_number: 2,
          cde_state: "shared",
          original_filename: "estructural.png",
          mime_type: "image/png",
          created_at: "2026-11-28T10:00:00Z",
        },
      },
    ],
  };

  it("el propietario no ve la pestaña de dictamen (es interna) ni comenta", async () => {
    routes();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" audience="propietario" />, {
      session: fakeSession(["propietario"]),
    });
    const aside = await screen.findByRole("complementary", { name: "Detalles de la lámina" });
    // Solo «Detalles»: sin pestañas de dictamen ni de comentar.
    expect(within(aside).queryByRole("tablist")).not.toBeInTheDocument();
    expect(within(aside).queryByRole("tab", { name: "Dictamen" })).not.toBeInTheDocument();
    expect(within(aside).queryByRole("tab", { name: "Comentar" })).not.toBeInTheDocument();
    expect(
      await within(aside).findByText("Solo con una versión nueva; nadie edita el plano."),
    ).toBeInTheDocument();
  });

  it("[0091] quien revisa escribe y marca desde «Comentar»; el arquitecto no", async () => {
    routes({ "/api/documents/d-1/annotations": { annotations: [] } });
    const { unmount } = renderWithProviders(
      <ExpedienteWorkspace projectId="p-1" audience="inspeccion" />,
      { session: fakeSession(["control_obras"]) },
    );
    const tabs = await screen.findByRole("tablist", { name: "Revisión de la lámina" });
    expect(within(tabs).getByRole("tab", { name: "Comentar" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(tabs).getByRole("tab", { name: "Detalles" })).toBeInTheDocument();
    unmount();

    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    const aside = await screen.findByRole("complementary", { name: "Detalles de la lámina" });
    const own = within(aside).getByRole("tablist");
    expect(within(own).queryByRole("tab", { name: "Comentar" })).not.toBeInTheDocument();
    expect(within(own).getByRole("tab", { name: "Dictamen" })).toBeInTheDocument();
  });

  it("en supervisión no carga, no marca «no aplica» ni añade niveles", async () => {
    routes();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" audience="supervision" />, {
      session: fakeSession(["admin_general"]),
    });
    const docs = await screen.findByRole("complementary", { name: "Documentos del expediente" });
    expect(within(docs).getByText("Planos arquitectónicos")).toBeInTheDocument();
    expect(
      within(docs).queryByRole("button", { name: "Cargar PDF Planta 1er nivel" }),
    ).not.toBeInTheDocument();
    expect(
      within(docs).queryByRole("button", { name: "Marcar «no aplica»" }),
    ).not.toBeInTheDocument();
    expect(
      within(docs).queryByRole("button", { name: "Añadir otro nivel" }),
    ).not.toBeInTheDocument();
  });

  it("Revisión Técnica dictamina el PDF en revisión desde la columna derecha", async () => {
    mockApi({
      "/api/projects/p-1/slots": IN_REVIEW,
      "/api/projects/p-1/documents": DOCUMENTS,
      "/api/projects/p-1/reviews": { reviews: [] },
      "/api/documents/d-1": { document: { id: "d-1" }, versions: [], sealable: false },
    });
    renderWithProviders(
      <ExpedienteWorkspace
        projectId="p-1"
        audience="revision"
        review={{
          stage: "planos_tecnicos",
          noStageText: "Sin revisión pendiente.",
          categories: ["arquitectonico", "estructural", "electrico"],
        }}
      />,
      { session: fakeSession(["revision_tecnica"]) },
    );
    const tabs = await screen.findByRole("tablist", { name: "Revisión de la lámina" });
    expect(within(tabs).getByRole("tab", { name: "Dictamen" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await screen.findByRole("form", { name: "Decisión de revisión" })).toBeInTheDocument();
  });

  it("un departamento solo dictamina los planos de su especialidad", async () => {
    mockApi({
      "/api/projects/p-1/slots": IN_REVIEW,
      "/api/projects/p-1/documents": DOCUMENTS,
      "/api/projects/p-1/reviews": { reviews: [] },
      "/api/documents/d-1": { document: { id: "d-1" }, versions: [], sealable: false },
    });
    renderWithProviders(
      <ExpedienteWorkspace
        projectId="p-1"
        audience="disciplina"
        review={{
          stage: "planos_tecnicos",
          noStageText: "Sin revisión pendiente.",
          disciplineReviewer: true,
          categories: ["electrico"],
        }}
      />,
      { session: fakeSession(["electrica"]) },
    );
    expect(await screen.findByText(/no es de su especialidad/)).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Decisión de revisión" })).not.toBeInTheDocument();
  });
});

describe("apertura inicial según el rol", () => {
  it("quien dictamina abre primero un plano suyo pendiente de dictamen", () => {
    const pending = DATA.slots.map((item) =>
      item.key === "tec_estructural_pdf" ? { ...item, status: "en_revision" as const } : item,
    );
    expect(firstWithDocument(pending, "planos_tecnicos", ["estructural"])?.key).toBe(
      "tec_estructural_pdf",
    );
    // Sin planos de su especialidad cargados, el primero de la etapa (como para los demás).
    expect(firstWithDocument(pending, "planos_tecnicos", ["electrico"])?.key).toBe(
      "tec_estructural_pdf",
    );
  });
});

describe("quién llena los espacios", () => {
  it("Control de Obras consulta: no carga aunque la base se lo permita", async () => {
    routes();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" audience="inspeccion" />, {
      session: fakeSession(["control_obras"]),
    });
    const docs = await screen.findByRole("complementary", { name: "Documentos del expediente" });
    expect(within(docs).getByText("Planos arquitectónicos")).toBeInTheDocument();
    expect(within(docs).queryByRole("button", { name: /^Cargar / })).not.toBeInTheDocument();
    expect(
      within(docs).queryByRole("button", { name: "Añadir otro nivel" }),
    ).not.toBeInTheDocument();
  });

  it("quien tramita sí carga", async () => {
    routes();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" />, {
      session: fakeSession(["arquitecto"]),
    });
    const docs = await screen.findByRole("complementary", { name: "Documentos del expediente" });
    expect(
      await within(docs).findByRole("button", { name: "Cargar PDF Planta 1er nivel" }),
    ).toBeInTheDocument();
  });
});

describe("barra del visor: Planos y Documentación", () => {
  const LETTERS = {
    documents: [
      {
        id: "c-1",
        project_id: "p-1",
        category: "carta_directorio",
        title: "Carta de aprobación del Directorio",
        description: null,
        cde_state: "published",
        visible_to_owner: true,
        current_version_id: null,
        created_by: "u-admin",
        created_at: "2026-11-23T20:42:00Z",
        updated_at: "2026-11-23T20:42:00Z",
        issuer: "Administración General",
        current_version: null,
      },
    ],
    messages: [
      {
        id: "n-1",
        project_id: "p-1",
        notification_type: "review_decision",
        title: "Actualización de revisión documental",
        body: "CDE-DEMO-002: «Elevaciones» fue aprobada (Planos técnicos).",
        read_at: null,
        created_at: "2026-11-28T10:00:00Z",
      },
    ],
  };

  it("cambia a Documentación: cartas de Costasur, avisos sin leer y sus detalles", async () => {
    const fetchMock = routes({
      "/api/projects/p-1/correspondence": LETTERS,
      "/api/notifications/n-1/read": { notification: { ...LETTERS.messages[0], read_at: "x" } },
    });
    const user = userEvent.setup();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    const docsButton = await screen.findByRole("button", { name: /^Documentación/ });
    // Un aviso sin leer: la insignia lo cuenta.
    expect(await within(docsButton).findByLabelText("1 sin leer")).toBeInTheDocument();
    await user.click(docsButton);
    expect(docsButton).toHaveAttribute("aria-pressed", "true");

    const list = await screen.findByRole("complementary", {
      name: "Documentación del expediente",
    });
    expect(within(list).getByText("Carta de aprobación del Directorio")).toBeInTheDocument();
    expect(within(list).getByText(/Administración General/)).toBeInTheDocument();
    // La carta se abre sola; abrir un aviso lo marca leído (solo ese, al abrirlo).
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/read"))).toBe(false);
    await user.click(within(list).getByRole("button", { name: /Elevaciones» fue aprobada/ }));
    const details = screen.getByRole("complementary", { name: "Detalles del documento" });
    expect(within(details).getByText("Revisión documental")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => String(url) === "/api/notifications/n-1/read"),
    ).toBe(true);
  });

  it("las flechitas del borde pliegan y despliegan cada columna", async () => {
    routes();
    const user = userEvent.setup();
    renderWithProviders(<ExpedienteWorkspace projectId="p-1" reviews={[]} />, {
      session: fakeSession(["arquitecto"]),
    });
    const hide = await screen.findByRole("button", { name: "Ocultar la lista" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    await user.click(hide);
    expect(screen.getByRole("button", { name: "Mostrar la lista" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    // [0091] Quien no marca empieza con la derecha plegada (los detalles).
    await user.click(screen.getByRole("button", { name: "Mostrar los detalles" }));
    expect(screen.getByRole("button", { name: "Ocultar los detalles" })).toBeInTheDocument();
  });
});
