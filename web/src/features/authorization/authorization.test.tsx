import type { ProjectAuthorization, ProjectAuthorizationResponse } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { AuthorizationEvidence, AuthorizationEvidenceCard } from "./AuthorizationEvidence";
import { OwnerAuthorizationCard } from "./OwnerAuthorizationCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/autorizacion`;

const empty: ProjectAuthorizationResponse = {
  track: "mayor",
  phase: "autorizacion_inicial",
  current: null,
  pending: null,
  history: [],
  candidates: [
    { user_id: "arq-1", display_name: "Arq. Ficticia Uno", membership_role: "arquitecto" },
  ],
};

const mail: ProjectAuthorization = {
  id: "a-1",
  evidence_type: "correo",
  professional_id: "arq-1",
  professional_name: "Arq. Ficticia Uno",
  professional_license: "F-0001",
  scope: "todo",
  authorized_on: "2026-11-11",
  submitter_ids: ["arq-1"],
  document_id: "d-1",
  document_title: "Correo F-27",
  sender_email: "laura.mendez@ejemplo.test",
  sender_matches: false,
  status: "pendiente",
  confirmed_at: null,
  created_at: "2026-11-21T10:00:00Z",
};

describe("autorización del propietario (R2.1)", () => {
  it("el propietario confirma en tres gestos: el profesional ya viene elegido", async () => {
    const fetchMock = mockApi({
      [URL]: empty,
      [`${URL}/confirmar`]: { project: { id: PROJECT, phase: "anteproyecto" } },
    });
    const { container } = renderWithProviders(<OwnerAuthorizationCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    const form = await screen.findByRole("form", { name: "Confirmar autorización" });
    expect(within(form).getByRole("radio", { name: /Arq. Ficticia Uno/ })).toBeChecked();
    const button = within(form).getByRole("button", { name: /Confirmar autorización/ });
    // Sin marcar la casilla no se confirma.
    expect(button).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(within(form).getByRole("checkbox", { name: /Autorizo a/ }));
    await userEvent.click(within(form).getByRole("checkbox", { name: /Yo también/ }));
    await userEvent.click(button);

    // El mock tipa solo el primer argumento de fetch; el segundo trae el cuerpo.
    const calls = fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][];
    const call = calls.find(([input]) => String(input).endsWith("/confirmar"));
    expect(call).toBeTruthy();
    expect(JSON.parse(String(call![1]?.body))).toEqual({
      professionalId: "arq-1",
      license: null,
      scope: "todo",
      submitterIds: ["arq-1", "u-test"],
    });
    expect(await screen.findByText("Autorización confirmada")).toBeInTheDocument();
  });

  it("solo ofrece los alcances de la vía: paneles no tiene anteproyecto", async () => {
    mockApi({ [URL]: { ...empty, track: "paneles" } });
    renderWithProviders(<OwnerAuthorizationCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    const scope = await screen.findByRole("combobox", { name: /Para qué lo autoriza/ });
    const options = within(scope)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options).toEqual(["Todo el trámite", "Planos técnicos"]);
  });

  it("después de la autorización inicial muestra la vigente y deja cambiarla", async () => {
    const vigente = {
      ...mail,
      evidence_type: "cde" as const,
      sender_email: null,
      sender_matches: null,
      document_id: null,
      document_title: null,
      scope: "anteproyecto" as const,
      status: "vigente" as const,
    };
    const fetchMock = mockApi({
      [URL]: { ...empty, phase: "planos_tecnicos", current: vigente, history: [vigente] },
      [`${URL}/confirmar`]: { project: { id: PROJECT, phase: "planos_tecnicos" } },
    });
    const { container } = renderWithProviders(<OwnerAuthorizationCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText("Autorización vigente")).toBeInTheDocument();
    expect(screen.getByText("Confirmada por el propietario en el CDE")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: /Cambiar autorización/ }));
    const form = screen.getByRole("form", { name: "Confirmar autorización" });
    // Parte de la autorización vigente: mismo profesional y su alcance.
    expect(within(form).getByRole("combobox", { name: /Para qué/ })).toHaveValue("anteproyecto");
    await userEvent.selectOptions(within(form).getByRole("combobox", { name: /Para qué/ }), "todo");
    await userEvent.click(within(form).getByRole("checkbox", { name: /Autorizo a/ }));
    await userEvent.click(within(form).getByRole("button", { name: "Guardar nueva autorización" }));
    expect(await screen.findByText("Autorización actualizada")).toBeInTheDocument();
    const calls = fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][];
    const call = calls.find(([input]) => String(input).endsWith("/confirmar"));
    expect(JSON.parse(String(call![1]?.body))).toMatchObject({ scope: "todo" });
  });

  it("al registrar la evidencia el formulario se sustituye por el resumen y el aviso no se pierde", async () => {
    // API con estado: tras el POST, la evidencia queda pendiente y el formulario desaparece.
    let saved = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input).split("?")[0];
        if (path === `${URL}/evidencia` && init?.method === "POST") {
          saved = true;
          return Response.json({ authorization: { id: "a-1", sender_matches: false } });
        }
        if (path === URL) return Response.json(saved ? { ...empty, pending: mail } : empty);
        return Response.json({ error: "Not Found" }, { status: 404 });
      }),
    );
    renderWithProviders(<AuthorizationEvidence projectId={PROJECT} letterId="d-1" canRegister />, {
      session: fakeSession(["propietario"]),
    });
    const form = await screen.findByRole("form", { name: "Evidencia de la autorización" });
    await userEvent.type(
      within(form).getByRole("textbox", { name: /Correo del remitente/ }),
      "laura.mendez@ejemplo.test",
    );
    await userEvent.click(within(form).getByRole("button", { name: "Registrar evidencia" }));
    expect(await screen.findByText("Evidencia registrada")).toBeInTheDocument();
    expect(
      screen.queryByRole("form", { name: "Evidencia de la autorización" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(/no es el correo registrado/);
  });

  it("Revisión Técnica ve la evidencia del correo y el aviso del remitente", async () => {
    mockApi({ [URL]: { ...empty, pending: mail, history: [mail] } });
    const { container } = renderWithProviders(<AuthorizationEvidenceCard projectId={PROJECT} />, {
      session: fakeSession(["revision_tecnica"]),
    });
    expect(await screen.findByText("Correo del propietario")).toBeInTheDocument();
    expect(screen.getByText("laura.mendez@ejemplo.test")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(/no es el correo registrado/);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("sin evidencia tipificada, Revisión Técnica lo ve dicho (no un formulario)", async () => {
    mockApi({ [URL]: empty });
    renderWithProviders(<AuthorizationEvidenceCard projectId={PROJECT} />, {
      session: fakeSession(["revision_tecnica"]),
    });
    expect(await screen.findByText(/aún no tiene la evidencia tipificada/)).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });
});
