// Informe de rendimiento de los listados principales: carga un volumen sintético (miles de
// expedientes) en una transacción, mide cada consulta con EXPLAIN ANALYZE como varias personas
// (RLS activo) sin y con los índices de la migración 0040, y revierte todo al terminar.
// Uso: npm run db:perf   (requiere npm run db:reset)
import {
  explainAs,
  LISTINGS,
  loadVolume,
  PERSONA,
  perfMigrationIndexes,
  sampleProject,
} from "../tests/perf.helpers.mjs";
import { withClient } from "./lib.mjs";

const RUNS = 3;
const migrations = new URL("../migrations/", import.meta.url);

/** Mediana de varias ejecuciones (la primera calienta la caché). */
async function measure(db, userId, listing, ctx) {
  const samples = [];
  let last;
  for (let i = 0; i <= RUNS; i += 1) {
    last = await explainAs(db, userId, listing, ctx);
    if (i > 0) samples.push(last.ms);
  }
  samples.sort((a, b) => a - b);
  return { ms: samples[Math.floor(samples.length / 2)], indexes: last.indexes };
}

async function measureAll(db, ctx) {
  const results = {};
  for (const [who, userId] of Object.entries(PERSONA)) {
    for (const listing of LISTINGS) {
      results[`${listing.key}|${who}`] = await measure(db, userId, listing, ctx);
    }
  }
  return results;
}

await withClient(async (db) => {
  await db.query("begin");
  try {
    console.log("> cargando volumen sintético…");
    await loadVolume(db);
    const ctx = { projectId: await sampleProject(db) };

    await db.query("savepoint sin_indices");
    for (const name of perfMigrationIndexes(migrations)) {
      await db.query(`drop index if exists public.${name}`);
    }
    const before = await measureAll(db, ctx);
    await db.query("rollback to savepoint sin_indices");
    const after = await measureAll(db, ctx);

    const rows = Object.keys(after).map((key) => {
      const [listing, who] = key.split("|");
      const a = before[key];
      const b = after[key];
      return {
        listado: listing,
        persona: who,
        "sin 0040 (ms)": a.ms.toFixed(2),
        "con 0040 (ms)": b.ms.toFixed(2),
        mejora: `${(a.ms / b.ms).toFixed(1)}×`,
        "índices (con 0040)": b.indexes.join(", ") || "seq scan",
      };
    });
    console.table(rows);
  } finally {
    await db.query("rollback");
  }
});
