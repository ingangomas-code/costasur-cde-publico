// /api/projects/:id/paneles y /alerta-alcance (R4.2/R4.3).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { PanelSpecStatus } from "@cde/shared";
import {
  DEMO_PROJECT,
  P,
  openHarness,
  propertyIdOf,
  registerDoc,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let project: string;

before(async () => {
  h = await openHarness();
  const created = await h.call(P.owner, "POST", "/api/projects", {
    // 0085: los paneles van sobre una villa construida, no sobre un solar.
    propertyId: await propertyIdOf(h, "DEMO-VILLA-005"),
    title: "Paneles del techo",
    projectType: "paneles_solares",
    architectEmail: "architect.demo@costasur.com",
  });
  assert.equal(created.statusCode, 201, JSON.stringify(created.body));
  project = (created.body.project as { id: string }).id;
  const { versionId } = await registerDoc(h, P.architect, project, "autorizacion", "Carta");
  const review = await h.call(P.review, "POST", `/api/projects/${project}/reviews`, {
    documentVersionId: versionId,
    stage: "autorizacion",
    decision: "aprobado",
    comment: "Conforme",
  });
  assert.equal(review.statusCode, 201, JSON.stringify(review.body));
});
after(async () => {
  await h.close();
});

const sloped = {
  roof_type: "inclinado",
  panel_count: 12,
  capacity_kwp: 6.6,
  separation_cm: 12,
  same_slope: true,
  centered: true,
  reaches_eaves: true,
  black_with_frame: true,
  rails_protrude: false,
  wiring_hidden: true,
  equipment_hidden: true,
};

describe("ficha de paneles por la API", () => {
  it("lectura: quien tramita puede editar, Electricidad solo ve", async () => {
    const url = `/api/projects/${project}/paneles`;
    const mine = (await h.call(P.architect, "GET", url)).body as unknown as PanelSpecStatus;
    assert.equal(mine.can_edit, true);
    assert.equal(mine.separation_max_cm, 10);
    const theirs = (await h.call(P.electrica, "GET", url)).body as unknown as PanelSpecStatus;
    assert.equal(theirs.can_edit, false);
  });

  it("validación, permisos y someter con avisos", async () => {
    const url = `/api/projects/${project}/paneles`;
    const put = (user: string, body: unknown) => h.call(user, "PUT", url, body);
    assert.equal((await put(P.architect, { data: { otra: 1 } })).statusCode, 400);
    assert.equal((await put(P.architect, { data: { roof_type: "curvo" } })).statusCode, 400);
    assert.equal((await put(P.electrica, { data: sloped })).statusCode, 403);
    const incomplete = await put(P.architect, { data: { roof_type: "inclinado" }, submit: true });
    assert.equal(incomplete.statusCode, 409, "faltan datos (G2)");

    const res = await put(P.architect, { data: sloped, submit: true });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const s = res.body as unknown as PanelSpecStatus;
    assert.ok(s.submitted_at);
    const separation = s.checks.find((c) => c.key === "separation_cm");
    assert.equal(separation?.result, "aviso", "12 cm > 10 cm avisa (G1)");
  });

  it("la ficha es solo de paneles solares", async () => {
    const res = await h.call(P.architect, "PUT", `/api/projects/${DEMO_PROJECT}/paneles`, {
      data: sloped,
    });
    assert.equal(res.statusCode, 409);
  });
});

describe("alerta de alcance por la API", () => {
  it("valida la nota, el rol y el tipo de trámite", async () => {
    const url = `/api/projects/${DEMO_PROJECT}/alerta-alcance`;
    assert.equal((await h.call(P.control, "POST", url, { note: "" })).statusCode, 400);
    assert.equal(
      (await h.call(P.contractor, "POST", url, { note: "Muros nuevos" })).statusCode,
      403,
    );
    assert.equal(
      (await h.call(P.control, "POST", url, { note: "Muros nuevos" })).statusCode,
      409,
      "DEMO-001 es obra nueva",
    );
  });
});
