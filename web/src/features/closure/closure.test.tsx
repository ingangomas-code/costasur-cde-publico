import type { ClosureStatus } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ClosureCard, type ClosureAudience } from "./ClosureCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/cierre`;

const base: ClosureStatus = {
  phase: "cierre",
  requested_at: "2026-11-20T10:00:00Z",
  debris_checked_on: null,
  debris_note: null,
  closed_at: null,
  close_note: null,
  status_changed: false,
  needs_as_built: true,
  will_become_villa: true,
  missing: [
    "Acta de terminación",
    "Planos as built (exteriores y equipos)",
    "Inspección de retiro de escombros y provisionales",
    "Mensura: Vaciado de techo",
  ],
  checklist: [
    {
      key: "planos",
      label: "La obra coincide con los planos sellados",
      source: "Juego sellado",
      result: null,
      note: null,
      prefilled: false,
    },
    {
      key: "escombros",
      label: "Retiro total de escombros",
      source: "Inspección de escombros",
      result: "no_conforme",
      note: "Falta la inspección de escombros",
      prefilled: true,
    },
  ],
  verification: null,
  rounds: [],
  certificate: null,
  can_verify: true,
  can_issue: false,
};

function renderCard(audience: ClosureAudience, status: ClosureStatus) {
  mockApi({ [URL]: status });
  return renderWithProviders(<ClosureCard projectId={PROJECT} audience={audience} />, {
    session: fakeSession(["control_obras"]),
  });
}

describe("cierre de obra (R4.1)", () => {
  it("con la obra activa, el contratista pide el cierre; los demás no ven la tarjeta", async () => {
    const { unmount } = renderCard("contratista", { ...base, phase: "obra_activa", missing: [] });
    expect(
      await screen.findByRole("button", { name: "Solicitar cierre de obra" }),
    ).toBeInTheDocument();
    unmount();
    renderCard("control", { ...base, phase: "obra_activa", missing: [] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("region", { name: "Cierre de obra" })).not.toBeInTheDocument();
  });

  it("en cierre: requisitos, Mensura pendiente y Control no puede cerrar todavía", async () => {
    const { container } = renderCard("control", base);
    const list = await screen.findByRole("list", { name: "Requisitos del cierre" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("list", { name: "Otros pendientes del cierre" })).toHaveTextContent(
      "Mensura: Vaciado de techo",
    );
    expect(
      screen.getByRole("form", { name: "Registrar inspección de escombros" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/la propiedad pasa de solar a villa/)).toBeInTheDocument();
    // Sin responder todos los puntos no se firma la verificación.
    // Lo precargado (escombros no conforme) cuenta; el resto, sin responder.
    expect(screen.getByRole("button", { name: "Firmar con 1 no conforme" })).toBeDisabled();
    expect(screen.getByRole("form", { name: "Verificación de cierre" })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("todo respondido: el inspector firma; quien consulta no sube ni firma", async () => {
    const ready: ClosureStatus = {
      ...base,
      missing: [],
      debris_checked_on: "2026-11-21",
      checklist: base.checklist.map((item) => ({ ...item, result: "conforme" })),
    };
    const { unmount } = renderCard("control", ready);
    expect(await screen.findByRole("button", { name: "Firmar como inspector" })).toBeEnabled();
    expect(screen.getByText("Listo para cerrar")).toBeInTheDocument();
    unmount();
    renderCard("lectura", { ...ready, can_verify: false });
    await screen.findByText("Listo para cerrar");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(
      screen.getByRole("list", { name: "Puntos de la verificación de cierre" }),
    ).toBeInTheDocument();
  });

  it("firmada por el inspector: el jefe emite el certificado", async () => {
    renderCard("control", {
      ...base,
      missing: [],
      checklist: base.checklist.map((item) => ({ ...item, result: "conforme" })),
      verification: {
        id: "v-1",
        round: 2,
        status: "firmada_inspector",
        inspected_on: "2026-11-27",
        general_note: null,
        inspector_name: "Control de Obras Demo",
        inspector_signed_at: "2026-11-27T15:00:00Z",
        head_name: null,
        head_signed_at: null,
      },
      rounds: [
        { round: 1, status: "no_conforme", inspected_on: "2026-11-20", pending: ["Paisajismo"] },
      ],
      can_issue: true,
    });
    expect(
      await screen.findByRole("button", { name: "Firmar y emitir el certificado" }),
    ).toBeEnabled();
    expect(screen.getByText(/Ronda 1 no conforme: Paisajismo/)).toBeInTheDocument();
  });

  it("cerrada: resumen con el cambio de estatus", async () => {
    renderCard("lectura", {
      ...base,
      phase: "archivo",
      missing: [],
      closed_at: "2026-11-22T15:00:00Z",
      status_changed: true,
      certificate: {
        number: "CT-2026-0001",
        issued_at: "2026-11-22T15:00:00Z",
        token: "a".repeat(32),
        inspector_name: "Inspector",
        head_name: "Jefe",
      },
    });
    expect(await screen.findByText(/La propiedad pasó de solar a villa/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Descargar el Certificado de Terminación CT-2026-0001/ }),
    ).toHaveAttribute("href", `/api/projects/${PROJECT}/cierre/certificado.pdf`);
    expect(screen.getByText("Obra cerrada")).toBeInTheDocument();
  });
});
