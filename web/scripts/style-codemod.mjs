/* global console, process */
// Transformación de estilo (ADR 0020): sustituye en las clases de
// web/src los valores sueltos por los tokens de la variante C. Solo toca cadenas de clases
// (className, cn(...), constantes de estilo); no cambia textos, lógica ni nombres accesibles.
// Excluye web/src/ui (ya hecho a mano), web/src/brand (marca oficial) y las pruebas.
//
// Uso: node scripts/style-codemod.mjs [--dry]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(web, "src");
const dry = process.argv.includes("--dry");
const SKIP = [/^ui[\\/]/, /^brand[\\/]/, /\.test\.tsx?$/, /index\.css$/];

// Tamaño de texto suelto → estilo de la escala (sin añadir peso: text-small no lo lleva).
function textToken(px) {
  if (px <= 10.5) return null; // insignias diminutas: se dejan
  if (px <= 12.5) return "text-caption";
  if (px <= 13.5) return "text-small";
  if (px <= 15.5) return "text-body";
  if (px <= 17.5) return "text-base";
  if (px <= 24) return "text-title";
  return "text-display";
}

const RULES = [
  // Tamaños de texto en px o rem.
  [
    /\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g,
    (match, n, unit) => textToken(unit === "rem" ? Number(n) * 16 : Number(n)) ?? match,
  ],
  // Radios grandes → panel (12 px); los de 2rem o más también.
  [/\brounded(-[trbl]{1,2})?-(?:2xl|3xl)\b/g, (_m, side = "") => `rounded${side}-panel`],
  [/\brounded(-[trbl]{1,2})?-\[(?:1[4-9]|2\d|3\d)px\]/g, (_m, side = "") => `rounded${side}-panel`],
  [/\brounded(-[trbl]{1,2})?-\[\d(?:\.\d+)?rem\]/g, (_m, side = "") => `rounded${side}-panel`],
  // Sombras: lo que no flota queda plano; lo que flota usa e1 o e2.
  [/(^|\s|")(?:hover:)?shadow-(?:card|sm)(?=[\s"'`]|$)/g, (_m, pre) => pre],
  [/\bshadow-md\b/g, () => "shadow-e1"],
  [/\bshadow-(?:lg|xl|2xl)\b/g, () => "shadow-e2"],
  // Antetítulos: sin mayúsculas ni tracking espaciado.
  [/(^|\s|")uppercase(?=[\s"'`]|$)/g, (_m, pre) => pre],
  [/(^|\s|")tracking-(?:\[0\.\d+em\]|wide|wider|widest)(?=[\s"'`]|$)/g, (_m, pre) => pre],
  // Pesos: como mucho semibold (600).
  [/\bfont-(?:bold|extrabold|black)\b/g, () => "font-semibold"],
  // Verde de interfaz → acento suavizado (el azul y la marca oficial no se tocan).
  [
    /\b((?:[a-z-]+:)*(?:bg|text|border|ring|from|to|via|fill|stroke|decoration|outline|divide))-brand(-strong|-soft)?(?![-\w])/g,
    (_m, prefix, tone = "") => `${prefix}-accent${tone}`,
  ],
];

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (/\.tsx?$/.test(entry.name)) yield path;
  }
}

// Solo se transforma el interior de literales entre comillas simples o dobles, de una línea.
// Las plantillas con acento grave se dejan: con ${} el patrón podría abarcar código.
const STRING = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;

let changedFiles = 0;
let changes = 0;
for (const file of files(src)) {
  const rel = relative(src, file);
  if (SKIP.some((pattern) => pattern.test(rel))) continue;
  const before = readFileSync(file, "utf8");
  const after = before.replace(STRING, (literal) => {
    // Heurística: solo cadenas que parecen listas de clases de Tailwind.
    const body = literal.slice(1, -1);
    if (
      !/(^|\s)(?:[a-z-]+:)*(?:text|rounded|shadow|bg|border|font|tracking|uppercase)/.test(body)
    ) {
      return literal;
    }
    if (/[áéíóúñ¿¡]/i.test(body) && !/\b(?:text|bg|rounded)-/.test(body)) return literal;
    let out = body;
    for (const [pattern, replace] of RULES) out = out.replace(pattern, replace);
    if (out === body) return literal;
    // Solo en cadenas transformadas: espacios dobles que deja una clase quitada.
    out = out.replace(/ {2,}/g, " ");
    if (!/^\s/.test(body)) out = out.trimStart();
    if (!/\s$/.test(body)) out = out.trimEnd();
    changes += 1;
    return literal[0] + out + literal.at(-1);
  });
  if (after !== before) {
    changedFiles += 1;
    if (!dry) writeFileSync(file, after);
  }
}
console.log(`${dry ? "(simulación) " : ""}${changes} cadenas en ${changedFiles} archivos.`);
