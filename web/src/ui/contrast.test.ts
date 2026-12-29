// @vitest-environment node
// Contraste WCAG 2.1 de los pares de tokens que usa la interfaz. axe no puede medirlo en
// jsdom (no hay píxeles), así que se calcula sobre los colores de index.css.
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Entorno node: se lee el CSS fuente tal cual (en la configuración de pruebas css: false).
const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const tokens = Object.fromEntries(
  [...css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]),
);
tokens.white = "#ffffff";

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(foreground: string, background: string) {
  const a = luminance(tokens[foreground]!);
  const b = luminance(tokens[background]!);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// Texto normal: 4,5:1 (WCAG 1.4.3). Iconos y elementos gráficos: 3:1 (WCAG 1.4.11).
const TEXT: [string, string][] = [
  ["ink", "surface"],
  ["ink-soft", "surface"],
  ["ink-soft", "canvas"],
  ["ink-soft", "canvas-sunken"],
  ["muted", "surface"],
  ["muted", "canvas"],
  ["muted", "canvas-sunken"],
  ["muted", "brand-soft"],
  ["muted", "brand-blue-soft"],
  ["brand", "surface"],
  ["brand-strong", "surface"],
  ["brand-strong", "canvas"],
  ["brand-strong", "brand-soft"],
  ["brand-blue-strong", "surface"],
  ["brand-blue-strong", "brand-blue-soft"],
  ["white", "brand"],
  ["white", "brand-strong"],
  ["white", "brand-blue-strong"],
  ["white", "danger"],
  ["white", "ink"],
  ["info", "info-soft"],
  ["warning", "warning-soft"],
  ["danger", "danger-soft"],
  ["danger", "surface"],
  ["success", "success-soft"],
  ["neutral", "neutral-soft"],
  ["muted", "accent-soft"],
  ["accent", "surface"],
  ["accent", "canvas"],
  ["accent-strong", "accent-soft"],
  ["accent-strong", "accent-line"],
  ["white", "accent"],
  ["white", "accent-strong"],
];

const GRAPHICS: [string, string][] = [
  ["subtle", "surface"],
  ["subtle", "canvas"],
  ["accent-mid", "surface"],
  ["accent-blue", "surface"],
  ["danger-mid", "surface"],
  ["brand", "brand-soft"],
  ["brand-blue", "surface"],
  ["brand-blue", "brand-blue-soft"],
  ["warning-strong", "surface"],
];

describe("contraste de los tokens Costasur", () => {
  it("lee los tokens de index.css", () => {
    expect(Object.keys(tokens).length).toBeGreaterThan(20);
  });

  it.each(TEXT)("texto %s sobre %s ≥ 4,5:1", (foreground, background) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(GRAPHICS)("icono %s sobre %s ≥ 3:1", (foreground, background) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(3);
  });
});
