import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyPluginAsync } from "fastify";

/**
 * Registra automaticamente cada modulo de api/src/routes/*.ts.
 * Cada modulo exporta una o mas funciones cuyo nombre termina en "Routes".
 * Asi los agentes solo anaden archivos y no compiten por editar server.ts.
 */
export async function registerRoutes(app: FastifyInstance) {
  const dir = fileURLToPath(new URL(".", import.meta.url));
  const files = readdirSync(dir)
    .filter((name) => /\.(ts|js)$/.test(name) && !/^index\./.test(name) && !/\.d\.ts$/.test(name))
    .sort();

  for (const file of files) {
    const mod = (await import(new URL(file, import.meta.url).href)) as Record<string, unknown>;
    for (const [name, value] of Object.entries(mod)) {
      if (name.endsWith("Routes") && typeof value === "function") {
        await app.register(value as FastifyPluginAsync);
      }
    }
  }
}
