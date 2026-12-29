import type { BoardAgendaResponse, BoardStatusResponse } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { BoardAgendaCard } from "./BoardAgendaCard";
import { BoardCard } from "./BoardCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/comite`;

const committee: BoardStatusResponse = {
  phase: "revision_tecnica",
  reviews: [
    {
      id: "r-1",
      stage: "comite",
      session_at: "2026-11-24T13:00:00Z",
      decision: null,
      comment: null,
      decided_at: null,
      decided_by_name: null,
      letter_document_id: null,
    },
  ],
  open: null,
  waitingDays: 3,
};
committee.open = committee.reviews[0]!;

describe("Comité de Diseño y Directorio (R2.3)", () => {
  it("Revisión Técnica ve la sesión del martes y una condición exige su texto", async () => {
    const fetchMock = mockApi({
      [URL]: committee,
      [`${URL}/recomendacion`]: { project: { phase: "directorio" } },
    });
    const { container } = renderWithProviders(
      <BoardCard projectId={PROJECT} action="recomendar" />,
      { session: fakeSession(["revision_tecnica"]) },
    );
    expect(await screen.findByText(/martes, 24 de noviembre/i)).toBeInTheDocument();
    expect(screen.getByText(/3 días esperando/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const form = screen.getByRole("form", { name: "Recomendación del Comité" });
    await userEvent.click(within(form).getByRole("radio", { name: "Favorable con condiciones" }));
    const send = within(form).getByRole("button", { name: "Registrar recomendación" });
    expect(send).toBeDisabled();
    await userEvent.type(within(form).getByRole("textbox"), "Reducir el alero norte.");
    await userEvent.click(send);
    expect(await screen.findByText("Recomendación del Comité registrada")).toBeInTheDocument();
    const calls = fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][];
    const call = calls.find(([input]) => String(input).endsWith("/recomendacion"));
    expect(JSON.parse(String(call![1]?.body))).toEqual({
      recommendation: "condicionada",
      comment: "Reducir el alero norte.",
    });
  });

  it("el propietario solo lo ve; con más de 3 semanas sale el aviso", async () => {
    mockApi({ [URL]: { ...committee, waitingDays: 25 } });
    renderWithProviders(<BoardCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    expect(await screen.findByText(/más de 3 semanas/)).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
  });

  it("el Directorio decide: devolver exige motivo; aprobar avisa de la carta", async () => {
    const board: BoardStatusResponse = {
      ...committee,
      phase: "directorio",
      reviews: [
        { ...committee.reviews[0]!, stage: "directorio", session_at: "2026-12-17T13:00:00Z" },
        {
          ...committee.reviews[0]!,
          id: "r-0",
          decision: "favorable",
          decided_at: "2026-11-24T14:00:00Z",
          decided_by_name: "Revisión Técnica Demo",
        },
      ],
    };
    board.open = board.reviews[0]!;
    mockApi({ [URL]: board, [`${URL.replace("comite", "directorio")}/decision`]: {} });
    renderWithProviders(<BoardCard projectId={PROJECT} action="decidir" />, {
      session: fakeSession(["admin_general"]),
    });
    const form = await screen.findByRole("form", { name: "Decisión del Directorio" });
    expect(within(form).getByText(/Carta de aprobación/)).toBeInTheDocument();
    await userEvent.click(within(form).getByRole("radio", { name: "Devuelto a anteproyecto" }));
    expect(within(form).getByRole("button", { name: "Registrar decisión" })).toBeDisabled();
    // El historial muestra la recomendación del Comité.
    const history = screen.getByRole("list", { name: "Historial del Comité y el Directorio" });
    expect(within(history).getByText(/Comité de Diseño · Favorable/)).toBeInTheDocument();
  });

  it("la agenda lista las sesiones con su enlace y el aviso de espera", async () => {
    const agenda: BoardAgendaResponse = {
      items: [
        {
          project_id: "p-9",
          project_code: "LA-CATALINA-016-2026-0003",
          title: "Villa en La Catalina",
          phase: "directorio",
          session_at: "2026-12-17T13:00:00Z",
          waiting_days: 30,
          recommendation: "favorable",
        },
      ],
    };
    mockApi({ "/api/comite/agenda": agenda });
    const { container } = renderWithProviders(
      <BoardAgendaCard projectHref={(id) => `/admin/proyectos/${id}`} />,
      { session: fakeSession(["admin_general"]) },
    );
    const link = await screen.findByRole("link", { name: "LA-CATALINA-016-2026-0003" });
    expect(link).toHaveAttribute("href", "/admin/proyectos/p-9");
    expect(screen.getByText(/más de 3 semanas/)).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
