// Pruebas unitarias del almacenamiento: tipos por contenido, nombres, rangos y adaptador en disco.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { after, describe, it } from "node:test";
import { DiskStorage } from "../src/storage/adapter.js";
import { acceptedType, detectFileKind } from "../src/storage/filetype.js";
import { contentDisposition, sanitizeFilename, storageKey } from "../src/storage/names.js";
import { parseRange } from "../src/storage/range.js";
import { PNG_BYTES, tinyPdf } from "./helpers-c.js";

// Directorios temporales de las pruebas del adaptador: se borran al terminar.
const tempDirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "cde-disk-"));
  tempDirs.push(dir);
  return dir;
}
after(async () => {
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

const docxHead = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
  Buffer.from("....[Content_Types].xml....word/document.xml", "latin1"),
]);
const zipNotDocx = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from("....xl/workbook.xml", "latin1"),
]);

describe("detección por magic bytes", () => {
  it("reconoce el IFC (STEP) por su contenido, no por la extensión", () => {
    assert.equal(detectFileKind(Buffer.from("ISO-10303-21;\nHEADER;\n", "latin1")), "ifc");
    assert.equal(detectFileKind(Buffer.from("\xEF\xBB\xBFISO-10303-21;\n", "latin1")), "ifc");
    assert.equal(detectFileKind(Buffer.from("ISO-9001 calidad", "latin1")), null);
  });

  it("reconoce los seis tipos permitidos", () => {
    assert.equal(detectFileKind(tinyPdf()), "pdf");
    assert.equal(detectFileKind(PNG_BYTES), "png");
    assert.equal(detectFileKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00])), "jpg");
    assert.equal(detectFileKind(docxHead), "docx");
    assert.equal(detectFileKind(Buffer.from("AC1032\0\0\0\0", "latin1")), "dwg");
    assert.equal(
      detectFileKind(Buffer.from("  0\r\nSECTION\r\n  2\r\nHEADER\r\n", "latin1")),
      "dxf",
    );
    assert.equal(
      detectFileKind(Buffer.from("999\nComentario\n0\nSECTION\n2\nENTITIES\n", "latin1")),
      "dxf",
    );
    assert.equal(
      detectFileKind(Buffer.from("AutoCAD Binary DXF\r\n\x1a\x00rest", "latin1")),
      "dxf",
    );
  });

  it("rechaza contenido desconocido o disfrazado", () => {
    assert.equal(detectFileKind(Buffer.alloc(0)), null);
    assert.equal(detectFileKind(Buffer.from("<html><script>x</script>")), null);
    assert.equal(detectFileKind(zipNotDocx), null, "un ZIP cualquiera no es DOCX");
    assert.equal(detectFileKind(Buffer.from("MZ\x90\x00", "latin1")), null, "ejecutable");
    assert.equal(acceptedType(PNG_BYTES, "foto.pdf"), null, "la extensión debe coincidir");
    assert.equal(acceptedType(tinyPdf(), "plano"), null, "sin extensión");
    assert.deepEqual(acceptedType(Buffer.from([0xff, 0xd8, 0xff]), "FOTO.JPEG"), {
      kind: "jpg",
      mime: "image/jpeg",
    });
  });
});

describe("nombres y claves de almacenamiento", () => {
  it("sanea nombres: sin rutas, acentos, espacios ni puntos iniciales", () => {
    assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
    assert.equal(
      sanitizeFilename("C:\\temp\\Plano Eléctrico Nº 2.pdf"),
      "Plano_Electrico_No_2.pdf",
    );
    assert.equal(sanitizeFilename(".htaccess"), "htaccess");
    assert.equal(sanitizeFilename("???"), "archivo");
    const long = sanitizeFilename(`${"a".repeat(300)}.pdf`);
    assert.equal(long.length, 120);
    assert.ok(long.endsWith(".pdf"));
  });

  it("la clave sale solo de ids generados por la API", () => {
    const [p, d, v] = [randomUUID(), randomUUID(), randomUUID()];
    assert.equal(storageKey(p, d, v, "../x/../../plano.pdf"), `${p}/${d}/${v}_plano.pdf`);
  });

  it("Content-Disposition con respaldo ASCII y nombre UTF-8", () => {
    assert.equal(
      contentDisposition("attachment", 'Memoria "final".pdf'),
      `attachment; filename="Memoria_final_.pdf"; filename*=UTF-8''Memoria%20%22final%22.pdf`,
    );
  });
});

describe("cabecera Range", () => {
  it("interpreta rangos simples, abiertos y sufijos", () => {
    assert.equal(parseRange(undefined, 100), null);
    assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
    assert.deepEqual(parseRange("bytes=90-", 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange("bytes=-500", 100), { start: 0, end: 99 });
    assert.deepEqual(parseRange("bytes=50-5000", 100), { start: 50, end: 99 });
  });

  it("ignora formatos no soportados y detecta rangos imposibles", () => {
    assert.equal(parseRange("bytes=0-1,5-6", 100), null);
    assert.equal(parseRange("items=0-1", 100), null);
    assert.equal(parseRange("bytes=-", 100), null);
    assert.equal(parseRange("bytes=100-", 100), "unsatisfiable");
    assert.equal(parseRange("bytes=9-3", 100), "unsatisfiable");
    assert.equal(parseRange("bytes=-0", 100), "unsatisfiable");
    assert.equal(parseRange("bytes=0-0", 0), "unsatisfiable");
  });
});

describe("DiskStorage", () => {
  it("mueve atómicamente, lee por rangos y limpia carpetas vacías", async () => {
    const root = await tempDir();
    const disk = new DiskStorage(root);
    const key = storageKey(randomUUID(), randomUUID(), randomUUID(), "prueba.pdf");
    const temp = await disk.tempPath();
    await writeFile(temp, "0123456789");
    await disk.put(key, temp);

    assert.deepEqual(await disk.stat(key), { size: 10 });
    assert.equal(await text(disk.stream(key, { start: 2, end: 4 })), "234");
    assert.equal(await readFile(join(root, ...key.split("/")), "utf8"), "0123456789");

    await disk.remove(key);
    assert.equal(await disk.stat(key), null);
    await disk.remove(key); // idempotente
  });

  it("rechaza claves que podrían salir del almacén", async () => {
    const disk = new DiskStorage(await tempDir());
    assert.throws(() => disk.stream("../../secreto.txt"), /Clave de almacenamiento inválida/);
    await assert.rejects(disk.stat(`${randomUUID()}/../x`), /inválida/);
    await assert.rejects(disk.discardTemp(join(tmpdir(), "otro.part")), /Temporal fuera/);
  });
});
