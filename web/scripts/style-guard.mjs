/* global console, process */
// Guardián de estilo (ADR 0020): cuenta en web/src los valores sueltos que la
// auditoría de la variante C pide sustituir por tokens. El número de cada categoría solo puede
// bajar: si sube, falla. Cuando una fase los reduce, `--update` guarda el nuevo punto de partida.
//
// Uso: node scripts/style-guard.mjs [--update]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(web, "src");
const baselineFile = join(web, "scripts", "style-guard.baseline.json");

// Qué se cuenta. Cada patrón describe un valor que debería venir de un token.
const RULES = {
  "tamaños de texto sueltos (text-[…px])": /\btext-\[\d+(?:\.\d+)?(?:px|rem)\]/g,
  "radios grandes (rounded-2xl, rounded-3xl, rounded-[…])":
    /\brounded(?:-[trbl]{1,2})?-(?:2xl|3xl|\[[^\]]+\])/g,
  "sombras de Tailwind en superficies (shadow-sm…2xl, shadow-card)":
    /\bshadow-(?:sm|md|lg|xl|2xl|card)\b/g,
  "colores hexadecimales en componentes": /(?<=["'`\s(:,])#[0-9a-fA-F]{6}\b/g,
  "antetítulos en mayúsculas (uppercase)": /\buppercase\b/g,
};

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) yield path;
  }
}

const counts = Object.fromEntries(Object.keys(RULES).map((rule) => [rule, 0]));
const perFile = {};
for (const file of files(src)) {
  const text = readFileSync(file, "utf8");
  for (const [rule, pattern] of Object.entries(RULES)) {
    const found = text.match(pattern)?.length ?? 0;
    if (!found) continue;
    counts[rule] += found;
    const key = relative(web, file).replaceAll("\\", "/");
    perFile[key] = (perFile[key] ?? 0) + found;
  }
}

if (process.argv.includes("--update")) {
  writeFileSync(baselineFile, JSON.stringify(counts, null, 2) + "\n");
  console.log("Punto de partida del guardián de estilo actualizado:");
  console.table(counts);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
let failed = false;
for (const [rule, count] of Object.entries(counts)) {
  const limit = baseline[rule] ?? 0;
  const mark = count > limit ? "SUBE" : count < limit ? "baja" : "igual";
  if (count > limit) failed = true;
  console.log(`${mark.padEnd(5)}  ${String(count).padStart(4)} / ${limit}  ${rule}`);
}

if (failed) {
  console.error(
    "\nHay más valores sueltos que en el punto de partida. Usa los tokens de index.css.",
  );
  const top = Object.entries(perFile)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  for (const [file, n] of top) console.error(`  ${n}  ${file}`);
  process.exit(1);
}
console.log("\nGuardián de estilo: sin valores sueltos nuevos.");
