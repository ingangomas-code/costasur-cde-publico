// Exporta la guía visual del CDE: cada infografía a PNG (2×), las infografías a un PDF
// apaisado y la guía explicativa a un PDF A4.
// Uso (desde COSTASUR-CDE): node docs/guia/build.mjs [infografias|guia|nodos|bpmn]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "exportes");
mkdirSync(out, { recursive: true });
const only = process.argv[2];

const browser = await chromium.launch();

async function open(file, viewport, scale = 2) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  // ?estatico: sin el visor de zoom del lienzo de nodos (el PNG sale a tamaño real).
  await page.goto(`${pathToFileURL(join(here, file)).href}?estatico`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

if (!only || only === "infografias") {
  const page = await open("infografias.html", { width: 1700, height: 1100 });
  const sections = await page.$$("section.info");
  let i = 0;
  for (const section of sections) {
    i += 1;
    const id = await section.getAttribute("id");
    // Sin margen ni sombra para que el PNG sea solo la lámina.
    await section.evaluate((el) => {
      el.style.margin = "0";
      el.style.boxShadow = "none";
      el.style.borderRadius = "0";
    });
    const file = join(out, `infografia-${i}-${id}.png`);
    await section.screenshot({ path: file });
    console.log("png", file);
  }
  await page.addStyleTag({
    content:
      "@page{size:1600px 1000px;margin:0} body{background:#fff} .info{margin:0!important;break-after:page}",
  });
  await page.pdf({
    path: join(out, "Costasur-CDE-infografias.pdf"),
    width: "1600px",
    height: "1000px",
    printBackground: true,
  });
  console.log("pdf infografías");
  await page.close();
}

if (!only || only === "guia") {
  const page = await open("guia.html", { width: 1200, height: 1600 }, 1);
  await page.pdf({
    path: join(out, "Costasur-CDE-guia.pdf"),
    format: "A4",
    printBackground: true,
    preferCSSPageSize: true,
  });
  console.log("pdf guía");
  await page.close();
}

if (!only || only === "nodos") {
  const page = await open("workflow-nodos.html", { width: 3900, height: 1210 }, 1.5);
  await page.locator("#lienzo").screenshot({ path: join(out, "workflow-nodos.png") });
  console.log("png nodos");
  await page.close();
}

if (!only || only === "bpmn") {
  // El BPMN del trámite (bpmn-js) a SVG vectorial, para el documento del TFM.
  const page = await open("bpmn-tramite.html", { width: 1600, height: 1000 }, 1);
  await page.waitForFunction(() => window.avisosBpmn !== undefined, null, { timeout: 30000 });
  const { svg } = await page.evaluate(() => window.visorBpmn.saveSVG());
  writeFileSync(join(out, "bpmn-tramite.svg"), svg);
  console.log("svg bpmn");
  await page.close();
}

await browser.close();
