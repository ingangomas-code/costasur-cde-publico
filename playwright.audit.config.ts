import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/*
 * Auditorías (no forman parte de npm run test:e2e porque tardan más):
 *   npm run audit:ui     recorre las 59 rutas con su persona en escritorio y móvil
 *   npm run audit:plans  prueba el centro documental con planos reales (CDE_REAL_PLANS_DIR)
 * Resultados en audit-output/ (ignorado por git).
 */
export default defineConfig({
  ...base,
  testDir: "e2e-audit",
  timeout: 15 * 60_000,
  reporter: [["list"]],
  use: { ...base.use, screenshot: "off", trace: "off" },
});
