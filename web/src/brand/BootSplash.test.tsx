import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_SPLASH_MS, BootSplash } from "./BootSplash";

describe("entrada al abrir el CDE", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("se ve 4 segundos y luego se desvanece", () => {
    render(<BootSplash enabled />);
    const splash = screen.getByRole("status", { name: "Cargando Costasur CDE" });
    expect(screen.getByRole("img", { name: "Costasur Casa de Campo" })).toBeInTheDocument();
    expect(screen.getByText("COSTASUR")).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(BOOT_SPLASH_MS - 1));
    expect(splash).not.toHaveClass("boot-splash-saliendo");

    act(() => vi.advanceTimersByTime(1));
    expect(splash).toHaveClass("boot-splash-saliendo");

    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("tocar el logo hace destellar el aura y no la salta", () => {
    const { container } = render(<BootSplash enabled />);
    fireEvent.click(screen.getByRole("img", { name: "Costasur Casa de Campo" }));
    expect(container.querySelector(".boot-aura-toque")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByRole("status")).not.toHaveClass("boot-splash-saliendo");
  });

  it("un clic fuera del logo la salta", () => {
    render(<BootSplash enabled />);
    fireEvent.click(screen.getByRole("status"));
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("no aparece en las pruebas automáticas", () => {
    render(<BootSplash />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
