import type { LicenseValidityStatus, PendingExtension, StatusProposal } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { ExtensionsInboxCard } from "./ExtensionsInboxCard";
import { showsValidity, validityText, validityTone } from "./labels";
import { LicenseValidityCard } from "./LicenseValidityCard";
import { StatusProposalsCard } from "./StatusProposalsCard";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/vigencia`;

const status = (overrides: Partial<NonNullable<LicenseValidityStatus["license"]>> = {}) =>
  ({
    license: {
      id: "l-1",
      license_type: "inicio_obra",
      license_number: "LIC-CDE-DEMO-001-1",
      status: "issued",
      issued_at: "2026-06-15T14:00:00Z",
      expires_at: "2026-12-12",
      days_left: 20,
      ...overrides,
    },
    thresholds: [60, 30, 15],
    max_extension_months: 12,
    max_until: "2027-12-12",
    extensions: [],
  }) satisfies LicenseValidityStatus;

describe("vigencia de la licencia (R3.3)", () => {
  it("tono y texto por días restantes", () => {
    expect(showsValidity({ phase: "obra_activa" })).toBe(true);
    expect(showsValidity({ phase: "inicio_obra" })).toBe(false);
    expect(validityTone(90, "issued")).toBe("success");
    expect(validityTone(45, "issued")).toBe("info");
    expect(validityTone(20, "issued")).toBe("warning");
    expect(validityTone(10, "issued")).toBe("danger");
    expect(validityText(1, "issued")).toBe("Vigente · 1 día");
    expect(validityText(-2, "issued")).toBe("Vencida");
  });

  it("el propietario ve la vigencia y pide la prórroga con cronograma nuevo", async () => {
    mockApi({
      [URL]: status(),
      [`/api/projects/${PROJECT}/documents`]: { documents: [], nextCursor: null },
    });
    const { container } = renderWithProviders(
      <LicenseValidityCard projectId={PROJECT} audience="propietario" />,
      { session: fakeSession(["propietario"]) },
    );
    expect(await screen.findByText("Vigente · 20 días")).toBeInTheDocument();
    expect(screen.getByText("A 60, 30, 15 días del vencimiento")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Pedir prórroga" }));
    const form = screen.getByRole("form", { name: "Pedir prórroga" });
    expect(within(form).getByLabelText(/Nueva fecha de vencimiento/)).toHaveValue("2027-03-12");
    await userEvent.type(within(form).getByLabelText(/Justificación/), "Retraso por lluvias");
    expect(within(form).getByText("Falta el cronograma nuevo de la obra.")).toBeInTheDocument();
    expect(within(form).getByRole("button", { name: "Pedir prórroga" })).toBeDisabled();
  });

  it("vencida: no se pide prórroga; Control solo consulta", async () => {
    mockApi({ [URL]: status({ status: "expired", days_left: -3 }) });
    const { unmount } = renderWithProviders(
      <LicenseValidityCard projectId={PROJECT} audience="contratista" />,
      { session: fakeSession(["contratista"]) },
    );
    expect(await screen.findByText("Vencida")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pedir prórroga" })).not.toBeInTheDocument();
    expect(screen.getByText(/se pide antes del vencimiento/)).toBeInTheDocument();
    unmount();
    mockApi({ [URL]: status() });
    renderWithProviders(<LicenseValidityCard projectId={PROJECT} audience="control" />, {
      session: fakeSession(["control_obras"]),
    });
    await screen.findByText("Vigente · 20 días");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("sin licencia no hay tarjeta", async () => {
    mockApi({ [URL]: { ...status(), license: null } });
    renderWithProviders(<LicenseValidityCard projectId={PROJECT} audience="propietario" />, {
      session: fakeSession(["propietario"]),
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole("region", { name: "Vigencia de la licencia" }),
    ).not.toBeInTheDocument();
  });

  it("la bandeja del Directorio: rechazar exige nota", async () => {
    const pending: PendingExtension = {
      id: "e-1",
      project_id: PROJECT,
      project_code: "CDE-DEMO-001",
      license_number: "LIC-CDE-DEMO-001-1",
      previous_until: "2026-12-12",
      requested_until: "2027-02-12",
      reason: "Lluvias de octubre",
      requested_at: "2026-11-20T10:00:00Z",
      requested_by_role: "contratista",
      schedule_document_id: "d-9",
      schedule_title: "Cronograma ajustado",
    };
    mockApi({ "/api/prorrogas": { extensions: [pending] } });
    const { container } = renderWithProviders(
      <ExtensionsInboxCard projectHref={(id) => `/admin/proyectos/${id}`} />,
      { session: fakeSession(["admin_general"]) },
    );
    expect(
      await screen.findByRole("link", { name: "CDE-DEMO-001 · LIC-CDE-DEMO-001-1" }),
    ).toHaveAttribute("href", `/admin/proyectos/${PROJECT}`);
    expect(screen.getByText(/Pedida por el contratista/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "«Cronograma ajustado»" })).toHaveAttribute(
      "href",
      `/admin/proyectos/${PROJECT}/documentos`,
    );
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeEnabled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("propuestas de estatus: Control decide, por páginas, sin datos del propietario", async () => {
    const proposals: StatusProposal[] = Array.from({ length: 10 }, (_, i) => ({
      id: `s-${i}`,
      property_id: `pp-${i}`,
      property_code: `SOLAR-${i}`,
      sector: "Los Limones",
      project_id: null,
      project_code: null,
      trigger_kind: "5_anios",
      detail: "Comprado hace 5 años sin construir.",
      detected_at: "2026-11-22T10:00:00Z",
      status: "propuesta",
      decided_at: null,
      decision_note: null,
    }));
    mockApi({ "/api/estatus/propuestas": { proposals } });
    const { container } = renderWithProviders(<StatusProposalsCard />, {
      session: fakeSession(["control_obras"]),
    });
    const list = await screen.findByRole("list", { name: "Propuestas por decidir" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByText("10 por decidir")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ver más (2)" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);
    expect(within(list).getAllByRole("button", { name: "Descartar" })[0]).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);
  });
});
