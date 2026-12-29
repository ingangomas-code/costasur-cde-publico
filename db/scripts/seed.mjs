// Carga db/seed/*.sql (datos demo) como propietario de la base: ignora RLS, sin usuario de sesion.
// Despues escribe los PDF de los documentos demo en CDE_STORAGE_DIR (ver demo-files.mjs).
import { materializeDemoFiles } from "./demo-files.mjs";
import { loadKb } from "./kb.mjs";
import { readSql, sqlFiles, withClient } from "./lib.mjs";

export async function seed(client) {
  // La normativa va primero: el seed de propiedades referencia kb.sector_rules.
  console.log("> kb", await loadKb(client));
  for (const file of sqlFiles("seed")) {
    console.log(`> seed ${file.name}`);
    await client.query("begin");
    try {
      await client.query(readSql(file.path));
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      console.error(`x fallo en ${file.name}: ${error.message}`);
      throw error;
    }
  }
  await materializeDemoFiles(client);
}

if (process.argv[1]?.endsWith("seed.mjs")) {
  await withClient(seed);
  console.log("Seed cargado.");
}
