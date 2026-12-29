// Espacios documentales por la API (migración 0086): estado de cada espacio, carga por espacio,
// «no aplica» y niveles añadidos. Transacción revertible: no toca la base en uso.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { DocumentSlot, ProjectSlots } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { renditionQueueIdle } from "../src/renditions/service.js";
import { as, multipartBody, P, openHarnessC, type HarnessC, tinyPdf } from "./helpers-c.js";

/** CDE-DEMO-002, ampliación en planos técnicos. */
const PROJECT = "b0000000-0000-4000-8000-000000000002";
const DWG = Buffer.from("AC1032 dibujo de prueba\n", "latin1");

let h: HarnessC;
let app: FastifyInstance;
before(async () => {
  h = await openHarnessC();
  app = h.app;
});
after(async () => {
  await renditionQueueIdle();
  await h.close();
});

function call(userId: string, method: "GET" | "POST" | "DELETE", url: string, body?: unknown) {
  return app.inject({ method, url, payload: body as object | undefined, headers: as(userId) });
}

function uploadTo(
  userId: string,
  slotKey: string,
  name: string,
  fields: Record<string, string> = {},
) {
  const content = name.endsWith(".pdf") ? tinyPdf(name) : Buffer.concat([DWG, Buffer.from(name)]);
  const body = multipartBody(fields, { name, content });
  return app.inject({
    method: "POST",
    url: `/api/projects/${PROJECT}/slot-files/${slotKey}`,
    payload: body.payload,
    headers: { ...body.headers, ...as(userId) },
  });
}

async function slots(userId: string = P.architect): Promise<ProjectSlots> {
  const res = await call(userId, "GET", `/api/projects/${PROJECT}/slots`);
  assert.equal(res.statusCode, 200, res.body);
  return res.json() as ProjectSlots;
}
const find = (state: ProjectSlots, key: string, instanceId: string | null = null) =>
  state.slots.find((s) => s.key === key && s.instance_id === instanceId) as DocumentSlot;

describe("espacios por la API", () => {
  it("devuelve cada espacio con su estado y qué falta para aprobar", async () => {
    const state = await slots();
    assert.equal(find(state, "tec_estructural_pdf").status, "aprobado");
    // [0087] El seed trae cada plano con su DXF de cruce: no falta nada por cargar.
    assert.equal(find(state, "tec_estructural_dwg").status, "para_cruce");
    assert.deepEqual(state.missing, []);
    assert.equal(
      (await call(P.contractor, "GET", `/api/projects/${PROJECT}/slots`)).statusCode,
      404,
    );
  });

  it("carga el DWG en su espacio; otro formato → 409; cada carga es la versión siguiente", async () => {
    // El espacio ya tiene el DXF del seed: la carga es su v2.
    const first = await uploadTo(P.architect, "tec_estructural_dwg", "estructural.dwg");
    assert.equal(first.statusCode, 201, first.body);
    const document = first.json().document as { id: string; slot_key: string; title: string };
    assert.equal(document.title, "Planos estructurales de la ampliación (DXF)");
    assert.equal(first.json().version.version_number, 2);

    const wrong = await uploadTo(P.architect, "tec_estructural_dwg", "estructural.pdf");
    assert.equal(wrong.statusCode, 409, wrong.body);
    assert.match(wrong.json().error, /solo admite/);

    const second = await uploadTo(P.architect, "tec_estructural_dwg", "estructural-v2.dwg");
    assert.equal(second.statusCode, 201, second.body);
    assert.equal(second.json().document.id, document.id);
    assert.equal(second.json().version.version_number, 3);
    assert.equal(find(await slots(), "tec_estructural_dwg").status, "para_cruce");
  });

  it("«no aplica» lo marca quien tramita; el propietario no (403)", async () => {
    const url = `/api/projects/${PROJECT}/slots/planos_tecnicos/climatizacion/no-aplica`;
    const undoUrl = `/api/projects/${PROJECT}/slots/planos_tecnicos/climatizacion/aplica`;
    // El seed la trae marcada: primero se deshace.
    assert.equal((await call(P.architect, "POST", undoUrl, {})).statusCode, 200);
    assert.equal(find(await slots(), "tec_climatizacion_pdf").status, "falta");
    assert.equal((await call(P.owner, "POST", url, { reason: "Sin aire" })).statusCode, 403);
    const res = await call(P.architect, "POST", url, {
      reason: "La ampliación no lleva climatización",
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(find(await slots(), "tec_climatizacion_pdf").status, "no_aplica");

    const undo = await call(P.architect, "POST", undoUrl, {});
    assert.equal(undo.statusCode, 200, undo.body);
    assert.equal(find(await slots(), "tec_climatizacion_pdf").status, "falta");
  });

  it("«Añadir otro nivel» y cargar en él; con archivos no se quita (409)", async () => {
    const added = await call(
      P.architect,
      "POST",
      `/api/projects/${PROJECT}/slots/planos_tecnicos/niveles`,
      {
        label: "Azotea",
      },
    );
    assert.equal(added.statusCode, 201, added.body);
    const level = added.json().level as { id: string };

    const upload = await uploadTo(P.architect, "tec_planta_extra_pdf", "azotea.pdf", {
      instanceId: level.id,
    });
    assert.equal(upload.statusCode, 201, upload.body);
    assert.equal(find(await slots(), "tec_planta_extra_pdf", level.id).status, "en_revision");

    assert.equal(
      (await call(P.architect, "POST", `/api/slot-levels/${level.id}/quitar`, {})).statusCode,
      409,
    );
  });
});
