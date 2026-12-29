// Recrea la base desde cero: elimina esquemas, aplica migraciones, vacia storage/ y carga el seed demo.
import { resetStorage } from "./demo-files.mjs";
import { ensureDatabase, withClient } from "./lib.mjs";
import { migrate } from "./migrate.mjs";
import { seed } from "./seed.mjs";

await ensureDatabase();
await withClient(async (client) => {
  console.log("> reiniciando esquemas");
  await client.query("drop schema if exists kb cascade");
  await client.query("drop schema if exists app cascade");
  await client.query("drop schema if exists internal cascade");
  await client.query("drop schema if exists public cascade");
  await client.query("create schema public");
  await client.query("grant usage on schema public to public");
  await migrate(client);
  resetStorage();
  await seed(client);
});
console.log("Base reiniciada: esquema base + seed demo + documentos demo en storage.");
