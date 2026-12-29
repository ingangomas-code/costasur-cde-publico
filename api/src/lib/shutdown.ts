import type { FastifyInstance } from "fastify";
import type pg from "pg";

/**
 * Cierre ordenado: deja de aceptar conexiones (Fastify responde 503 mientras cierra),
 * espera a que terminen las peticiones en curso y después cierra el pool de Postgres.
 */
export async function shutdown(app: FastifyInstance, pool: pg.Pool): Promise<void> {
  await app.close();
  await pool.end();
}

/** Engancha SIGINT/SIGTERM; si el cierre se cuelga, sale a la fuerza tras `timeoutMs`. */
export function closeOnSignals(app: FastifyInstance, pool: pg.Pool, timeoutMs = 10_000) {
  let closing = false;
  const onSignal = (signal: NodeJS.Signals) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, "cerrando la API");
    const timer = setTimeout(() => {
      app.log.error("el cierre ordenado superó el tiempo límite; se fuerza la salida");
      process.exit(1);
    }, timeoutMs);
    timer.unref();
    shutdown(app, pool)
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.log.error(error);
        process.exit(1);
      });
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
}
