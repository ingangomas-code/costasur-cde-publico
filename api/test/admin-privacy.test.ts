// Administración General nunca ve datos personales de propietarios (0072, pruebas manuales B).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;
before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

type Member = {
  user_id: string;
  display_name: string;
  email: string | null;
  membership_role: string;
};
type User = { id: string; email: string; phone: string | null };

describe("privacidad del propietario frente a Administración General", () => {
  it("en el expediente, Administración ve «Propietario» sin nombre ni correo; Control sí lo ve", async () => {
    const members = async (user: string) =>
      (
        (await h.call(user, "GET", `/api/projects/${DEMO_PROJECT}`)).body.project as {
          members: Member[];
        }
      ).members;
    const owner = (await members(P.admin)).find((m) => m.membership_role === "propietario")!;
    assert.equal(owner.display_name, "Propietario");
    assert.equal(owner.email, null);
    const architect = (await members(P.admin)).find((m) => m.membership_role === "arquitecto")!;
    assert.ok(architect.email, "los profesionales no se ocultan");
    const seen = (await members(P.control)).find((m) => m.membership_role === "propietario")!;
    assert.ok(seen.email);
  });

  it("la lista de usuarios de Administración no incluye propietarios; la de Gobernanza sí", async () => {
    const list = async (user: string) =>
      ((await h.call(user, "GET", "/api/governance/users?limit=100")).body.users as User[]) ?? [];
    const adminList = await list(P.admin);
    assert.ok(adminList.length > 0);
    assert.ok(!adminList.some((u) => u.id === P.owner), "el propietario demo no aparece");
    assert.ok(!adminList.some((u) => u.email.endsWith("@propietarios.test")));
    const search = async (user: string) =>
      ((await h.call(user, "GET", "/api/governance/users?q=Propietario%20Demo")).body
        .users as User[]) ?? [];
    assert.ok((await search(P.gobernanza)).some((u) => u.id === P.owner));
    assert.ok(!(await search(P.admin)).some((u) => u.id === P.owner), "ni buscándolo");

    assert.equal(
      (await h.call(P.admin, "GET", `/api/governance/users/${P.owner}`)).statusCode,
      404,
    );
    assert.equal(
      (await h.call(P.admin, "PATCH", `/api/governance/users/${P.owner}`, { status: "suspended" }))
        .statusCode,
      404,
      "Administración no gestiona cuentas de propietarios",
    );
    assert.equal(
      (await h.call(P.gobernanza, "GET", `/api/governance/users/${P.owner}`)).statusCode,
      200,
    );
  });
});
