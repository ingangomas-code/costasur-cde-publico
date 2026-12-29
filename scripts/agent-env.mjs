// Genera el .env de un worktree con base de datos y puertos propios.
// Uso: npm run agent:env -- <slot>   (slot: a, b, c, d, e, f, g, h)
// Ejemplo slot "b": BD costasur_cde_b, API :4020, Web :3020.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const slots = "abcdefgh";
const slot = (process.argv[2] ?? "").toLowerCase();
const force = process.argv.includes("--force");
const index = slots.indexOf(slot);

if (slot.length !== 1 || index < 0) {
  console.error("Indica un slot entre a y h: npm run agent:env -- b");
  process.exit(1);
}
if (existsSync(".env") && !force) {
  console.error(".env ya existe; usa --force para regenerarlo.");
  process.exit(1);
}

const offset = (index + 1) * 10;
const env = readFileSync(".env.example", "utf8")
  .replaceAll("/costasur_cde\n", `/costasur_cde_${slot}\n`)
  .replace(/^API_PORT=.*$/m, `API_PORT=${4000 + offset}`)
  .replace(/^WEB_PORT=.*$/m, `WEB_PORT=${3000 + offset}`)
  .replace(/^VITE_API_URL=.*$/m, `VITE_API_URL=http://localhost:${4000 + offset}`);

writeFileSync(".env", env);
console.log(
  `.env creado para el slot ${slot}: BD costasur_cde_${slot}, API :${4000 + offset}, Web :${3000 + offset}`,
);
