import { execSync } from "node:child_process";

/**
 * Deja la base del slot (DATABASE_URL_OWNER del .env o del entorno de la CI) en el estado del
 * seed demo: misma salida que `npm run db:reset`. Así la suite es determinista y repetible.
 */
export default function globalSetup() {
  execSync("npm run db:reset", { stdio: process.env.CI ? "inherit" : "pipe" });
}
