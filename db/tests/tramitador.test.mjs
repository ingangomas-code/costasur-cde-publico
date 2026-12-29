// R1.4 / R1.5 · Tramitador (quien somete) y versión de la normativa (migración 0053).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openTx, registerDoc, releaseTestProjects } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

/** Expediente de obra nueva del propietario demo, ya autorizado (fase anteproyecto). */
async function inAnteproyecto() {
  await releaseTestProjects(tx);
  const lot = await tx.one(
    P.owner,
    "select id from public.properties where property_code = 'DEMO-LOTE-006'",
  );
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, 'Casa F-27', 'obra_nueva', 'architect.demo@costasur.com')",
    [lot.id],
  );
  const { versionId } = await registerDoc(tx, P.architect, project.id, "autorizacion", "Carta");
  await tx.as(
    P.review,
    "select app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
    [project.id, versionId],
  );
  return project;
}

const submitters = async (projectId) =>
  (
    await tx.as(
      P.admin,
      `select pm.membership_role from public.project_members pm
        where pm.project_id = $1 and pm.can_submit order by 1`,
      [projectId],
    )
  ).rows.map((r) => r.membership_role);

describe("tramitador", () => {
  it("por defecto tramita el arquitecto del expediente", async () => {
    const project = await inAnteproyecto();
    assert.deepEqual(await submitters(project.id), ["arquitecto"]);
  });

  it("el propietario puede tramitar él mismo; el arquitecto deja de poder subir el paquete", async () => {
    const project = await inAnteproyecto();
    await tx.as(P.owner, "select app.set_project_submitters($1, $2::uuid[])", [
      project.id,
      [P.owner],
    ]);
    assert.deepEqual(await submitters(project.id), ["propietario"]);
    const can = async (user) =>
      (
        await tx.one(user, "select app.can_upload_category($1, 'formulario_entrega') as ok", [
          project.id,
        ])
      ).ok;
    assert.equal(await can(P.owner), true);
    assert.equal(await can(P.architect), false);
    await registerDoc(tx, P.owner, project.id, "formulario_entrega", "Formulario 01.01");
  });

  it("dos tramitadores a la vez: arquitecto y propietario", async () => {
    const project = await inAnteproyecto();
    await tx.as(P.owner, "select app.set_project_submitters($1, $2::uuid[])", [
      project.id,
      [P.architect, P.owner],
    ]);
    assert.deepEqual(await submitters(project.id), ["arquitecto", "propietario"]);
  });

  it("solo el propietario designa; máximo dos; deben ser miembros con rol válido", async () => {
    const project = await inAnteproyecto();
    const call = "select app.set_project_submitters($1, $2::uuid[])";
    await tx.expectError(P.architect, call, [project.id, [P.architect]], "42501");
    await tx.expectError(P.owner, call, [project.id, []], "22023");
    await tx.expectError(
      P.owner,
      call,
      [project.id, [P.owner, P.architect, P.contractor]],
      "22023",
    );
    await tx.expectError(P.owner, call, [project.id, [P.contractor]], "CDE01");
  });

  it("queda en el historial del expediente", async () => {
    const project = await inAnteproyecto();
    await tx.as(P.owner, "select app.set_project_submitters($1, $2::uuid[])", [
      project.id,
      [P.owner],
    ]);
    const event = await tx.one(
      P.admin,
      "select count(*)::int as n from public.workflow_events where project_id = $1 and event_type = 'submitters_set'",
      [project.id],
    );
    assert.equal(event.n, 1);
  });
});

describe("versión de la normativa del expediente", () => {
  it("un expediente nuevo guarda el Manual que prevalece", async () => {
    const project = await inAnteproyecto();
    assert.equal(project.norm_version, "CSD-PLD-POL-01.02 VR.4");
  });

  it("los expedientes demo también quedaron marcados", async () => {
    const row = await tx.one(
      P.admin,
      "select count(*)::int as n from public.projects where norm_version is null",
    );
    assert.equal(row.n, 0);
  });
});
