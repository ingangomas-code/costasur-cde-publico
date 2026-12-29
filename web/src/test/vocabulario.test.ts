import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * G5 (plan de reorientación): Costasur eliminó el término «obra menor»; se habla de
 * mantenimiento, paisajismo, paneles… Ninguna pantalla lo usa (las pruebas manuales del
 * 22/11/2026 lo encontraron en el Registro de Obra).
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("vocabulario de Costasur", () => {
  it("no aparece «obra menor» en la web", () => {
    const root = join(import.meta.dirname, "..");
    const hits = sources(root).filter((file) =>
      /obras? menor(es)?/i.test(readFileSync(file, "utf8")),
    );
    expect(hits).toEqual([]);
  });
});
