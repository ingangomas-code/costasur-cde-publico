// Documentación de Costasur en el visor (0090): documentos emitidos por Costasur y avisos al
// usuario sobre el expediente. Transacción revertible: no toca la base en uso.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { CorrespondenceResponse } from "@cde/shared";
import type { FastifyInstance } from "fastify";
import { as, DEMO_PROJECT, openHarnessC, P, type HarnessC } from "./helpers-c.js";

/** CDE-DEMO-002, ampliación en planos técnicos. */
const PLANS = "b0000000-0000-4000-8000-000000000002";

let h: HarnessC;
let app: FastifyInstance;
before(async () => {
  h = await openHarnessC();
  app = h.app;
});
after(async () => {
  await h.close();
});

async function correspondence(userId: string, projectId: string) {
  return app.inject({
    method: "GET",
    url: `/api/projects/${projectId}/correspondence`,
    headers: as(userId),
  });
}

async function ok(userId: string, projectId: string): Promise<CorrespondenceResponse> {
  const res = await correspondence(userId, projectId);
  assert.equal(res.statusCode, 200, res.body);
  return res.json() as CorrespondenceResponse;
}

describe("documentación de Costasur", () => {
  it("trae lo que emitió Costasur, con el área, y no lo que cargó quien tramita", async () => {
    const data = await ok(P.architect, PLANS);
    const letter = data.documents.find((d) => d.category === "carta_directorio");
    assert.ok(letter, "la carta del Directorio");
    assert.equal(letter.issuer, "Administración General");
    assert.ok(letter.current_version, "con su versión vigente");
    assert.equal("storage_path" in letter.current_version, false);
    assert.equal(
      data.documents.some((d) => d.category === "arquitectonico" || d.category === "autorizacion"),
      false,
    );
  });

  it("solo los avisos propios del expediente, sin las tareas de revisión", async () => {
    const data = await ok(P.review, PLANS);
    assert.ok(data.messages.length > 0);
    assert.equal(
      data.messages.some((m) => m.notification_type === "document_submitted"),
      false,
    );
    assert.ok(data.messages.every((m) => m.project_id === PLANS));
    const own = await h.query<{ id: string }>(
      P.review,
      "select id from public.notifications where user_id = $1",
      [P.review],
    );
    const ids = new Set(own.map((row) => row.id));
    assert.ok(data.messages.every((m) => ids.has(m.id)));
  });

  it("el propietario ve solo lo que Costasur le hizo visible", async () => {
    const data = await ok(P.owner, DEMO_PROJECT);
    assert.ok(data.documents.some((d) => d.category === "licencia"));
    // El informe de inspección es interno (visible_to_owner = false).
    assert.equal(
      data.documents.some((d) => d.category === "inspeccion"),
      false,
    );
    assert.ok(data.documents.every((d) => d.visible_to_owner));
    const control = await ok(P.control, DEMO_PROJECT);
    assert.ok(control.documents.some((d) => d.category === "inspeccion"));
  });

  it("[0091] los formularios del expediente van aparte, firmados por papel", async () => {
    const data = await ok(P.architect, PLANS);
    const form = data.forms.find((d) => d.category === "formulario_entrega");
    assert.ok(form, "el Formulario de Entrega 01.01");
    assert.ok(["Arquitecto", "Propietario"].includes(form.issuer), form.issuer);
    assert.equal(
      data.forms.some((d) => d.category === "carta_directorio"),
      false,
      "las cartas de Costasur no son formularios",
    );
    assert.ok(data.forms.every((d) => d.category !== "arquitectonico"));
  });

  it("[0091] el contratista de la obra ve la carta del Directorio publicada", async () => {
    const data = await ok(P.contractor, DEMO_PROJECT);
    const owner = await ok(P.owner, DEMO_PROJECT);
    for (const letter of owner.documents.filter(
      (d) => d.current_version?.cde_state === "published",
    )) {
      assert.ok(
        data.documents.some((d) => d.id === letter.id),
        `el contratista también ve «${letter.title}»`,
      );
    }
  });

  it("[ADR 0021] el resto de lo que cada uno ve va en «Otros documentos»", async () => {
    const owner = await ok(P.owner, DEMO_PROJECT);
    assert.ok(
      owner.others.some((d) => d.title.startsWith("Reporte de avance")),
      "el propietario sigue viendo el reporte de avance que le es visible",
    );
    for (const d of owner.others) {
      assert.equal(d.visible_to_owner, true, d.title);
      assert.equal(
        (d as { slot_key?: string | null }).slot_key ?? null,
        null,
        "fuera de los espacios",
      );
      assert.notEqual(d.category, "inspeccion");
    }
    assert.equal(
      owner.others.some((d) => d.title.startsWith("Formulario de inicio de obra")),
      false,
      "lo que no le es visible no aparece",
    );
  });

  it("404 para quien no participa en el expediente", async () => {
    const res = await correspondence(P.contractor, PLANS);
    assert.equal(res.statusCode, 404, res.body);
  });
});
