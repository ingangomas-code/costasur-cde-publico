/**
 * Fragmentos SQL compartidos por los modulos de rutas.
 *
 * `pg` convierte las columnas `date` en objetos Date a medianoche LOCAL; al serializarlas
 * a JSON se desplazan a UTC (2026-10-01 -> "2026-09-30T04:00:00.000Z" o similar). Por eso
 * las columnas date se vuelven a seleccionar como texto YYYY-MM-DD despues de `alias.*`:
 * en cada fila, la ultima columna con el mismo nombre es la que queda.
 */

export const projectDates = (alias: string) =>
  `${alias}.start_date::text as start_date, ${alias}.target_end_date::text as target_end_date`;

export const requestDates = (alias: string) => `${alias}.requested_date::text as requested_date`;

export const logbookDates = (alias: string) => `${alias}.entry_date::text as entry_date`;

export const licenseDates = (alias: string) => `${alias}.expires_at::text as expires_at`;
