import AxeBuilder from "@axe-core/playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";

/*
 * Auditoría de UI: cada una de las 59 rutas del MVP con la persona de su área, en escritorio
 * (1440×900) y móvil (390×844). Por ruta registra: tiempo de carga, errores de consola y de
 * página, respuestas HTTP ≥ 400, desborde horizontal, textos cortados, «Servicio en
 * preparación», violaciones de accesibilidad (axe, WCAG 2.1 A/AA) y una captura.
 * No falla: deja audit-output/routes.json y las capturas para el informe de evaluación.
 */
const OUT = "audit-output";
const P1 = "b0000000-0000-4000-8000-000000000001"; // CDE-DEMO-001, obra activa
const P2 = "b0000000-0000-4000-8000-000000000002"; // CDE-DEMO-002, planos técnicos

const AREAS: Array<{ base: string; user: string; project: string; routes: string[] }> = [
  { base: "/gobernanza", user: "02", project: P1, routes: ["", "/solicitudes", "/calendario"] },
  {
    base: "/propietario",
    user: "03",
    project: P1,
    routes: [
      "",
      "/mis-propiedades",
      "/mis-propiedades/:id",
      "/mis-propiedades/:id/documentos/:documentId",
    ],
  },
  { base: "/arquitecto", user: "04", project: P2, routes: ["", "/mis-proyectos"] },
  { base: "/contratista", user: "05", project: P1, routes: ["", "/obras-activas"] },
  {
    base: "/revision-tecnica",
    user: "06",
    project: P2,
    routes: ["", "/revision", "/proyectos", "/proyectos/:id", "/calendario"],
  },
  {
    base: "/control-obras",
    user: "07",
    project: P1,
    routes: ["", "/control", "/proyectos", "/proyectos/:id", "/calendario"],
  },
  ...(
    [
      ["legal", "08", P2],
      ["electrica", "09", P2],
      ["hidrosanitaria", "0a", P2],
      ["paisajismo", "0b", P2],
      ["mensura", "0c", P1],
      ["seguridad", "0d", P1],
    ] as const
  ).map(([key, user, project]) => ({
    base: `/${key}`,
    user,
    project,
    routes: [
      "",
      key === "legal" ? "/validaciones" : "/revision",
      "/proyectos",
      "/proyectos/:id",
      "/calendario",
    ],
  })),
  {
    base: "/admin",
    user: "01",
    project: P1,
    routes: [
      "",
      "/mapa",
      "/dashboard",
      "/proyectos",
      "/departamentos",
      "/proyectos/:id",
      "/calendario",
    ],
  },
];

const VIEWPORTS = [
  { name: "escritorio", width: 1440, height: 900 },
  { name: "movil", width: 390, height: 844 },
] as const;

interface RouteResult {
  route: string;
  url: string;
  viewport: string;
  loadMs: number;
  h1: string | null;
  consoleErrors: string[];
  pageErrors: string[];
  httpErrors: string[];
  horizontalOverflowPx: number;
  clippedTexts: string[];
  notReady: number;
  axe?: Array<{ id: string; impact: string | null; nodes: number; help: string }>;
  screenshot: string;
}

const userId = (suffix: string) => `a0000000-0000-4000-8000-0000000000${suffix}`;
const slug = (route: string) => route.replace(/^\//, "").replace(/[/:]+/g, "_") || "raiz";

async function signIn(page: Page, user: string) {
  const res = await page.request.post("/api/auth/persona", { data: { userId: userId(user) } });
  if (!res.ok()) throw new Error(`No se pudo entrar como ${user}: ${res.status()}`);
}

/** Textos visibles cortados con «…» por CSS (truncate/ellipsis) cuyo contenido no cabe. */
async function clippedTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(
      document.querySelectorAll<HTMLElement>("h1,h2,h3,button,a,p,span"),
    )) {
      const style = getComputedStyle(el);
      if (style.textOverflow !== "ellipsis" && style.overflow !== "hidden") continue;
      if (el.offsetParent === null || el.children.length > 2) continue;
      // Texto solo para lectores de pantalla (sr-only: 1 px) o con el texto completo en `title`.
      if (el.closest(".sr-only, [title]") || el.getBoundingClientRect().width <= 2) continue;
      if (el.scrollWidth > el.clientWidth + 2 && (el.textContent ?? "").trim().length > 3) {
        out.push(`${el.tagName.toLowerCase()}: ${(el.textContent ?? "").trim().slice(0, 60)}`);
      }
    }
    return [...new Set(out)].slice(0, 15);
  });
}

