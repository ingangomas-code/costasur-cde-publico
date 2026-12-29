// Fase 0 · Ningún dato personal real entra al repositorio.
//
// 1. Siempre (también en la CI): los ejemplos de fixtures/costasur/ejemplos son ficticios
//    (pie «DOCUMENTO FICTICIO» y correos solo de dominios .test/.example o institucionales) y las plantillas
//    de fixtures/costasur/plantillas están en blanco.
// 2. En el PC del autor: si existe la lista de huellas sha256 de los datos reales
//    (CDE_PII_HASHES_FILE, o ~/.cde-costasur/pii-sha256.txt), recorre todos los archivos
//    versionados o nuevos no ignorados y falla si alguno contiene uno de esos datos.
//    La lista guarda solo huellas, nunca los valores, y no vive en el repositorio.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { EMAIL, fingerprints, loadBanned, pdfText } from "./pii-lib.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FIXTURES = join(ROOT, "fixtures", "costasur");
const HASHES_FILE =
  process.env.CDE_PII_HASHES_FILE ?? join(homedir(), ".cde-costasur", "pii-sha256.txt");
// Dominios de prueba, más el buzón institucional que imprimen los formularios oficiales.
const ALLOWED_EMAIL = /@([\w.-]+\.(test|example)|costasur\.com\.do)$/i;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|zip|gz|dwg|duckdb|db|lock)$/i;

const pdfsIn = (dir) =>
  readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".pdf"))
    .map((f) => join(dir, f));

function repoFiles() {
  const out = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: ROOT,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return out
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter((f) => existsSync(join(ROOT, f)));
}

describe("fixtures de Costasur", () => {
  it("los ejemplos son ficticios: pie visible y correos solo de dominios de prueba", async () => {
    const files = pdfsIn(join(FIXTURES, "ejemplos"));
    assert.ok(files.length >= 4, "faltan ejemplos ficticios");
    for (const file of files) {
      const { pages, text } = await pdfText(file);
      const footers = text.match(/DOCUMENTO FICTICIO/g) ?? [];
      assert.ok(footers.length >= pages, `${file}: falta el pie «DOCUMENTO FICTICIO»`);
      for (const email of text.match(EMAIL) ?? []) {
        assert.match(email, ALLOWED_EMAIL, `${file}: correo fuera de .test/.example`);
      }
    }
  });

  it("las plantillas están en blanco", async () => {
    for (const file of pdfsIn(join(FIXTURES, "plantillas"))) {
      const { fields } = await pdfText(file);
      for (const [name, widgets] of Object.entries(fields)) {
        for (const w of widgets) {
          const filled = typeof w.value === "string" && w.value !== "" && w.value !== "Off";
          assert.ok(!filled, `${file}: el campo «${name}» tiene valor`);
        }
      }
    }
  });
});

describe("sin datos personales reales en el repositorio", () => {
  const skip = existsSync(HASHES_FILE)
    ? false
    : "sin lista de huellas en este equipo (solo se ejecuta en el PC del autor)";

  it("ningún archivo contiene un dato de la lista de huellas", { skip }, async () => {
    const banned = loadBanned(HASHES_FILE);
    const hits = [];
    for (const file of repoFiles()) {
      const path = join(ROOT, file);
      if (BINARY_EXT.test(file) || statSync(path).size > 8 * 1024 * 1024) continue;
      let text;
      if (file.toLowerCase().endsWith(".pdf")) {
        text = (await pdfText(path)).text;
      } else {
        const buf = readFileSync(path);
        if (buf.includes(0)) continue;
        text = buf.toString("utf8");
      }
      for (const [hash, kind] of fingerprints(text)) {
        if (banned.has(hash)) hits.push(`${file} (${kind})`);
      }
    }
    assert.deepEqual(hits, [], `datos personales reales encontrados:\n${hits.join("\n")}`);
  });
});
