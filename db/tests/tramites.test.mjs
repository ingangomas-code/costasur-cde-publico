// R1.3 / R1.6 · Tipos de trámite, vía de trámite y categorías documentales (migración 0052).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, freeOwnerLot, openTx, registerDoc, releaseTestProjects } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

/** Abre un trámite del tipo dado y aprueba la autorización del propietario. */
async function authorizedProject(type) {
  const lot = { id: await freeOwnerLot(tx, type) };
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, $2, $3, 'architect.demo@costasur.com')",
    [lot.id, `Trámite de ${type}`, type],
  );
  // register_document deja la versión sometida (compartida), lista para revisión.
  const { versionId } = await registerDoc(tx, P.architect, project.id, "autorizacion", "Carta");
  return tx.one(
    P.review,
    "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
    [project.id, versionId],
  );
}

describe("tipos de trámite y vía", () => {
  it("la vía se deriva del tipo y no existe «obra menor»", async () => {
    const tracks = {};
    for (const type of [
      "obra_nueva",
      "remodelacion",
      "anexo",
      "paneles_solares",
      "mantenimiento",
    ]) {
      // 0085: en el solar solo obra nueva o limpieza; el resto, sobre la villa del propietario.
      const lot = { id: await freeOwnerLot(tx, type) };
      const p = await tx.one(
        P.owner,
        "select procedure_track from app.create_project($1, null, 'Prueba', $2, 'architect.demo@costasur.com')",
        [lot.id, type],
      );
      tracks[type] = p.procedure_track;
      // Un expediente abierto por propiedad (0084): se desiste antes de abrir el siguiente.
      await releaseTestProjects(tx);
    }
    assert.deepEqual(tracks, {
      obra_nueva: "mayor",
      remodelacion: "mayor",
      anexo: "mayor",
      paneles_solares: "paneles",
      mantenimiento: "registro",
    });
    const lot = { id: await freeOwnerLot(tx) };
    await tx.expectError(
      P.owner,
      "select app.create_project($1, null, 'Prueba', 'obra_menor', 'architect.demo@costasur.com')",
      [lot.id],
      "23514",
    );
  });

  it("tras la autorización: mayor → anteproyecto, paneles → planos técnicos, registro → inicio de obra", async () => {
    assert.equal((await authorizedProject("obra_nueva")).phase, "anteproyecto");
    assert.equal((await authorizedProject("paneles_solares")).phase, "planos_tecnicos");
    const maintenance = await authorizedProject("mantenimiento");
    assert.equal(maintenance.phase, "inicio_obra");
    assert.equal(maintenance.operational_status, "aprobado");
  });

  it("paneles exige contrato de energía y plano eléctrico para cerrar planos técnicos", async () => {
    const project = await authorizedProject("paneles_solares");
    const { rows } = await tx.as(P.review, "select app.stage_missing($1) as missing", [project.id]);
    const missing = rows[0].missing.join(" | ");
    // [0087] Lo que falta sale de los espacios: el PDF que se sella y el DWG para cruce.
    assert.match(missing, /Falta el PDF de Contrato de energía/);
    assert.match(missing, /Falta el PDF de Eléctrico/);
    assert.match(missing, /Falta el DWG de Eléctrico/);
    assert.doesNotMatch(missing, /Planta 1er nivel/);
  });
});

describe("categorías del Formulario de Entrega en anteproyecto", () => {
  it("el anteproyecto exige formulario de entrega y cálculo de áreas", async () => {
    const project = await authorizedProject("obra_nueva");
    const { rows } = await tx.as(P.review, "select app.stage_missing($1) as missing", [project.id]);
    const missing = rows[0].missing.join(" | ");
    assert.match(missing, /Falta el PDF de Formulario de Entrega/);
    assert.match(missing, /Falta el PDF de Cálculo de áreas/);
    assert.match(missing, /Falta el DWG de Cálculo de áreas/);
  });

  it("[0087] el anteproyecto completo en un solo PDF ya no cubre las demás hojas", async () => {
    const project = await authorizedProject("obra_nueva");
    const { versionId } = await registerDoc(
      tx,
      P.architect,
      project.id,
      "anteproyecto",
      "Completo",
    );
    const after = await tx.one(
      P.review,
      "select * from app.submit_workflow_review($1, $2, 'anteproyecto', 'aprobado', 'ok')",
      [project.id, versionId],
    );
    // Cada hoja va en su espacio: aprobado el PDF completo, la etapa sigue pidiendo las hojas.
    assert.equal(after.phase, "anteproyecto");
    const { rows } = await tx.as(P.review, "select app.stage_missing($1) as missing", [project.id]);
    const missing = rows[0].missing.join(" | ");
    assert.match(missing, /Falta el PDF de Formulario de Entrega/);
    assert.match(missing, /Falta el PDF de Cálculo de áreas/);
  });

  it("el arquitecto sube las hojas nuevas y paisajismo opcional; paisajismo no frena la etapa", async () => {
    const project = await authorizedProject("obra_nueva");
    for (const category of [
      "formulario_entrega",
      "calculo_areas",
      "planta_techos",
      "perspectivas",
    ]) {
      const { versionId } = await registerDoc(tx, P.architect, project.id, category, category);
      assert.ok(versionId);
    }
    await registerDoc(tx, P.architect, project.id, "paisajismo", "Paisajismo");
    const { rows } = await tx.as(P.review, "select app.stage_missing($1) as missing", [project.id]);
    assert.doesNotMatch(rows[0].missing.join(" | "), /Paisajismo/);
  });

  it("la carta del Directorio solo la sube Administración", async () => {
    const project = await authorizedProject("obra_nueva");
    const check = (user) =>
      tx.one(user, "select app.can_upload_category($1, 'carta_directorio') as ok", [project.id]);
    assert.equal((await check(P.architect)).ok, false);
    assert.equal((await check(P.review)).ok, false);
    assert.equal((await check(P.admin)).ok, true);
  });
});
