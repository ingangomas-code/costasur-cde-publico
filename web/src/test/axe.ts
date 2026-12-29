import axe from "axe-core";

// axe sondea <canvas> y jsdom no lo implementa (avisa por consola): aquí basta con «sin contexto».
HTMLCanvasElement.prototype.getContext = (() =>
  null) as typeof HTMLCanvasElement.prototype.getContext;

/**
 * Ejecuta axe-core (WCAG 2.1 A/AA + buenas prácticas) sobre un nodo y devuelve las infracciones
 * en texto legible. `color-contrast` no funciona en jsdom (no hay layout ni píxeles): el
 * contraste se comprueba aparte sobre los tokens (`contrast.test.ts`).
 */
export async function axeViolations(
  node: Element,
  { fullPage = false }: { fullPage?: boolean } = {},
): Promise<string[]> {
  const result = await axe.run(node, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
    rules: {
      "color-contrast": { enabled: false },
      // Un componente suelto no vive dentro de un landmark ni lleva <h1>: solo en pantallas.
      region: { enabled: fullPage },
      "page-has-heading-one": { enabled: fullPage },
      "landmark-one-main": { enabled: fullPage },
    },
  });
  return result.violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help}\n  → ${violation.nodes
        .map((node) => node.target.join(" "))
        .join("\n  → ")}`,
  );
}
