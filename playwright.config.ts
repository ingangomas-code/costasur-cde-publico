import { defineConfig, devices } from "@playwright/test";
import dotenv from "dotenv";

/*
 * E2E de Costasur CDE (Ola 3, agente I). Arranca la API y la web del slot que indique el .env
 * (npm run agent:env -- <slot>) y reinicia la base de ese slot antes de la suite (globalSetup).
 * Todas las pruebas comparten una base: corren en serie, con un único worker.
 */
dotenv.config({ quiet: true });

const apiPort = Number(process.env.API_PORT ?? 4000);
const webPort = Number(process.env.WEB_PORT ?? 3000);
const webUrl = `http://localhost:${webPort}`;
const ci = Boolean(process.env.CI);

export default defineConfig({
  testDir: "e2e",
  // Playwright levanta los webServer ANTES del globalSetup. La API no responde a /api/health
  // sin el esquema (rol cde_app y migraciones), así que su comando también reinicia la base;
  // el globalSetup la vuelve a dejar limpia cuando se reutilizan servidores ya abiertos.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: webUrl,
    locale: "es-DO",
    timezoneId: "America/Santo_Domingo",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      name: "api",
      command: "npm run db:reset && npm run start -w api",
      url: `http://localhost:${apiPort}/api/health`,
      // El flujo PRD prepara etapas completas con decenas de cargas seguidas de una misma
      // persona: el límite de cargas por minuto (30) se sube solo para este servidor de prueba.
      env: { ...(process.env as Record<string, string>), CDE_RATE_LIMIT_UPLOAD_MAX: "300" },
      reuseExistingServer: !ci,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      name: "web",
      command: "npm run dev:web",
      url: webUrl,
      reuseExistingServer: !ci,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
