import type { RenditionsResponse } from "@cde/shared";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { mockApi, renderWithProviders } from "../../test/utils";
import { ConvertedViewer } from "./ConvertedViewer";

vi.mock("./cad/DxfViewer", () => ({
  default: ({ url }: { url: string }) => <p>Visor de planos: {url}</p>,
}));
vi.mock("./bim/IfcViewer", () => ({
  default: ({ modelUrl }: { modelUrl: string }) => <p>Visor de modelos: {modelUrl}</p>,
}));

const URL = "/api/document-versions/v-1/renditions";
const state = (status: string, kinds = ["dxf"]): RenditionsResponse =>
  ({
    convertible: true,
    renditions: kinds.map((kind) => ({
      kind,
      status,
      size_bytes: null,
      meta: {},
      error: null,
      updated_at: "",
    })),
  }) as RenditionsResponse;

describe("planos DWG y modelos IFC: conversión para el visor", () => {
  it("mientras convierte, lo dice", async () => {
    mockApi({ [URL]: state("pendiente") });
    renderWithProviders(<ConvertedViewer versionId="v-1" format="dwg" />);
    expect(await screen.findByText(/Convirtiendo el DWG/)).toBeInTheDocument();
  });

  it("DWG listo: abre el visor de planos con el DXF convertido", async () => {
    mockApi({ [URL]: state("listo") });
    renderWithProviders(<ConvertedViewer versionId="v-1" format="dwg" />);
    expect(
      await screen.findByText("Visor de planos: /api/document-versions/v-1/renditions/dxf"),
    ).toBeInTheDocument();
  });

  it("IFC listo: abre el visor de modelos con el GLB", async () => {
    mockApi({ [URL]: state("listo", ["glb", "bim"]) });
    renderWithProviders(<ConvertedViewer versionId="v-1" format="ifc" />);
    expect(
      await screen.findByText("Visor de modelos: /api/document-versions/v-1/renditions/glb"),
    ).toBeInTheDocument();
  });

  it("sin conversor en el servidor: ofrece el original", async () => {
    mockApi({ [URL]: state("no_disponible") });
    renderWithProviders(<ConvertedViewer versionId="v-1" format="dwg" />);
    expect(await screen.findByText(/todavía no puede convertir archivos DWG/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Descargar el original/ })).toHaveAttribute(
      "href",
      "/api/document-versions/v-1/file?download=1",
    );
  });
});
