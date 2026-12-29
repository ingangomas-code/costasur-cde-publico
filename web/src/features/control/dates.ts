/*
 * Fechas de agenda en la hora de Casa de Campo (America/Santo_Domingo, UTC−4 todo el año, sin
 * horario de verano), con independencia de la zona del navegador.
 */

const OFFSET = "-04:00";

/** «2026-11-20T09:00» (input datetime-local, hora de Santo Domingo) → ISO 8601 UTC. */
export function localInputToIso(value: string): string {
  return new Date(`${value}:00${OFFSET}`).toISOString();
}

/** ISO 8601 → valor de input datetime-local en hora de Santo Domingo. */
export function isoToLocalInput(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() - 4 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
}

/** Hoy (YYYY-MM-DD) en Santo Domingo, para mínimos de los formularios. */
export function todayInSantoDomingo(now = new Date()): string {
  return isoToLocalInput(now.toISOString()).slice(0, 10);
}
