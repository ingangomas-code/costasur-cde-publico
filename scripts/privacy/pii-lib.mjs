// Utilidades de la guardia de privacidad (ver pii-guard.test.mjs).
// El criterio de normalización debe coincidir con el generador de la lista de huellas.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;

/** Texto de un PDF: contenido de las páginas más los valores de sus campos de formulario. */
export async function pdfText(path) {
  const data = new Uint8Array(readFileSync(path));
  const task = getDocument({ data, isEvalSupported: false, verbosity: 0 });
  const pdf = await task.promise;
  const parts = [];
  // Campos leídos de las anotaciones de cada página: más robusto que getFieldObjects(),
  // que devuelve vacío cuando el AcroForm del PDF está dañado.
  const fields = {};
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    parts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
    for (const a of await page.getAnnotations()) {
      if (a.subtype !== "Widget") continue;
      const value = Array.isArray(a.fieldValue) ? a.fieldValue.join(" ") : a.fieldValue;
      (fields[a.fieldName ?? `p${i}`] ??= []).push({ value });
      if (typeof value === "string" && value !== "Off") parts.push(value);
    }
  }
  const pages = pdf.numPages;
  await task.destroy();
  return { pages, text: parts.join("\n"), fields };
}

export const normText = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const sha = (kind, value) => `${kind}:${createHash("sha256").update(value).digest("hex")}`;

/** Huellas candidatas de un texto: correos, secuencias de ≥ 5 dígitos y frases de 2 a 4 palabras. */
export function fingerprints(text) {
  const out = new Map();
  const add = (kind, value) => out.set(sha(kind, value), kind);
  for (const email of text.match(EMAIL) ?? []) add("email", normText(email));
  for (const run of text.match(/\d[\d\s().+-]{3,}\d/g) ?? []) {
    const digits = run.replace(/\D/g, "");
    if (digits.length >= 5) add("digits", digits);
    for (const part of run.match(/\d{5,}/g) ?? []) add("digits", part);
  }
  const words = normText(text).split(" ").filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    for (let n = 2; n <= 4 && i + n <= words.length; n++) {
      add("text", words.slice(i, i + n).join(" "));
    }
  }
  return out;
}

/** Lee la lista de huellas prohibidas (una por línea, «tipo:sha256»). */
export const loadBanned = (file) =>
  new Set(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  );
