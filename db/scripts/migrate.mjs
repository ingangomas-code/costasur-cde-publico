// Aplica db/migrations/*.sql pendientes (en orden) y fija la contrasena del rol cde_app.
import { ensureDatabase, readSql, sqlFiles, withClient } from "./lib.mjs";

export async function migrate(client) {
  await client.query(`
    create table if not exists public.schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);
  const { rows } = await client.query("select name from public.schema_migrations");
  const applied = new Set(rows.map((row) => row.name));

  for (const file of sqlFiles("migrations")) {
    if (applied.has(file.name)) continue;
    console.log(`> aplicando ${file.name}`);
    await client.query("begin");
    try {
      await client.query(readSql(file.path));
      await client.query("insert into public.schema_migrations (name) values ($1)", [file.name]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      console.error(`x fallo en ${file.name}: ${error.message}`);
      throw error;
    }
  }

  // El rol de la API se crea en la migracion base; su contrasena viene del entorno.
  // ALTER ROLE no admite parametros: el literal se escapa en el servidor con format(%L).
  const appPassword = process.env.CDE_APP_PASSWORD ?? "cde_app_local";
  const { rows: statement } = await client.query(
    "select format('alter role cde_app password %L', $1::text) as sql",
    [appPassword],
  );
  await client.query(statement[0].sql);
}

if (process.argv[1]?.endsWith("migrate.mjs")) {
  await ensureDatabase();
  await withClient(migrate);
  console.log("Migraciones al dia.");
}
