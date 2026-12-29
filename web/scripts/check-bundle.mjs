/* global console, process */
// Presupuesto de rendimiento (docs/ENGINEERING.md §6): JS inicial < 150 kB gzip.
// Suma la entrada de dist/index.html y todo lo que importa de forma estática (no los chunks diferidos).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET_KB = 150;
const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const html = readFileSync(join(dist, "index.html"), "utf8");
const entry = html.match(/<script[^>]+src="\/(assets\/[^"]+\.js)"/)?.[1];
if (!entry) throw new Error("No se encontró el script de entrada en dist/index.html");

const seen = new Set();
const staticImport = /(?:^|[;\n}])\s*import\s*(?:[^"'()]*?from\s*)?["']\.\/([^"']+\.js)["']/g;

function walk(file) {
  if (seen.has(file)) return;
  seen.add(file);
  const source = readFileSync(join(dist, file), "utf8");
  for (const match of source.matchAll(staticImport)) walk(`assets/${match[1]}`);
}
walk(entry);

let total = 0;
for (const file of seen) total += gzipSync(readFileSync(join(dist, file))).length;
const kb = total / 1024;

console.log(
  `JS inicial: ${kb.toFixed(1)} kB gzip (${seen.size} archivos) · presupuesto ${BUDGET_KB} kB`,
);
if (kb > BUDGET_KB) {
  console.error("El JS inicial supera el presupuesto: mueve código a rutas diferidas.");
  process.exit(1);
}

// Visores pesados bajo demanda: su código debe existir en algún chunk diferido y nunca en el
// grafo inicial. Las marcas son nombres que sobreviven a la minificación.
const HEAVY = {
  "pdf.js": "GlobalWorkerOptions",
  "three.js (visor DXF)": "WebGLRenderer",
};
const allChunks = readdirSync(join(dist, "assets")).filter((name) => name.endsWith(".js"));
for (const [library, marker] of Object.entries(HEAVY)) {
  const inInitial = [...seen].filter((file) =>
    readFileSync(join(dist, file), "utf8").includes(marker),
  );
  const lazy = allChunks.filter(
    (name) =>
      !seen.has(`assets/${name}`) &&
      readFileSync(join(dist, "assets", name), "utf8").includes(marker),
  );
  if (inInitial.length > 0) {
    console.error(`${library} está en el JS inicial (${inInitial.join(", ")}): debe ser diferido.`);
    process.exit(1);
  }
  if (lazy.length === 0) {
    console.error(`No se encontró ${library} en ningún chunk: revisa la marca «${marker}».`);
    process.exit(1);
  }
  console.log(`${library}: diferido (${lazy.join(", ")})`);
}
