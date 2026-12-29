import type { DeliveryFormResponse, TakeoffRow } from "@cde/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { DeliveryFormAssistant, DeliveryFormSummaryCard, showsDeliveryForm } from "./DeliveryForm";
import { OwnerFormDataCard } from "./OwnerFormData";

const PROJECT = "p-1";
const URL = `/api/projects/${PROJECT}/formulario`;

const row = (rule: string, label: string, result: TakeoffRow["result"], value: number | null) => ({
  rule,
  label,
  value,
  limit_value: 45,
  unit: "%",
  comparison: "<=",
  result,
  source: "Guía de áreas · densidad",
});

describe("Formulario de Entrega (R2.2)", () => {
  it("solo la vía mayor, desde el anteproyecto, tiene formulario", () => {
    expect(showsDeliveryForm({ procedure_track: "mayor", phase: "anteproyecto" })).toBe(true);
    expect(showsDeliveryForm({ procedure_track: "mayor", phase: "autorizacion_inicial" })).toBe(
      false,
    );
    expect(showsDeliveryForm({ procedure_track: "paneles", phase: "planos_tecnicos" })).toBe(false);
  });

  it("el takeoff se actualiza mientras se escribe y no deja someter si falta un dato", async () => {
    // El takeoff en vivo responde según lo que llega: sin construcción total, falta el dato.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input).split("?")[0];
        if (path === URL) {
          return Response.json({
            form: null,
            takeoff: [row("construccion_max", "Construcción total (máximo)", "falta_dato", null)],
          } satisfies DeliveryFormResponse);
        }
        if (path === `${URL}/propietario`) return Response.json({ owner: null, complete: true });
        if (path === `${URL}/takeoff`) {
          const { data } = JSON.parse(String(init?.body)) as { data: Record<string, number> };
          const total = data.construccion_total_m2;
          return Response.json({
            takeoff: [
              total === undefined || total === null
                ? row("construccion_max", "Construcción total (máximo)", "falta_dato", null)
                : row("construccion_max", "Construcción total (máximo)", "aviso", 47.8),
            ],
          });
        }
        return Response.json({ error: "Not Found" }, { status: 404 });
      }),
    );
    const { container } = renderWithProviders(<DeliveryFormAssistant projectId={PROJECT} />, {
      session: fakeSession(["arquitecto"]),
    });
    const form = await screen.findByRole("form", { name: "Formulario de Entrega" });
    const takeoff = screen.getByRole("list", { name: "Takeoff del formulario" });
    expect(within(takeoff).getByText("Falta dato")).toBeInTheDocument();
    expect(within(form).getByRole("button", { name: /Someter formulario/ })).toBeDisabled();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.type(within(form).getByLabelText(/Construcción total/), "885");
    // El aviso llega con el takeoff en vivo; un aviso no bloquea (G1).
    expect(await within(takeoff).findByText("Aviso", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(takeoff).getByText(/47\.8\s?%/)).toBeInTheDocument();
    expect(within(form).getByRole("button", { name: /Someter formulario/ })).toBeEnabled();
    expect(within(form).getByRole("button", { name: "Guardar" })).toBeEnabled();
  });

  it("«Leer del PDF 01.01» rellena el asistente con lo leído; no guarda solo", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input).split("?")[0]!;
        calls.push(`${init?.method ?? "GET"} ${path}`);
        if (path === URL) return Response.json({ form: null, takeoff: [] });
        if (path === `${URL}/propietario`) return Response.json({ owner: null, complete: true });
        if (path === `${URL}/takeoff`) return Response.json({ takeoff: [] });
        if (path === `${URL}/importar`) {
          return Response.json({
            data: { area_solar_m2: 1850, huella_m2: 520 },
            read: ["area_solar_m2", "huella_m2"],
            noFields: false,
            missingDocuments: ["Plano de paisajismo"],
            document: { title: "Formulario 01.01", version: 2 },
          });
        }
        return Response.json({ error: "Not Found" }, { status: 404 });
      }),
    );
    renderWithProviders(<DeliveryFormAssistant projectId={PROJECT} />, {
      session: fakeSession(["arquitecto"]),
    });
    const form = await screen.findByRole("form", { name: "Formulario de Entrega" });
    await userEvent.click(within(form).getByRole("button", { name: /Leer del PDF 01.01/ }));
    expect(await screen.findByText("Se leyeron 2 datos del PDF")).toBeInTheDocument();
    expect(within(form).getByLabelText(/Área del solar/)).toHaveValue(1850);
    expect(within(form).getByLabelText(/Huella/)).toHaveValue(520);
    expect(within(form).getByRole("status")).toHaveTextContent(
      "no marca como entregados 1 documento de la lista §5:Plano de paisajismo",
    );
    expect(within(form).getByRole("button", { name: "Guardar" })).toBeEnabled();
    expect(calls.some((c) => c.startsWith("PATCH"))).toBe(false);
  });

  it("Revisión Técnica ve la foto sometida; el propietario, solo lo que salió fuera de norma", async () => {
    const takeoff = [
      row("ocupacion", "Ocupación (huella)", "cumple", 28.1),
      row("construccion_max", "Construcción total (máximo)", "aviso", 47.8),
    ];
    const response: DeliveryFormResponse = {
      form: {
        project_id: PROJECT,
        data: {},
        updated_at: "2026-11-21T10:00:00Z",
        submitted_at: "2026-11-21T10:00:00Z",
        takeoff,
      },
      takeoff,
    };
    mockApi({ [URL]: response });
    const { container, unmount } = renderWithProviders(
      <DeliveryFormSummaryCard projectId={PROJECT} audience="revision" />,
      { session: fakeSession(["revision_tecnica"]) },
    );
    const list = await screen.findByRole("list", { name: "Takeoff sometido" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
    unmount();

    renderWithProviders(<DeliveryFormSummaryCard projectId={PROJECT} audience="propietario" />, {
      session: fakeSession(["propietario"]),
    });
    const owner = await screen.findByRole("list", { name: "Takeoff sometido" });
    expect(within(owner).getAllByRole("listitem")).toHaveLength(1);
    expect(within(owner).getByText("Construcción total (máximo)")).toBeInTheDocument();
  });

  it("el propietario ve sus datos prellenados del perfil y los guarda él mismo", async () => {
    const fetchMock = mockApi({
      [`${URL}/propietario`]: { owner: null, complete: false },
    });
    const { container } = renderWithProviders(<OwnerFormDataCard projectId={PROJECT} />, {
      session: fakeSession(["propietario"]),
    });
    const form = await screen.findByRole("form", { name: "Datos del propietario" });
    // fakeSession: «Persona de Prueba», test@costasur.com.
    expect(within(form).getByLabelText(/Nombres/)).toHaveValue("Persona");
    expect(within(form).getByLabelText(/Apellidos/)).toHaveValue("de Prueba");
    expect(within(form).getByLabelText(/Correo/)).toHaveValue("test@costasur.com");
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.type(within(form).getByLabelText(/Teléfono/), "809-555-0100");
    await userEvent.click(within(form).getByRole("button", { name: "Guardar mis datos" }));
    const calls = fetchMock.mock.calls as unknown as [RequestInfo | URL, RequestInit?][];
    const call = calls.find(([, init]) => init?.method === "PATCH");
    expect(JSON.parse(String(call![1]?.body))).toMatchObject({
      nombres: "Persona",
      apellidos: "de Prueba",
      telefono: "809-555-0100",
      correo: "test@costasur.com",
    });
  });
});
