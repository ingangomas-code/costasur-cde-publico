import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mockApi, renderWithProviders } from "../../test/utils";
import { readableItem, StageChecklist } from "./StageChecklist";

const URL = "/api/projects/p2/stage-missing";

describe("StageChecklist", () => {
  it("lista lo que falta para cerrar los planos técnicos", async () => {
    mockApi({
      [URL]: {
        phase: "planos_tecnicos",
        missing: ["Plano eléctrico: falta el dictamen de Electricidad"],
        complete: false,
      },
    });
    renderWithProviders(<StageChecklist projectId="p2" />);
    expect(
      await screen.findByRole("heading", { name: /Para cerrar planos técnicos/i }),
    ).toBeVisible();
    expect(screen.getByText("Plano eléctrico: falta el dictamen de Electricidad")).toBeVisible();
  });

  it("no se muestra fuera de anteproyecto y planos técnicos", async () => {
    mockApi({ [URL]: { phase: "obra_activa", missing: [], complete: true } });
    renderWithProviders(<StageChecklist projectId="p2" />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("heading", { name: /Para cerrar/i })).not.toBeInTheDocument();
  });

  it("traduce la clave de categoría a su nombre legible", () => {
    expect(readableItem("Falta documento publicado de la categoría arquitectonico")).toMatch(
      /categoría «.+»/,
    );
    expect(readableItem("Plano X: pendiente de revisión")).toBe("Plano X: pendiente de revisión");
  });
});
