// Visor de planos DWG y modelos IFC (ADR 0014): la conversión al subir, su estado y los
// archivos para el visor. Conversores falsos: ninguna prueba ejecuta LibreDWG ni IfcOpenShell.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { as, multipartBody, openHarnessC, P, type HarnessC } from "./helpers-c.js";

type Service = typeof import("../src/renditions/service.js");
type Convert = typeof import("../src/renditions/convert.js");

let h: HarnessC;
let app: FastifyInstance;
let service: Service;
let convert: Convert;
const DEMO_002 = "b0000000-0000-4000-8000-000000000002";

const DWG = Buffer.concat([Buffer.from("AC1032", "latin1"), Buffer.alloc(256, 1)]);
const IFC = Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n");
const DXF = "0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n";

before(async () => {
  h = await openHarnessC();
  app = h.app;
  service = await import("../src/renditions/service.js");
  convert = await import("../src/renditions/convert.js");
});
after(async () => {
  service.setConvertersForTests(null);
  await h.close();
});

async function upload(category: string, name: string, content: Buffer) {
  const body = multipartBody(
    { category, title: `Prueba ${name}`, submit: "false" },
    { name, content },
  );
  const res = await app.inject({
    method: "POST",
    url: `/api/projects/${DEMO_002}/documents`,
    payload: body.payload,
    headers: { ...body.headers, ...as(P.architect) },
  });
  assert.equal(res.statusCode, 201, res.body);
  await service.renditionQueueIdle();
  return (res.json() as { version: { id: string; mime_type: string } }).version;
}

const get = (user: string, url: string) => app.inject({ method: "GET", url, headers: as(user) });

describe("visor de planos y modelos (ADR 0014)", () => {
  it("un DWG se convierte a DXF al subirlo; el visor lo lee; el original queda intacto", async () => {
    service.setConvertersForTests({
      dwgToDxf: async (_input, output) => {
        await writeFile(output, DXF);
        return { meta: { converter: "falso" } };
      },
      ifcToModel: async () => ({ meta: {} }),
    });
    const version = await upload("arquitectonico", "planta.dwg", DWG);
    assert.equal(version.mime_type, "image/vnd.dwg");

    const state = await get(P.architect, `/api/document-versions/${version.id}/renditions`);
    assert.equal(state.statusCode, 200);
    const body = state.json() as {
      convertible: boolean;
      renditions: { kind: string; status: string }[];
    };
    assert.equal(body.convertible, true);
    assert.deepEqual(
      body.renditions.map((r) => [r.kind, r.status]),
      [["dxf", "listo"]],
    );

    const file = await get(P.architect, `/api/document-versions/${version.id}/renditions/dxf`);
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers["content-type"], "image/vnd.dxf");
    assert.equal(file.body, DXF);
    const original = await get(P.architect, `/api/document-versions/${version.id}/file`);
    assert.equal(original.rawPayload.subarray(0, 6).toString("latin1"), "AC1032");
  });

  it("un IFC da el modelo 3D y los datos de sus elementos", async () => {
    service.setConvertersForTests({
      dwgToDxf: async () => ({ meta: {} }),
      ifcToModel: async (_input, glb, data) => {
        await writeFile(glb, Buffer.from("glTF"));
        await writeFile(data, JSON.stringify({ schema: "IFC4", storeys: [], elements: {} }));
        return { meta: { elements: 0 } };
      },
    });
    const version = await upload("modelo_bim", "modelo.ifc", IFC);
    assert.equal(version.mime_type, "application/x-step");
    const state = (
      await get(P.architect, `/api/document-versions/${version.id}/renditions`)
    ).json() as { renditions: { kind: string; status: string }[] };
    assert.deepEqual(state.renditions.map((r) => `${r.kind}:${r.status}`).sort(), [
      "bim:listo",
      "glb:listo",
    ]);
    const data = await get(P.architect, `/api/document-versions/${version.id}/renditions/bim`);
    assert.equal(data.headers["content-type"], "application/json");
  });

  it("sin la herramienta en el servidor queda «no disponible» y no se puede pedir el derivado", async () => {
    service.setConvertersForTests({
      dwgToDxf: async () => {
        throw new convert.ConverterUnavailable(
          "El servidor no tiene instalado el conversor de DWG",
        );
      },
      ifcToModel: async () => ({ meta: {} }),
    });
    const version = await upload("arquitectonico", "otra.dwg", DWG);
    const state = (
      await get(P.architect, `/api/document-versions/${version.id}/renditions`)
    ).json() as { renditions: { status: string; error: string }[] };
    assert.equal(state.renditions[0]!.status, "no_disponible");
    assert.match(state.renditions[0]!.error, /conversor de DWG/);
    const file = await get(P.architect, `/api/document-versions/${version.id}/renditions/dxf`);
    assert.equal(file.statusCode, 404);
  });

  it("quien no puede leer la versión no ve su conversión (borrador del arquitecto)", async () => {
    service.setConvertersForTests({
      dwgToDxf: async (_input, output) => {
        await writeFile(output, DXF);
        return { meta: {} };
      },
      ifcToModel: async () => ({ meta: {} }),
    });
    const version = await upload("arquitectonico", "privado.dwg", DWG);
    assert.equal(
      (await get(P.owner, `/api/document-versions/${version.id}/renditions`)).statusCode,
      404,
    );
    assert.equal(
      (await get(P.owner, `/api/document-versions/${version.id}/renditions/dxf`)).statusCode,
      404,
    );
  });

  it("un PDF no necesita conversión", async () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
    const version = await upload("arquitectonico", "plano.pdf", pdf);
    const state = (
      await get(P.architect, `/api/document-versions/${version.id}/renditions`)
    ).json() as {
      convertible: boolean;
    };
    assert.equal(state.convertible, false);
  });
});
