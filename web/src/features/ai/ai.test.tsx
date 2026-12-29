import type {
  AiAssistantProfile,
  AiStatus,
  AiTakeoffReviewState,
  AssistantReply,
} from "@cde/shared";
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SessionContext } from "../../lib/session";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders, testQueryClient } from "../../test/utils";
import { ToastProvider } from "../../ui/Toast";
import { AssistantLauncher } from "./AssistantLauncher";
import { TakeoffAiReviewCard } from "./TakeoffAiReviewCard";

const PROJECT = "p-1";
const REVIEW_URL = `/api/projects/${PROJECT}/ia/revision-takeoff`;

const review: AiTakeoffReviewState = {
  enabled: true,
  simulated: false,
  can_request: true,
  latest: {
    id: "r-1",
    created_at: "2026-11-22T15:00:00Z",
    model: "claude-opus-5-5",
    summary: "Revisar primero la ocupación.",
    items: [
      {
        rule: "ocupacion",
        observation: "Huella de 700 m² en 1200 m²",
        explanation: "Supera la ocupación máxima del sector.",
        severity: "aviso",
        citations: [
          {
            id: "convenios-2013-052",
            document_code: "CONVENIOS-2013",
            section: "3.6.1",
            page: 19,
            title: "Ocupación",
          },
        ],
      },
    ],
  },
};

