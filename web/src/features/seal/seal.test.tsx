import type { DocumentDetailResponse, SealVerification } from "@cde/shared";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import VerifySealPage from "../../pages/public/VerifySealPage";
import { axeViolations } from "../../test/axe";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { DocumentViewer } from "../documents/DocumentViewer";

const TOKEN = "0123456789abcdef0123456789abcdef";

const verification: SealVerification = {
  project_code: "CDE-DEMO-001",
  property_code: "DEMO-VILLA-001",
  sector: "Los Limones",
  project_type: "obra_nueva",
  phase: "obra_activa",
  document_title: "Planos arquitectónicos aprobados",
  category: "arquitectonico",
  version_number: 1,
  checksum_sha256: "a".repeat(64),
  sealed_at: "2026-11-22T14:00:00Z",
  is_current: true,
  current_version_number: 1,
  license: {
    license_type: "inicio_obra",
    license_number: "COSTASUR-LIC-0001",
    status: "issued",
    expires_at: "2027-06-10",
  },
};

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/verificar/:token" element={<VerifySealPage />} />
    </Routes>,
    { route: `/verificar/${TOKEN}` },
  );
}

describe("verificación pública del QR (R2.5)", () => {
  it("plano vigente: expediente, huella, licencia y el sello en simulación", async () => {
    mockApi({ [`/api/verificar/${TOKEN}`]: verification });
    const { container } = renderPage();
    expect(await screen.findByText("Versión vigente (v1)")).toBeInTheDocument();
    expect(screen.getByText("CDE-DEMO-001")).toBeInTheDocument();
    expect(screen.getByText("a".repeat(64))).toBeInTheDocument();
    expect(screen.getByText(/COSTASUR-LIC-0001/)).toBeInTheDocument();
    expect(screen.getByText(/Emitida · hasta 10 de junio de 2027/)).toBeInTheDocument();
    expect(screen.getByText("SIMULACIÓN · NO VÁLIDO")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("plano sustituido: avisa cuál es la versión vigente", async () => {
    mockApi({
      [`/api/verificar/${TOKEN}`]: {
        ...verification,
        is_current: false,
        current_version_number: 3,
      },
    });
    renderPage();
    expect(await screen.findByText("Versión sustituida: v1")).toBeInTheDocument();
    expect(screen.getByText(/La versión vigente es la v3/)).toBeInTheDocument();
  });

  it("un código que no existe dice que el sello no se encontró", async () => {
    mockApi({});
    const { container } = renderPage();
    expect(await screen.findByText("Sello no encontrado")).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("descarga sellada en el visor", () => {
  const detail = (sealable: boolean): DocumentDetailResponse => ({
    document: {
      id: "d1",
      project_id: "p1",
      category: "arquitectonico",
      title: "Planos arquitectónicos",
      description: null,
      cde_state: "published",
      visible_to_owner: true,
      current_version_id: "v1",
      created_by: "u1",
      created_at: "2026-11-01T10:00:00Z",
      updated_at: "2026-11-01T10:00:00Z",
    },
    versions: [
      {
        id: "v1",
        document_id: "d1",
        version_number: 1,
        original_filename: "planos.bin",
        mime_type: "application/octet-stream",
        file_size_bytes: 2048,
        checksum_sha256: "b".repeat(64),
        cde_state: "published",
        uploaded_by: "u1",
        submitted_at: "2026-11-01T10:00:00Z",
        reviewed_at: null,
        approved_at: "2026-11-02T10:00:00Z",
        rejected_at: null,
        rejection_reason: null,
        created_at: "2026-11-01T10:00:00Z",
      },
    ],
    sealable,
  });

  it("solo aparece si la versión vigente se puede sellar; si el servidor no sella, lo dice", async () => {
    mockApi({ "/api/documents/d1": detail(false) });
    const { unmount } = renderWithProviders(<DocumentViewer documentId="d1" />, {
      session: fakeSession(["propietario"]),
    });
    await screen.findByText("Planos arquitectónicos");
    expect(screen.queryByRole("button", { name: "Descargar sellado" })).not.toBeInTheDocument();
    unmount();

    mockApi({ "/api/documents/d1": detail(true) });
    renderWithProviders(<DocumentViewer documentId="d1" />, {
      session: fakeSession(["propietario"]),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Descargar sellado" }));
    expect(await screen.findByText("No fue posible sellar el plano")).toBeInTheDocument();
  });
});
