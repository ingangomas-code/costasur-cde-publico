// Pestañas del expediente (ADR 0021): el visor arriba y el resto en pestañas que cargan al abrirlas.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../../test/axe";
import { renderWithProviders } from "../../test/utils";
import { ExpedienteTabs } from "./ExpedienteTabs";

/** Cuenta cuántas veces se monta (para saber si una pestaña se desmonta o carga antes de tiempo). */
function Probe({ name, onMount }: { name: string; onMount: (name: string) => void }) {
  useEffect(() => onMount(name), [name, onMount]);
  return <p>{name}</p>;
}

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("pestañas del expediente", () => {
  it("el visor no se desmonta y cada pestaña carga la primera vez que se abre", async () => {
    const mounted = vi.fn();
    const user = userEvent.setup();
    const { container } = renderWithProviders(
      <ExpedienteTabs
        viewer={<Probe name="Visor" onMount={mounted} />}
        sections={[
          { id: "tramite", content: <Probe name="Cierre de etapa" onMount={mounted} /> },
          { id: "agenda", count: 2, content: <Probe name="Inspecciones" onMount={mounted} /> },
          false,
          { id: "historial", content: <Probe name="Dictámenes" onMount={mounted} /> },
        ]}
      />,
    );
    const tabs = screen.getByRole("tablist", { name: "Secciones del expediente" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual([
      "layersVisor de Planos y Documentos",
      "assignmentTrámite",
      "calendar_monthAgenda y supervisión2",
      "timelineHistorial",
    ]);
    // Solo el visor al entrar.
    expect(mounted.mock.calls.map(([name]) => name)).toEqual(["Visor"]);
    await user.click(within(tabs).getByRole("tab", { name: /Trámite/ }));
    expect(screen.getByText("Cierre de etapa")).toBeVisible();
    expect(screen.getByText("Visor")).not.toBeVisible();
    await user.click(within(tabs).getByRole("tab", { name: /Visor/ }));
    expect(screen.getByText("Visor")).toBeVisible();
    // Ni el visor ni el trámite se volvieron a montar; la agenda aún no se abrió.
    expect(mounted.mock.calls.map(([name]) => name)).toEqual(["Visor", "Cierre de etapa"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("al llegar con un ancla (#contratista) se abre su pestaña", () => {
    window.history.replaceState(null, "", "/#contratista");
    renderWithProviders(
      <ExpedienteTabs
        viewer={<p>Visor</p>}
        sections={[
          {
            id: "tramite",
            anchors: ["contratista"],
            content: <div id="contratista">Autorizar contratista</div>,
          },
        ]}
      />,
    );
    expect(screen.getByRole("tab", { name: /Trámite/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Autorizar contratista")).toBeVisible();
  });

  it("sin visor (trámites sin espacios), todo va apilado como antes", () => {
    renderWithProviders(
      <ExpedienteTabs
        viewer={null}
        sections={[
          { id: "tramite", content: <p>Cierre de etapa</p> },
          { id: "historial", content: <p>Dictámenes</p> },
        ]}
      />,
    );
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByText("Cierre de etapa")).toBeVisible();
    expect(screen.getByText("Dictámenes")).toBeVisible();
  });
});
