import type { Page, Response } from "@playwright/test";

/**
 * Guarda el cuerpo de todas las respuestas JSON de /api/* que recibe la página. Sirve para
 * comprobar que un texto interno no llega al navegador del propietario, ni siquiera oculto.
 */
export function recordApiResponses(page: Page) {
  const bodies: Promise<string>[] = [];
  const onResponse = (response: Response) => {
    const url = new URL(response.url());
    const json = (response.headers()["content-type"] ?? "").includes("application/json");
    if (url.pathname.startsWith("/api/") && json) {
      bodies.push(response.text().catch(() => ""));
    }
  };
  page.on("response", onResponse);
  return {
    /** Fragmentos de `texts` que aparecen en alguna respuesta recibida hasta ahora. */
    async leaked(texts: string[]): Promise<string[]> {
      const all = (await Promise.all(bodies)).join("\n");
      return texts.filter((text) => all.includes(text));
    },
    async count() {
      return bodies.length;
    },
    stop() {
      page.off("response", onResponse);
    },
  };
}
