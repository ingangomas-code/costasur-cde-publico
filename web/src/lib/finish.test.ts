import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyFinish,
  effectiveFinish,
  glassAvailable,
  readFinish,
  setFinish,
  useFinish,
} from "./finish";

function allowGlass(allowed: boolean, reducedTransparency = false) {
  vi.stubGlobal("CSS", { supports: () => allowed });
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: reducedTransparency && query.includes("reduced-transparency"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

describe("acabado Sólido / Cristal", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.finish;
  });

  it("por defecto es sólido", () => {
    expect(readFinish()).toBe("solid");
    applyFinish();
    expect(document.documentElement.dataset.finish).toBe("solid");
  });

  it("guarda la elección y la aplica si el equipo puede desenfocar", () => {
    allowGlass(true);
    setFinish("glass");
    expect(readFinish()).toBe("glass");
    expect(effectiveFinish()).toBe("glass");
    expect(document.documentElement.dataset.finish).toBe("glass");
  });

  it("vuelve a sólido sin desenfoque aunque la persona eligiera cristal", () => {
    allowGlass(false);
    setFinish("glass");
    expect(readFinish()).toBe("glass");
    expect(glassAvailable()).toBe(false);
    expect(document.documentElement.dataset.finish).toBe("solid");
  });

  it("respeta «reducir transparencia» del sistema", () => {
    allowGlass(true, true);
    expect(glassAvailable()).toBe(false);
  });

  it("el gancho alterna la elección y sigue los cambios de otra pestaña", () => {
    allowGlass(true);
    const { result } = renderHook(() => useFinish());
    expect(result.current).toMatchObject({ value: "solid", available: true });
    act(() => result.current.toggle());
    expect(result.current.value).toBe("glass");
    expect(document.documentElement.dataset.finish).toBe("glass");

    // Otra pestaña vuelve a sólido.
    act(() => {
      window.localStorage.setItem("cde.finish", "solid");
      window.dispatchEvent(new StorageEvent("storage", { key: "cde.finish" }));
    });
    expect(result.current.value).toBe("solid");
    expect(document.documentElement.dataset.finish).toBe("solid");
  });
});
