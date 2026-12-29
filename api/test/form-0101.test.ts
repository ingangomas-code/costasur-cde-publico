// Lectura de números del Formulario 01.01 (api/src/lib/form-0101.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { parseNumber, readForm0101 } from "../src/lib/form-0101.js";

describe("números del PDF 01.01", () => {
  it("miles y decimales en los dos formatos, unidades y el máximo de «promedio / máximo»", () => {
    assert.equal(parseNumber("1,850.00"), 1850);
    assert.equal(parseNumber("1.850,00"), 1850);
    assert.equal(parseNumber("6,5"), 6.5);
    assert.equal(parseNumber("6.00 m"), 6);
    assert.equal(parseNumber("0.45 / 0.80"), 0.8);
    assert.equal(parseNumber("536.80 (88 %)"), 536.8);
    assert.equal(parseNumber("-0.60"), -0.6);
    assert.equal(parseNumber(""), null);
    assert.equal(parseNumber("No"), null);
  });
});

describe("lista de documentos §5 del 01.01 (D4)", () => {
  const sample = (kind: string) =>
    new Uint8Array(
      readFileSync(
        new URL(
          `../../fixtures/costasur/ejemplos/CSD-PLD-FOR-01.01_ejemplo-ficticio_${kind}_los-limones-F27.pdf`,
          import.meta.url,
        ),
      ),
    );

  it("el completo no deja documentos pendientes; el incompleto dice cuáles faltan", async () => {
    const full = await readForm0101(sample("completo"));
    assert.deepEqual(full.missingDocuments, []);
    const partial = await readForm0101(sample("incompleto"));
    assert.deepEqual(partial.missingDocuments, [
      "Planta de cálculo de áreas",
      "Plano de paisajismo",
      "Secciones transversales y longitudinales",
      "Set de planos en DWG",
    ]);
    assert.equal(partial.read.length, full.read.length, "los datos numéricos se leen igual");
  });
});
