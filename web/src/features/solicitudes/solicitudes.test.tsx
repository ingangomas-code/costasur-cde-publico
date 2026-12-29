import type { ProjectSolicitudes } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { OwnerPropertyCard } from "../owner/OwnerPropertyCard";
import type { PropertyWithProjects } from "../properties/api";
import { SolicitudesCard } from "./SolicitudesCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/solicitudes`;

const menu = (overrides: Partial<Record<string, string | null>> = {}) =>
  (
    [
      ["nueva_version", "cambios"],
      ["modificacion", "cambios"],
      ["propuesta", "cambios"],
      ["area_anexa", "cambios"],
      ["reunion", "coordinacion"],
      ["fuera_horario", "permisos"],
      ["equipo_pesado", "permisos"],
      ["prorroga", "permisos"],
      ["inspeccion", "permisos"],
      ["otra", "coordinacion"],
    ] as const
  ).map(([key, group]) => ({
    key,
    group,
    enabled: !(key in overrides),
    reason: overrides[key] ?? null,
  }));

const ownerState: ProjectSolicitudes = {
  role: "propietario",
  phase: "obra_activa",
  menu: menu({
    nueva_version: "Solo antes de la obra (anteproyecto o planos técnicos)",
    modificacion: "Proponga el cambio: Arquitectura lo decide",
  }),
  proposals: [
    {
      id: "c-1",
      proposer_role: "propietario",
      description: "Añadir una piscina en el patio trasero",
      status: "enviada",
      created_at: "2026-11-28T14:00:00Z",
      decided_at: null,
      decision_note: null,
      modification_id: null,
      mine: true,
    },
  ],
  requests: [
    {
      id: "r-1",
      request_type: "fuera_horario",
      department: "control_obras",
      requester_role: "contratista",
      subject: "Vaciado el domingo",
      details: "Vaciado continuo de la losa del segundo nivel",
      date_from: "2026-11-29",
      date_to: null,
      time_from: "07:00:00",
      time_to: "13:00:00",
      status: "aprobada",
      created_at: "2026-11-27T14:00:00Z",
      decided_at: "2026-11-27T16:00:00Z",
      decision_note: "De 7 a 1",
      scheduled_at: null,
      mine: false,
      can_decide: false,
    },
  ],
  can_decide_proposals: false,
};

describe("«+ Solicitudes» del expediente abierto", () => {
  it("la tarjeta lista propuestas y solicitudes; el menú desactiva lo que no aplica con el motivo", async () => {
    mockApi({ [URL]: ownerState });
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <SolicitudesCard projectId={PROJECT} projectCode="CDE-DEMO-001" />,
      { session: fakeSession(["propietario"]) },
    );
    const list = await screen.findByRole("list", { name: "Propuestas y solicitudes" });
    expect(within(list).getByText("Añadir una piscina en el patio trasero")).toBeInTheDocument();
    expect(within(list).getByText("Fuera de horario · Vaciado el domingo")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Retirar la propuesta" })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Solicitudes" }));
    const dialog = await screen.findByRole("dialog", { name: "Solicitudes" });
    const modification = within(dialog).getByRole("button", {
      name: /Modificación o ampliación con planos/,
    });
    expect(modification).toBeDisabled();
    expect(modification).toHaveTextContent("Proponga el cambio: Arquitectura lo decide");
    expect(within(dialog).getByRole("button", { name: /Trabajo fuera de horario/ })).toBeEnabled();
  });

  it("proponer un cambio envía la descripción a la API", async () => {
    const fetchMock = mockApi({
      [URL]: ownerState,
      [`/api/projects/${PROJECT}/propuestas`]: ownerState,
    });
    const user = userEvent.setup();
    renderWithProviders(<SolicitudesCard projectId={PROJECT} projectCode="CDE-DEMO-001" />, {
      session: fakeSession(["propietario"]),
    });
    await user.click(await screen.findByRole("button", { name: "Solicitudes" }));
    const dialog = await screen.findByRole("dialog", { name: "Solicitudes" });
    await user.click(
      within(dialog).getByRole("button", { name: /Proponer un cambio o ampliación/ }),
    );
    const form = await screen.findByRole("form", { name: "Proponer un cambio" });
    const submit = within(form).getByRole("button", { name: "Enviar solicitud" });
    expect(submit).toBeDisabled();
    await user.type(
      within(form).getByRole("textbox"),
      "Ampliar la terraza dos metros hacia el jardín",
    );
    await user.click(submit);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit | undefined][];
    await vi.waitFor(() =>
      expect(
        calls.some(
          ([url, init]) =>
            url.endsWith(`/api/projects/${PROJECT}/propuestas`) && init?.method === "POST",
        ),
      ).toBe(true),
    );
  });
});

describe("tarjeta de la propiedad", () => {
  const property = (phase: string): PropertyWithProjects =>
    ({
      id: "prop-1",
      property_code: "DEMO-VILLA-001",
      name: "Villa Punta Aguila I #51 (demo)",
      address: "Sector Punta Aguila I, Casa de Campo",
      build_status: "villa",
      status: "active",
      projects: [
        {
          id: PROJECT,
          project_code: "CDE-DEMO-001",
          title: "Punta Aguila I #51 (demo) — Expediente Integral",
          phase,
          operational_status: phase === "archivo" ? "finalizada" : "obra_activa",
          progress_percent: 0,
        },
      ],
    }) as unknown as PropertyWithProjects;

  it("con un expediente abierto ofrece «Solicitudes», no «Iniciar proyecto»", async () => {
    mockApi({ [URL]: ownerState });
    renderWithProviders(
      <OwnerPropertyCard
        property={property("obra_activa")}
        onOpenProject={vi.fn()}
        onNewProject={vi.fn()}
      />,
      { session: fakeSession(["propietario"]) },
    );
    expect(await screen.findByRole("button", { name: "Solicitudes" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Iniciar proyecto en esta propiedad" }),
    ).not.toBeInTheDocument();
  });

  it("con todo archivado vuelve a ofrecer «Iniciar proyecto»", async () => {
    mockApi({});
    renderWithProviders(
      <OwnerPropertyCard
        property={property("archivo")}
        onOpenProject={vi.fn()}
        onNewProject={vi.fn()}
      />,
      { session: fakeSession(["propietario"]) },
    );
    expect(
      await screen.findByRole("button", { name: "Iniciar proyecto en esta propiedad" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Solicitudes" })).not.toBeInTheDocument();
  });
});
