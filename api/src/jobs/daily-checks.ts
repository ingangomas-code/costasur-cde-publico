import type { FastifyBaseLogger } from "fastify";
import { withUser } from "../db.js";

/**
 * Revisión diaria (R3.3): licencias vencidas, avisos a 60/30/15 días y propuestas de estatus
 * solar → villa. La función es idempotente: correrla de más no repite avisos ni propuestas.
 * Se ejecuta al arrancar la API y cada 6 horas (sin sesión: no necesita persona).
 */
export const DAILY_CHECKS_EVERY_MS = 6 * 60 * 60 * 1000;

export async function runDailyChecks(log: FastifyBaseLogger): Promise<void> {
  try {
    const result = await withUser(null, async (db) => {
      const { rows } = await db.query<{ r: Record<string, number> }>(
        "select app.run_daily_checks() as r",
      );
      return rows[0]!.r;
    });
    log.info({ dailyChecks: result }, "revisión diaria de vigencia y estatus");
  } catch (error) {
    log.error(error, "la revisión diaria falló");
  }
}

export function startDailyChecks(log: FastifyBaseLogger): void {
  void runDailyChecks(log);
  setInterval(() => void runDailyChecks(log), DAILY_CHECKS_EVERY_MS).unref();
}
