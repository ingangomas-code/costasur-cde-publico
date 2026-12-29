import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
export const dbDir = join(here, "..");

dotenv.config({ path: join(dbDir, "..", ".env") });

export function ownerUrl() {
  return (
    process.env.DATABASE_URL_OWNER ??
    "postgres://cde_owner:cde_owner_local@localhost:55432/costasur_cde"
  );
}

export async function withClient(fn) {
  const client = new pg.Client({ connectionString: ownerUrl() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export function sqlFiles(folder) {
  return readdirSync(join(dbDir, folder))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => ({ name, path: join(dbDir, folder, name) }));
}

export function readSql(path) {
  return readFileSync(path, "utf8");
}

/**
 * Crea la base de datos de DATABASE_URL_OWNER si no existe. Permite que cada agente
 * (worktree) tenga su propia base en el mismo contenedor: costasur_cde_a, _b, ...
 */
export async function ensureDatabase() {
  const url = new URL(ownerUrl());
  const database = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(database)) throw new Error(`Nombre de base inválido: ${database}`);
  url.pathname = "/postgres";
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [
      database,
    ]);
    if (!rowCount) {
      console.log(`> creando base de datos ${database}`);
      await admin.query(`create database "${database}"`);
    }
  } finally {
    await admin.end();
  }
}