describe("R5.1 · revisión asistida del takeoff", () => {
  it("Arquitectura ve la revisión con sus citas y que la IA no decide", async () => {
    mockApi({ [REVIEW_URL]: review });
    const { container } = renderWithProviders(<TakeoffAiReviewCard projectId={PROJECT} />, {
      session: fakeSession(["revision_tecnica"]),
    });
    const list = await screen.findByRole("list", {
      name: "Observaciones de la revisión asistida",
    });
    expect(list).toHaveTextContent("Supera la ocupación máxima del sector.");
    expect(screen.getByRole("list", { name: "Citas: ocupacion" })).toHaveTextContent(
      "CONVENIOS-2013 §3.6.1, p. 19 · Ocupación",
    );
    expect(screen.getByText(/no decide/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Volver a pedir" })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sin la IA activada lo dice y no deja pedirla; quien no revisa no ve la tarjeta", async () => {
    mockApi({
      [REVIEW_URL]: { enabled: false, simulated: false, can_request: true, latest: null },
    });
    const { unmount } = renderWithProviders(<TakeoffAiReviewCard projectId={PROJECT} />, {
      session: fakeSession(["revision_tecnica"]),
    });
    expect(await screen.findByText(/La IA no está activada/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pedir revisión asistida" })).toBeDisabled();
    unmount();
    mockApi({
      [REVIEW_URL]: { enabled: true, simulated: false, can_request: false, latest: null },
    });
    renderWithProviders(<TakeoffAiReviewCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Revisión asistida del takeoff" }),
    ).not.toBeInTheDocument();
  });
});

const ownerProfile: AiAssistantProfile = {
  key: "propietario",
  label: "Propietario",
  audience: "externo",
  suggestions: ["¿En qué fase está mi trámite y qué me toca hacer?"],
};
const statusOf = (profile: AiAssistantProfile | null, enabled = true): AiStatus => ({
  enabled,
  model: "claude-sonnet-5-5",
  simulated: false,
  profile,
});

describe("asistente por rol", () => {
  it("sin la IA activada o sin perfil para el rol, no aparece", async () => {
    mockApi({ "/api/ia/estado": statusOf(ownerProfile, false) });
    const off = renderWithProviders(<AssistantLauncher />, {
      session: fakeSession(["propietario"]),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("button", { name: /asistente/i })).not.toBeInTheDocument();
    off.unmount();

    mockApi({ "/api/ia/estado": statusOf(null) });
    renderWithProviders(<AssistantLauncher />, { session: fakeSession(["propietario"]) });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("button", { name: /asistente/i })).not.toBeInTheDocument();
  });

  it("propietario: conversa, ve su borrador privado y abre el trámite él mismo", async () => {
    const reply: AssistantReply = {
      reply: "Le dejé un borrador. Usted decide si abre el trámite.",
      drafts: [],
      profile: "propietario",
    };
    mockApi({
      "/api/ia/estado": statusOf(ownerProfile),
      "/api/asistente/mensajes": reply,
      "/api/asistente/borradores": {
        drafts: [
          {
            id: "d-1",
            property_id: "x",
            property_code: "DEMO-LOTE-006",
            project_type: "paisajismo",
            title: "Jardín frontal",
            notes: "Preparar plano de paisajismo.",
            created_at: "2026-11-22T15:00:00Z",
          },
        ],
      },
    });
    const { container } = renderWithProviders(<AssistantLauncher />, {
      session: fakeSession(["propietario"]),
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Abrir el asistente de Propietario" }),
    );
    const panel = screen.getByRole("dialog", { name: "Asistente de Propietario" });
    expect(panel).toHaveTextContent("No tiene información interna de Costasur");
    const form = within(panel).getByRole("form", { name: "Preguntar al asistente" });
    await userEvent.type(within(form).getByLabelText("Su pregunta"), "Quiero arreglar el jardín");
    await userEvent.click(within(form).getByRole("button", { name: "Enviar" }));
    const chat = await within(panel).findByRole("list", { name: "Conversación con el asistente" });
    expect(await within(chat).findByText(/Usted decide si abre el trámite/)).toBeInTheDocument();
    const drafts = await within(panel).findByRole("list", { name: "Borradores del asistente" });
    expect(drafts).toHaveTextContent("Jardín frontal · Paisajismo · DEMO-LOTE-006");
    expect(within(drafts).getByRole("link", { name: /Abrir el trámite yo mismo/ })).toHaveAttribute(
      "href",
      "/propietario/mis-propiedades?nuevo=1",
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it("personal interno: sugerencias de su perfil, aviso de que no decide y sin borradores", async () => {
    const control: AiAssistantProfile = {
      key: "control_obras",
      label: "Control de Obras",
      audience: "interno",
      suggestions: ["¿Qué inspecciones y solicitudes tengo pendientes?"],
    };
    mockApi({
      "/api/ia/estado": statusOf(control),
      "/api/asistente/mensajes": {
        reply: "Tiene 3 inspecciones pendientes.",
        drafts: [],
        profile: "control_obras",
      },
    });
    const { container } = renderWithProviders(<AssistantLauncher />, {
      session: fakeSession(["control_obras"]),
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "Abrir el asistente de Control de Obras" }),
    );
    const panel = screen.getByRole("dialog", { name: "Asistente de Control de Obras" });
    expect(panel).toHaveTextContent("No decide ni firma");
    await userEvent.click(
      within(panel).getByRole("button", {
        name: "¿Qué inspecciones y solicitudes tengo pendientes?",
      }),
    );
    expect(await within(panel).findByText("Tiene 3 inspecciones pendientes.")).toBeInTheDocument();
    expect(within(panel).queryByRole("list", { name: "Borradores del asistente" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("al cambiar de persona, la conversación anterior no se ve", async () => {
    mockApi({
      "/api/ia/estado": statusOf(ownerProfile),
      "/api/asistente/mensajes": {
        reply: "Su trámite está en Cierre.",
        drafts: [],
        profile: "propietario",
      },
      "/api/asistente/borradores": { drafts: [] },
    });
    const owner = fakeSession(["propietario"]);
    const control = fakeSession(["control_obras"], {
      profile: {
        id: "u-control",
        email: "c@costasur.com",
        display_name: "Control",
        status: "active",
      },
    });
    function Switcher() {
      const [session, setSession] = useState(owner);
      return (
        <SessionContext.Provider value={session}>
          <button type="button" onClick={() => setSession(control)}>
            Cambiar de persona
          </button>
          <AssistantLauncher />
        </SessionContext.Provider>
      );
    }
    render(
      <QueryClientProvider client={testQueryClient()}>
        <MemoryRouter>
          <ToastProvider>
            <Switcher />
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Abrir el asistente de Propietario" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "¿En qué fase está mi trámite y qué me toca hacer?" }),
    );
    expect(await screen.findByText("Su trámite está en Cierre.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cambiar de persona" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Abrir el asistente/ }));
    expect(screen.queryByText("Su trámite está en Cierre.")).not.toBeInTheDocument();
  });
});
