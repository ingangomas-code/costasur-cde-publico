/* global window */
// Capturas de la portada de cada persona demo y de la pantalla del arquitecto, para comparar el
// estilo antes y después de un cambio (ADR 0020). Solo lectura: entra con el selector de
// persona y navega; no sube ni modifica nada. Requiere `npm run dev:api` y `npm run dev:web`.
//
// Uso: node scripts/persona-screenshots.mjs <carpeta-salida> [ancho] [acabado]
//   acabado: "solid" (Sólido) o "glass" (Cristal); escribe la preferencia antes de cargar.
// Las capturas no se versionan: la carpeta de salida debe quedar fuera del repositorio.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");

const [outArg, widthArg = "1440", finish] = process.argv.slice(2);
if (!outArg) {
  console.error("Uso: node scripts/persona-screenshots.mjs <carpeta-salida> [ancho] [acabado]");
  process.exit(1);
}
const out = resolve(outArg);
if (out.startsWith(resolve("."))) {
  console.error("La carpeta de salida debe estar fuera del repositorio.");
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const BASE = process.env.CDE_WEB_URL ?? "http://localhost:3000";
const width = Number(widthArg);

// Portada de cada rol (igual que e2e/support/personas.ts).
const HOME = {
  propietario: "/propietario/mis-propiedades",
  legal: "/legal",
  revision_tecnica: "/revision-tecnica",
  arquitecto: "/arquitecto/mis-proyectos",
  contratista: "/contratista/obras-activas",
  control_obras: "/control-obras",
  electrica: "/electrica",
  hidrosanitaria: "/hidrosanitaria",
  paisajismo: "/paisajismo",
  mensura: "/mensura",
  seguridad: "/seguridad",
  admin_general: "/admin",
  gobernanza: "/gobernanza",
};

// Pantallas adicionales por rol.
const EXTRA = {
  arquitecto: [
    {
      name: "expediente",
      path: "/arquitecto/mis-proyectos?expediente=b0000000-0000-4000-8000-000000000002",
    },
  ],
};

const browser = await chromium.launch();
const errors = [];

async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page
    .locator(".boot-splash")
    .waitFor({ state: "detached", timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
}

const probe = await browser.newPage();
await probe.goto(BASE);
const personas = await probe.evaluate(async () => {
  const response = await fetch("/api/auth/personas");
  return (await response.json()).personas;
});
await probe.close();

for (const persona of personas) {
  const role = persona.roles?.[0];
  const home = HOME[role];
  if (!home) continue;
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  if (finish) {
    await context.addInitScript((value) => {
      try {
        window.localStorage.setItem("cde.finish", value);
      } catch {
        // Sin almacenamiento: se queda el acabado por defecto.
      }
    }, finish);
  }
  const page = await context.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(`${role}: ${m.text()}`));
  page.on("pageerror", (e) => errors.push(`${role}: ${e.message}`));
  await page.goto(BASE);
  await page.evaluate(
    (userId) =>
      fetch("/api/auth/persona", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId }),
      }),
    persona.id,
  );
  const shots = [{ name: "portada", path: home }, ...(EXTRA[role] ?? [])];
  for (const shot of shots) {
    await page.goto(BASE + shot.path);
    await settle(page);
    await page.screenshot({ path: join(out, `${role}-${shot.name}-${width}.png`), fullPage: true });
  }
  await context.close();
  console.log(`${role}: ${shots.length} captura(s)`);
}

await browser.close();
console.log(
  errors.length ? `\nErrores en consola:\n${errors.join("\n")}` : "\nSin errores en consola.",
);
