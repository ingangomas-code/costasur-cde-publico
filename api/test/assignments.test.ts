// Encargos y carta de autorización generada en el CDE (migración 0085).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AssignmentStatus, PendingAssignment } from "@cde/shared";
import { P, openHarness, propertyIdOf, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("encargos por la API", () => {
  it("un solar no admite remodelación (409)", async () => {
    const res = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: await propertyIdOf(h, "DEMO-LOTE-008"),
      title: "Remodelar el solar",
      projectType: "remodelacion",
      architectEmail: "architect.demo@costasur.com",
    });
    assert.equal(res.statusCode, 409);
    assert.match(String(res.body.error), /solar sin construir/);
  });

  it("el propietario abre con el contratista; el contratista ve el encargo, la carta y lo acepta", async () => {
    const created = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: await propertyIdOf(h, "DEMO-LOTE-008"),
      title: "Casa en el solar",
      projectType: "obra_nueva",
      architectEmail: "contractor.demo@costasur.com",
    });
    assert.equal(created.statusCode, 201, JSON.stringify(created.body));
    const id = (created.body.project as { id: string }).id;

    const owner = (await h.call(P.owner, "GET", `/api/projects/${id}/encargo`))
      .body as unknown as AssignmentStatus;
    assert.equal(owner.status, "pendiente");
    assert.equal(owner.professional_role, "contratista");

    const items = (await h.call(P.contractor, "GET", "/api/encargos")).body
      .items as PendingAssignment[];
    assert.ok(items.some((item) => item.project_id === id));

    const pdf = await h.app.inject({
      method: "GET",
      url: `/api/projects/${id}/autorizacion/carta.pdf`,
      headers: { "x-cde-user": P.contractor },
    });
    assert.equal(pdf.statusCode, 200);
    assert.match(String(pdf.headers["content-type"]), /application\/pdf/);
    assert.ok(pdf.body.startsWith("%PDF"));

    assert.equal(
      (await h.call(P.architect, "POST", `/api/projects/${id}/encargo/aceptar`, {})).statusCode,
      404,
    );
    const accepted = await h.call(P.contractor, "POST", `/api/projects/${id}/encargo/aceptar`, {
      license: "CODIA-123",
    });
    assert.equal(accepted.statusCode, 200);
    assert.equal((accepted.body.project as { phase: string }).phase, "anteproyecto");
  });
});