test("auditoría de las 59 rutas por persona y dispositivo", async ({ browser }) => {
  mkdirSync(`${OUT}/shots`, { recursive: true });
  const results: RouteResult[] = [];

  for (const area of AREAS) {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        locale: "es-DO",
      });
      const page = await context.newPage();
      await page.goto("/");
      await signIn(page, area.user);

      // Un documento real del expediente para la ruta del visor del propietario.
      let documentId = "";
      if (area.base === "/propietario") {
        const docs = await page.request.get(`/api/projects/${area.project}/documents?limit=100`);
        documentId = ((await docs.json()).documents?.[0]?.id as string) ?? "";
      }

      for (const route of area.routes) {
        const path = area.base + route;
        const url = path.replace(":documentId", documentId).replace(":id", area.project);
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const httpErrors: string[] = [];
        const onConsole = (msg: { type(): string; text(): string }) => {
          if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 200));
        };
        const onPageError = (error: Error) => pageErrors.push(error.message.slice(0, 200));
        const onResponse = (res: { status(): number; url(): string }) => {
          if (res.status() >= 400)
            httpErrors.push(`${res.status()} ${res.url().replace(/^https?:\/\/[^/]+/, "")}`);
        };
        page.on("console", onConsole);
        page.on("pageerror", onPageError);
        page.on("response", onResponse);

        const started = Date.now();
        await page.goto(url, { waitUntil: "networkidle" }).catch(() => undefined);
        await page.waitForTimeout(400); // animaciones de entrada y carga diferida de mapas/gráficos
        const loadMs = Date.now() - started;

        const metrics = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          h1: document.querySelector("h1")?.textContent?.trim() ?? null,
          notReady: document.body.innerText.split("Servicio en preparación").length - 1,
        }));
        const clipped = await clippedTexts(page);

        let axe: RouteResult["axe"];
        if (viewport.name === "escritorio") {
          // preload:false: axe no descarga las hojas de estilo externas (la CSP lo bloquea y lo
          // registraba como error de consola de la app).
          const analysis = await new AxeBuilder({ page })
            .options({ preload: false })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
            .exclude(".maplibregl-canvas")
            .analyze()
            .catch(() => null);
          axe = analysis?.violations.map((v) => ({
            id: v.id,
            impact: v.impact ?? null,
            nodes: v.nodes.length,
            help: v.help,
          }));
        }

        const shot = `shots/${slug(path)}__${viewport.name}.png`;
        await page.screenshot({ path: `${OUT}/${shot}`, fullPage: viewport.name === "escritorio" });

        page.off("console", onConsole);
        page.off("pageerror", onPageError);
        page.off("response", onResponse);
        results.push({
          route: path,
          url,
          viewport: viewport.name,
          loadMs,
          h1: metrics.h1,
          consoleErrors,
          pageErrors,
          httpErrors,
          horizontalOverflowPx: Math.max(0, metrics.overflow),
          clippedTexts: clipped,
          notReady: metrics.notReady,
          axe,
          screenshot: shot,
        });
      }
      await context.close();
    }
  }

  writeFileSync(`${OUT}/routes.json`, JSON.stringify(results, null, 2));
  const problems = results.filter(
    (r) =>
      r.pageErrors.length ||
      r.consoleErrors.length ||
      r.httpErrors.length ||
      r.horizontalOverflowPx > 0 ||
      r.notReady ||
      (r.axe ?? []).some((v) => v.impact === "serious" || v.impact === "critical"),
  );
  console.log(`Rutas auditadas: ${results.length} · con hallazgos: ${problems.length}`);
});
