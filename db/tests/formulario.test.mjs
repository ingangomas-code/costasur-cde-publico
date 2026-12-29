// R2.2 · Formulario de Entrega digital y takeoff capa 1 (migración 0058).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openTx, releaseTestProjects } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

// Caso ficticio «Los Limones F-27» (fixtures/costasur/README.md): solar de 1 850 m² en un
// sector T1 (2 niveles, 10 m, NPT 5 m, retiros 6 / 6 / 5 m).
export const F27 = {
  area_solar_m2: 1850,
  huella_m2: 520,
  construccion_total_m2: 885,
  area_verde_m2: 970,
  rodamiento_m2: 360,
  niveles: 2,
  altura_cumbrera_m: 9.2,
  npt_m: 0.8,
  retiro_frontal_m: 6,
  retiro_posterior_m: 6,
  retiro_lateral_izq_m: 5,
  retiro_lateral_der_m: 5,
  techo_plano_pct: 12,
  pendiente_principal_grados: 25,
  pendiente_secundaria_grados: 18,
  dormitorios: 4,
  estacionamientos: 4,
  estacionamientos_techados: 2,
};

const TAKEOFF = "select * from app.delivery_form_takeoff($1, $2::jsonb)";

/** Trámite en anteproyecto sobre DEMO-LOTE-006, pasado al sector Los Limones. */
async function projectInLimones() {
  await releaseTestProjects(tx);
  const lot = await tx.one(
    P.owner,
    "select id from public.properties where property_code = 'DEMO-LOTE-006'",
  );
  await tx.as(P.admin, "select app.set_property_terrain($1, $2::jsonb)", [
    lot.id,
    { sector_id: "los-limones" },
  ]);
  const project = await tx.one(
    P.owner,
    "select * from app.create_project($1, null, 'F-27 digital', 'obra_nueva', 'architect.demo@costasur.com')",
    [lot.id],
  );
  await tx.as(P.owner, "select app.confirm_owner_authorization($1, $2, null, 'todo', null)", [
    project.id,
    P.architect,
  ]);
  return project;
}

const byRule = (rows) => Object.fromEntries(rows.map((r) => [r.rule, r]));

const OWNER_SAVE = "select * from app.save_delivery_form_owner($1, $2, $3, $4, $5, $6)";
// Propietaria ficticia del caso F-27 (dominios .test, teléfonos 555, cédula 000-…).
const OWNER_DATA = [
  "Laura Isabel",
  "Méndez Ortiz",
  "809-555-0142",
  "laura.mendez@ejemplo.test",
  "000-1234567-1",
];

describe("takeoff capa 1", () => {
  it("F-27 completo: todo cumple salvo la construcción total (aviso, 47,8 % > 45 %)", async () => {
    const project = await projectInLimones();
    const { rows } = await tx.as(P.architect, TAKEOFF, [project.id, F27]);
    const r = byRule(rows);
    assert.equal(r.construccion_max.result, "aviso");
    assert.equal(Number(r.construccion_max.value), 47.8);
    assert.equal(Number(r.construccion_max.limit_value), 45);
    assert.equal(Number(r.ocupacion.value), 28.1);
    const notOk = rows.filter((x) => x.result !== "cumple").map((x) => x.rule);
    assert.deepEqual(notOk, ["construccion_max"]);
    // Los límites salen de kb: sector T1 de Los Limones.
    assert.equal(Number(r.altura.limit_value), 10);
    assert.equal(Number(r.retiro_frontal.limit_value), 6);
    assert.equal(Number(r.retiro_lateral_izq.limit_value), 5);
  });

  it("datos que faltan salen como falta_dato; fuera de norma, como aviso", async () => {
    const project = await projectInLimones();
    const { rows } = await tx.as(P.architect, TAKEOFF, [
      project.id,
      {
        ...F27,
        altura_cumbrera_m: 11,
        retiro_frontal_m: 4,
        estacionamientos_techados: 1,
        npt_m: null,
      },
    ]);
    const r = byRule(rows);
    assert.equal(r.altura.result, "aviso");
    assert.equal(r.retiro_frontal.result, "aviso");
    assert.equal(r.estacionamientos_techados.result, "aviso");
    assert.equal(r.npt.result, "falta_dato");
  });

  it("techo todo plano: la pendiente no aplica", async () => {
    const project = await projectInLimones();
    const { rows } = await tx.as(P.architect, TAKEOFF, [
      project.id,
      { ...F27, techo_plano_pct: 100, pendiente_principal_grados: null },
    ]);
    const r = byRule(rows);
    assert.equal(r.pendiente_principal.result, "cumple");
    assert.equal(r.techo_plano.result, "aviso", "100 % plano supera el 15 % del sector");
  });

  it("dos solares unidos cambian los límites de densidad (kb.multi_lot_rules)", async () => {
    const project = await projectInLimones();
    const one = byRule((await tx.as(P.architect, TAKEOFF, [project.id, F27])).rows);
    const two = byRule(
      (await tx.as(P.architect, TAKEOFF, [project.id, { ...F27, solares: 2 }])).rows,
    );
    assert.notEqual(Number(one.ocupacion.limit_value), Number(two.ocupacion.limit_value));
  });
});

