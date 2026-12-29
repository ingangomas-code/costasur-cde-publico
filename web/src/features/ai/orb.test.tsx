import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { fakeSession, mockApi, renderWithProviders } from "../../test/utils";
import { AssistantLauncher } from "./AssistantLauncher";
import { ORB_HEIGHT, ORB_WIDTH, boardPlacement } from "./useOrbPosition";

const view = { width: 1280, height: 800 };

describe("orbe del asistente: dónde se abre la pizarra", () => {
  it("orbe abajo a la derecha: la pizarra se abre encima, alineada a la derecha y bajo la barra", () => {
    const orb = { x: view.width - 24 - ORB_WIDTH, y: view.height - 24 - ORB_HEIGHT };
    const { style, origin } = boardPlacement(orb, view);
    expect(style.left + style.width).toBe(orb.x + ORB_WIDTH);
    expect(style.top + style.height).toBeLessThanOrEqual(orb.y);
    expect(style.top).toBeGreaterThanOrEqual(76);
    expect(origin).toBe("right bottom");
  });

  it("orbe arriba a la izquierda: se abre debajo y dentro de la ventana", () => {
    const { style, origin } = boardPlacement({ x: 20, y: 90 }, view);
    expect(style.top).toBeGreaterThan(90 + ORB_HEIGHT);
    expect(style.top + style.height).toBeLessThanOrEqual(view.height - 16);
    expect(style.left).toBe(20);
    expect(origin).toBe("left top");
  });

  it("en un teléfono no se sale por los lados", () => {
    const phone = { width: 375, height: 812 };
    const { style } = boardPlacement({ x: 375 - 24 - ORB_WIDTH, y: 812 - 24 - ORB_HEIGHT }, phone);
    expect(style.left).toBeGreaterThanOrEqual(16);
    expect(style.left + style.width).toBeLessThanOrEqual(375 - 16);
  });
});

describe("orbe del asistente: arrastre", () => {
  it("arrastrar lo mueve y no abre la pizarra; un clic sí la abre", async () => {
    mockApi({
      "/api/ia/estado": {
        enabled: true,
        model: "claude-sonnet-5-5",
        simulated: false,
        profile: { key: "legal", label: "Legal", audience: "interno", suggestions: ["Hola"] },
      },
    });
    renderWithProviders(<AssistantLauncher />, { session: fakeSession(["legal"]) });
    const orb = await screen.findByRole("button", { name: "Abrir el asistente de Legal" });
    const before = orb.style.right;
    fireEvent.pointerDown(orb, { button: 0, clientX: 500, clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(orb, { clientX: 400, clientY: 420, pointerId: 1 });
    fireEvent.pointerUp(orb, { pointerId: 1 });
    fireEvent.click(orb);
    expect(orb.style.right).not.toBe(before);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(orb);
    expect(screen.getByRole("dialog", { name: "Asistente de Legal" })).toBeInTheDocument();
    // La pizarra no es modal: la pantalla de debajo sigue usable.
    expect(screen.getByRole("dialog")).not.toHaveAttribute("aria-modal");
  });
});
