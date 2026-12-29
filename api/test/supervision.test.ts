// /api/admin/supervision: trabajo de los departamentos (migración 0054). Sin datos de propietarios.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { SupervisionResponse } from "@cde/shared";
import { P, adminQuery, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("GET /api/admin/supervision", () => {
  it("401 sin sesión; 403 para departamentos, propietario, arquitecto y Gobernanza", async () => {
    assert.equal((await h.call(null, "GET", "/api/admin/supervision")).statusCode, 401);
    for (const user of [P.owner, P.architect, P.review, P.control, P.gobernanza]) {
      assert.equal((await h.call(user, "GET", "/api/admin/supervision")).statusCode, 403, user);
    }
  });

  it("Administración ve la carga por departamento, las personas y los trabajos atrasados", async () => {
    const res = await h.call(P.admin, "GET", "/api/admin/supervision");
    assert.equal(res.statusCode, 200);
    const s = res.body as unknown as SupervisionResponse;
    assert.ok(s.totals.pending > 0 && s.totals.overdue > 0);
    assert.equal(s.departments[0]?.slug, "arquitectura");
    const sum = s.departments.reduce((t, d) => t + d.pending, 0);
    assert.equal(sum, s.totals.pending);
    assert.ok(s.people.length > 0 && s.people[0]!.overdue >= s.people.at(-1)!.overdue);
    assert.ok(s.items[0]?.overdue, "los atrasados van primero");
    assert.ok(s.phases.some((p) => p.phase === "anteproyecto"));
  });

  it("no expone datos de propietarios", async () => {
    const res = await h.call(P.admin, "GET", "/api/admin/supervision");
    assert.equal(res.statusCode, 200);
    const text = JSON.stringify(res.body);
    const owners = await adminQuery<{ display_name: string; email: string }>(
      h,
      `select distinct pf.display_name, pf.email
         from public.properties p join public.profiles pf on pf.id = p.owner_user_id`,
    );
    assert.ok(owners.length > 100);
    const leaked = owners.filter((o) => text.includes(o.email) || text.includes(o.display_name));
    assert.deepEqual(leaked, []);
    assert.doesNotMatch(text, /owner_user_id|@propietarios\.test/);
  });
});

describe("GET /api/admin/supervision/proyectos/:id", () => {
  it("el trabajo de los departamentos sobre un expediente; 403 a departamentos; 404 si no existe", async () => {
    const list = await h.call(P.admin, "GET", "/api/admin/supervision");
    const projectId = (list.body as unknown as SupervisionResponse).items[0]!.project_id;
    const res = await h.call(P.admin, "GET", `/api/admin/supervision/proyectos/${projectId}`);
    assert.equal(res.statusCode, 200);
    const body = res.body as { pending: unknown[]; responsibles: unknown[]; project: object };
    assert.ok(body.pending.length > 0 && body.responsibles.length > 0);
    assert.doesNotMatch(JSON.stringify(body.project), /owner/);
    assert.equal(
      (await h.call(P.control, "GET", `/api/admin/supervision/proyectos/${projectId}`)).statusCode,
      403,
    );
    assert.equal(
      (
        await h.call(
          P.admin,
          "GET",
          "/api/admin/supervision/proyectos/00000000-0000-4000-8000-0000000000ff",
        )
      ).statusCode,
      404,
    );
  });
});