describe("guardar y someter (G1 avisa, G2 bloquea)", () => {
  it("F-27 incompleto no se somete; completo, sí, con su aviso en la foto del takeoff", async () => {
    const project = await projectInLimones();
    const partial = { ...F27 };
    delete partial.npt_m;
    delete partial.dormitorios;
    await tx.as(P.architect, "select app.save_delivery_form($1, $2::jsonb)", [project.id, partial]);
    await tx.expectError(P.architect, "select app.submit_delivery_form($1)", [project.id], "CDE01");

    // Se completa por partes: lo guardado antes se conserva.
    await tx.as(P.architect, "select app.save_delivery_form($1, $2::jsonb)", [
      project.id,
      { npt_m: 0.8, dormitorios: 4 },
    ]);
    // Sin los datos del propietario (§2) tampoco se somete.
    await tx.expectError(P.architect, "select app.submit_delivery_form($1)", [project.id], "CDE01");
    await tx.as(P.owner, OWNER_SAVE, [project.id, ...OWNER_DATA]);
    const submitted = await tx.one(P.architect, "select * from app.submit_delivery_form($1)", [
      project.id,
    ]);
    assert.ok(submitted.submitted_at);
    const warnings = submitted.takeoff.filter((t) => t.result === "aviso").map((t) => t.rule);
    assert.deepEqual(warnings, ["construccion_max"]);

    // Cambiar algo después de someter obliga a someter de nuevo.
    const changed = await tx.one(
      P.architect,
      "select * from app.save_delivery_form($1, $2::jsonb)",
      [project.id, { huella_m2: 500 }],
    );
    assert.equal(changed.submitted_at, null);
    assert.equal(Number(changed.data.huella_m2), 500);
    assert.equal(Number(changed.data.area_solar_m2), 1850);
  });

  it("valida campos y quién llena: ni campos desconocidos ni negativos; el contratista ajeno no", async () => {
    const project = await projectInLimones();
    const save = "select app.save_delivery_form($1, $2::jsonb)";
    await tx.expectError(P.architect, save, [project.id, { otro: 1 }], "22023");
    await tx.expectError(P.architect, save, [project.id, { huella_m2: -3 }], "22023");
    await tx.expectError(P.architect, save, [project.id, { huella_m2: "500" }], "22023");
    await tx.expectError(P.architect, save, [project.id, { solares: 7 }], "22023");
    await tx.expectError(P.contractor, save, [project.id, { huella_m2: 1 }], "CDE04");
    await tx.expectError(P.review, save, [project.id, { huella_m2: 1 }], "42501");
    // El propietario también puede llenar el formulario.
    await tx.as(P.owner, save, [project.id, { huella_m2: 520 }]);
  });
});

describe("datos del propietario (§2): privacidad", () => {
  it("solo el propietario los guarda; validan contacto y formato", async () => {
    const project = await projectInLimones();
    await tx.expectError(P.architect, OWNER_SAVE, [project.id, ...OWNER_DATA], "42501");
    await tx.expectError(
      P.owner,
      OWNER_SAVE,
      [project.id, "Laura", "Méndez", null, null, null],
      "22023",
    );
    await tx.expectError(
      P.owner,
      OWNER_SAVE,
      [project.id, "Laura", "Méndez", null, "no-es-correo", null],
      "22023",
    );
    const row = await tx.one(P.owner, OWNER_SAVE, [project.id, ...OWNER_DATA]);
    assert.equal(row.correo, "laura.mendez@ejemplo.test");
  });

  it("los ven el propietario, quien tramita y Revisión Técnica; Administración y Gobernanza no", async () => {
    const project = await projectInLimones();
    await tx.as(P.owner, OWNER_SAVE, [project.id, ...OWNER_DATA]);
    const seen = async (user) =>
      (
        await tx.as(
          user,
          "select count(*)::int as n from public.delivery_form_owners where project_id = $1",
          [project.id],
        )
      ).rows[0].n;
    assert.equal(await seen(P.owner), 1);
    assert.equal(await seen(P.architect), 1);
    assert.equal(await seen(P.review), 1);
    assert.equal(await seen(P.admin), 0, "Administración General no ve datos de propietarios");
    assert.equal(await seen(P.gobernanza), 0);
    assert.equal(await seen(P.contractor), 0);
  });
});
