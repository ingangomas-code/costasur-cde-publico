// Espacios documentales (0086): cada documento esperado tiene su espacio; el PDF se revisa y se
// sella, y el DWG es solo para verificación y cruce.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { P, openTx } from "./works.helpers.mjs";

/** CDE-DEMO-002 (ampliación en planos técnicos): el Arquitecto Demo es quien tramita. */
const PROJECT = "b0000000-0000-4000-8000-000000000002";
const SLOTS = "select app.project_slots($1) as s";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const sha = () => randomBytes(32).toString("hex");
const mime = (filename) => (filename.endsWith(".pdf") ? "application/pdf" : "image/vnd.dwg");

/** Carga por espacio, como la API: app.slot_target y luego registro o versión nueva. */
async function uploadSlot(userId, slotKey, filename, instanceId = null) {
  const target = (
    await tx.one(userId, "select app.slot_target($1, $2, $3) as t", [PROJECT, slotKey, instanceId])
  ).t;
  const versionId = randomUUID();
  if (target.document_id) {
    await tx.as(userId, "select app.add_document_version($1,$2,$3,$4,1024,$5,$6)", [
      target.document_id,
      versionId,
      filename,
      mime(filename),
      sha(),
      `${PROJECT}/${target.document_id}/${versionId}_${filename}`,
    ]);
    return target.document_id;
  }
  const documentId = randomUUID();
  await tx.as(
    userId,
    "select set_config('app.slot_key', $1, true), set_config('app.slot_instance_id', $2, true)",
    [slotKey, instanceId ?? ""],
  );
  await tx.as(userId, "select app.register_document($1,$2,$3,$4,$5,null,false,$6,$7,1024,$8,$9)", [
    documentId,
    versionId,
    PROJECT,
    target.category,
    target.title,
    filename,
    mime(filename),
    sha(),
    `${PROJECT}/${documentId}/${versionId}_${filename}`,
  ]);
  return documentId;
}

/** Carga de siempre (por categoría y título), sin elegir espacio. */
async function uploadByCategory(userId, category, title, filename) {
  const documentId = randomUUID();
  const versionId = randomUUID();
  await tx.as(userId, "select app.register_document($1,$2,$3,$4,$5,null,false,$6,$7,1024,$8,$9)", [
    documentId,
    versionId,
    PROJECT,
    category,
    title,
    filename,
    mime(filename),
    sha(),
    `${PROJECT}/${documentId}/${versionId}_${filename}`,
  ]);
  return (
    await tx.one(P.admin, "select slot_key from public.documents where id = $1", [documentId])
  ).slot_key;
}

async function slots(userId = P.architect) {
  return (await tx.one(userId, SLOTS, [PROJECT])).s;
}
const slot = (state, key, instanceId = null) =>
  state.slots.find((s) => s.key === key && s.instance_id === instanceId);

describe("catálogo de espacios", () => {
  it("cada espacio usa una categoría de documento válida y cada DWG de plano tiene su PDF", async () => {
    const { rows } = await tx.as(P.admin, "select * from public.document_slots");
    const check = (
      await tx.one(
        P.admin,
        "select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'documents_category_check'",
      )
    ).def;
    for (const row of rows) {
      assert.ok(check.includes(`'${row.category}'`), `categoría ${row.category} de ${row.key}`);
      if (row.format === "dwg" && !row.multiple) {
        assert.ok(
          rows.some(
            (pdf) =>
              pdf.format === "pdf" && pdf.stage === row.stage && pdf.sheet_key === row.sheet_key,
          ),
          `el DWG ${row.key} no tiene su PDF`,
        );
      }
    }
  });

  it("el expediente en planos técnicos ve la etapa en curso y la anterior cerrada", async () => {
    const state = await slots();
    const stages = Object.fromEntries(state.stages.map((s) => [s.stage, s.state]));
    assert.deepEqual(stages, { anteproyecto: "cerrada", planos_tecnicos: "actual" });
    // Sin efecto hacia atrás: lo que no tuvo en anteproyecto no frena nada.
    assert.equal(slot(state, "ante_planta_n1_dwg").status, "no_exigido");
    // Lo que ya tenía quedó en su espacio.
    assert.equal(slot(state, "tec_estructural_pdf").status, "aprobado");
    assert.equal(slot(state, "tec_planta_n1_pdf").status, "en_revision");
    // [0087] El seed trae cada plano con su DXF de cruce y «no aplica» en lo que no aplica.
    assert.equal(slot(state, "tec_estructural_dwg").status, "para_cruce");
    assert.equal(slot(state, "tec_planta_sotano_pdf").status, "no_aplica");
    assert.deepEqual(state.missing, []);
  });
});

describe("la carga de siempre cae en su espacio", () => {
  it("por categoría, formato y título; si el espacio ya tiene documento, queda sin espacio", async () => {
    // El sótano viene marcado «no aplica»: quien tramita lo deshace para poder cargarlo.
    await tx.as(
      P.architect,
      "select app.revoke_slot_waiver($1, 'planos_tecnicos', 'planta_sotano', null)",
      [PROJECT],
    );
    // El título nombra la hoja: «Planta de sótano» va al sótano, no a la planta general.
    assert.equal(
      await uploadByCategory(P.architect, "arquitectonico", "Planta de sótano", "sotano.pdf"),
      "tec_planta_sotano_pdf",
    );
    assert.equal(
      await uploadByCategory(P.architect, "cad", "DWG de apoyo", "apoyo.dwg"),
      "tec_dwg_extra",
    );
    assert.equal(
      await uploadByCategory(P.architect, "estructural", "Otro juego estructural", "otro.pdf"),
      null,
    );
  });
});

describe("carga por espacio", () => {
  it("valida el formato, no duplica el espacio y la segunda carga es una versión nueva", async () => {
    await tx.expectError(
      P.architect,
      "select app.slot_target($1, 'no_existe', null)",
      [PROJECT],
      "CDE04",
    );
    // Un DWG no entra en el espacio del PDF (ni como versión nueva).
    await tx.db.query("savepoint s1");
    await assert.rejects(uploadSlot(P.architect, "tec_elevaciones_pdf", "elevaciones.dwg"), {
      code: "CDE01",
    });
    await tx.db.query("rollback to savepoint s1");

    // El seed trae las elevaciones selladas (v1) con su DXF (v1).
    const target = async (key) =>
      (await tx.one(P.architect, "select app.slot_target($1, $2, null) as t", [PROJECT, key])).t
        .document_id;
    const pdf = await target("tec_elevaciones_pdf");
    const dwg = await target("tec_elevaciones_dwg");
    let state = await slots();
    assert.equal(slot(state, "tec_elevaciones_pdf").status, "aprobado");
    assert.equal(slot(state, "tec_elevaciones_dwg").status, "para_cruce");

    // Segunda carga en el mismo espacio: v2 del mismo documento.
    assert.equal(await uploadSlot(P.architect, "tec_elevaciones_pdf", "elevaciones-v2.pdf"), pdf);
    state = await slots();
    assert.equal(slot(state, "tec_elevaciones_pdf").documents[0].version_number, 2);
    assert.equal(slot(state, "tec_elevaciones_pdf").status, "en_revision");
    assert.equal(slot(state, "tec_elevaciones_dwg").status, "desactualizado");
    assert.ok(state.missing.includes("El DWG de Elevaciones va por la v1 y el PDF por la v2"));

    // Una versión nueva también respeta el formato del espacio.
    await tx.db.query("savepoint s2");
    await assert.rejects(uploadSlot(P.architect, "tec_elevaciones_dwg", "elevaciones.pdf"), {
      code: "CDE01",
    });
    await tx.db.query("rollback to savepoint s2");
    assert.equal(await uploadSlot(P.architect, "tec_elevaciones_dwg", "elevaciones-v2.dwg"), dwg);
    state = await slots();
    assert.equal(slot(state, "tec_elevaciones_dwg").status, "para_cruce");
  });
});

describe("el DWG es para verificación y cruce", () => {
  it("no se revisa ni frena la etapa como pendiente de revisión", async () => {
    const dwg = await uploadSlot(P.architect, "tec_sanitario_dwg", "sanitario.dwg");
    const version = (
      await tx.one(P.admin, "select current_version_id as id from public.documents where id = $1", [
        dwg,
      ])
    ).id;
    await tx.db.query("savepoint r1");
    await assert.rejects(
      tx.as(
        P.admin,
        "select app.submit_workflow_review($1, $2, 'planos_tecnicos', 'aprobado', null)",
        [PROJECT, version],
      ),
      { code: "CDE01", message: /verificación y cruce/ },
    );
    await tx.db.query("rollback to savepoint r1");
    const missing = (await tx.one(P.admin, "select app.stage_missing($1) as m", [PROJECT])).m;
    assert.ok(!missing.some((line) => line.startsWith("Sanitario · DWG")), missing.join("\n"));
  });
});

describe("«no aplica» en los espacios condicionales", () => {
  const WAIVE = "select * from app.waive_slot($1, $2, $3, $4)";
  const REVOKE = "select * from app.revoke_slot_waiver($1, $2, $3, $4)";
  const SHEET = [PROJECT, "planos_tecnicos", "climatizacion"];

  it("lo marca quien tramita, con motivo, y solo en un espacio «si aplica»", async () => {
    // El seed trae la climatización marcada: quien tramita la deshace (el propietario no).
    await tx.expectError(P.owner, REVOKE, [...SHEET, null], "42501");
    await tx.as(P.architect, REVOKE, [...SHEET, null]);

    await tx.expectError(P.owner, WAIVE, [...SHEET, "No hay"], "42501");
    await tx.expectError(
      P.architect,
      WAIVE,
      [PROJECT, "planos_tecnicos", "elevaciones", "No"],
      "CDE01",
    );
    await tx.expectError(P.architect, WAIVE, [...SHEET, ""], "CDE01");
    await tx.expectError(
      P.architect,
      WAIVE,
      [PROJECT, "anteproyecto", "planta_sotano", "Cerrada"],
      "CDE01",
    );

    await tx.as(P.architect, WAIVE, [...SHEET, "La ampliación no lleva climatización"]);
    await tx.expectError(P.architect, WAIVE, [...SHEET, "Otra vez"], "CDE01");
    const state = await slots();
    assert.equal(slot(state, "tec_climatizacion_pdf").status, "no_aplica");
    assert.equal(
      slot(state, "tec_climatizacion_dwg").waiver.reason,
      "La ampliación no lleva climatización",
    );
    assert.ok(!state.missing.some((line) => line.includes("Climatización")));

    // Marcado «no aplica», no admite cargas.
    await tx.db.query("savepoint w1");
    await assert.rejects(uploadSlot(P.architect, "tec_climatizacion_pdf", "clima.pdf"), {
      code: "CDE01",
    });
    await tx.db.query("rollback to savepoint w1");
  });

  it("Arquitectura lo deshace indicando por qué sí aplica", async () => {
    await tx.expectError(P.review, REVOKE, [...SHEET, null], "CDE01");
    await tx.as(P.review, REVOKE, [...SHEET, "La terraza lleva un equipo de aire"]);
    const state = await slots();
    assert.equal(slot(state, "tec_climatizacion_pdf").status, "falta");
    assert.ok(state.missing.includes("Falta el PDF de Climatización (o márcalo «no aplica»)"));
  });
});

describe("«Añadir otro nivel»", () => {
  const ADD = "select * from app.add_slot_level($1, $2, $3)";
  const REMOVE = "select * from app.remove_slot_level($1)";

  it("crea el nivel con su PDF y su DWG obligatorios; se quita solo si está vacío", async () => {
    await tx.expectError(P.owner, ADD, [PROJECT, "planos_tecnicos", "Azotea"], "42501");
    const level = await tx.one(P.architect, ADD, [PROJECT, "planos_tecnicos", "Azotea"]);
    await tx.expectError(P.architect, ADD, [PROJECT, "planos_tecnicos", " azotea "], "CDE01");

    let state = await slots();
    assert.equal(slot(state, "tec_planta_extra_pdf", level.id).status, "falta");
    assert.equal(slot(state, "tec_planta_extra_dwg", level.id).rule, "obligatorio");
    assert.ok(state.missing.includes("Falta el PDF de Azotea"));

    // Sin indicar el nivel no se puede cargar en él.
    await tx.expectError(
      P.architect,
      "select app.slot_target($1, 'tec_planta_extra_pdf', null)",
      [PROJECT],
      "CDE01",
    );
    const doc = await uploadSlot(P.architect, "tec_planta_extra_pdf", "azotea.pdf", level.id);
    const title = (await tx.one(P.admin, "select title from public.documents where id = $1", [doc]))
      .title;
    assert.equal(title, "Planta Azotea · PDF");
    await tx.expectError(P.architect, REMOVE, [level.id], "CDE01");

    const empty = await tx.one(P.architect, ADD, [PROJECT, "planos_tecnicos", "Mezzanine"]);
    await tx.as(P.architect, REMOVE, [empty.id]);
    state = await slots();
    assert.equal(slot(state, "tec_planta_extra_pdf", empty.id), undefined);
  });
});

describe("quién ve qué", () => {
  it("el propietario ve el estado de cada espacio, pero no los documentos internos", async () => {
    const state = await slots(P.owner);
    const structural = slot(state, "tec_estructural_pdf");
    assert.equal(structural.status, "aprobado");
    assert.equal(structural.can_upload, false);
    assert.equal(state.stages.find((s) => s.stage === "planos_tecnicos").can_waive, false);
  });

  it("[0089] el propietario no recibe el motivo interno de una devolución", async () => {
    // El arquitecto carga la memoria visible para el propietario y Arquitectura la devuelve.
    const target = (
      await tx.one(P.architect, "select app.slot_target($1, 'tec_memoria_pdf', null) as t", [
        PROJECT,
      ])
    ).t;
    const documentId = randomUUID();
    const versionId = randomUUID();
    await tx.as(
      P.architect,
      "select set_config('app.slot_key', 'tec_memoria_pdf', true), set_config('app.slot_instance_id', '', true)",
    );
    await tx.as(
      P.architect,
      "select app.register_document($1,$2,$3,$4,$5,null,true,$6,$7,1024,$8,$9)",
      [
        documentId,
        versionId,
        PROJECT,
        target.category,
        target.title,
        "memoria.pdf",
        "application/pdf",
        sha(),
        `${PROJECT}/${documentId}/${versionId}_memoria.pdf`,
      ],
    );
    await tx.as(
      P.review,
      "select app.submit_workflow_review($1, $2, 'planos_tecnicos', 'devuelto', $3)",
      [PROJECT, versionId, "Motivo interno de prueba"],
    );
    const forArchitect = slot(await slots(P.architect), "tec_memoria_pdf").documents[0];
    assert.equal(forArchitect.rejection_reason, "Motivo interno de prueba");
    const forOwner = slot(await slots(P.owner), "tec_memoria_pdf").documents[0];
    assert.equal(forOwner.id, documentId);
    assert.equal(forOwner.rejection_reason, null);
  });

  it("quien no participa no ve los espacios del expediente", async () => {
    await tx.expectError(P.contractor, SLOTS, [PROJECT], "CDE04");
  });
});

describe("[0087] se sella el PDF solo con su DWG al día", () => {
  const REVIEW = "select app.submit_workflow_review($1, $2, 'planos_tecnicos', 'aprobado', 'ok')";
  const versionOf = async (documentId) =>
    (
      await tx.one(P.admin, "select current_version_id as id from public.documents where id = $1", [
        documentId,
      ])
    ).id;
  async function sealFails(documentId, message) {
    await tx.db.query("savepoint seal");
    await assert.rejects(tx.as(P.review, REVIEW, [PROJECT, await versionOf(documentId)]), {
      code: "CDE01",
      message,
    });
    await tx.db.query("rollback to savepoint seal");
  }

  it("sin DWG no se sella; con el DWG atrasado tampoco; al día, sí", async () => {
    // El PDF del sótano que dejó la carga de siempre, todavía sin su DWG.
    const pdf = (
      await tx.one(P.architect, "select app.slot_target($1, 'tec_planta_sotano_pdf', null) as t", [
        PROJECT,
      ])
    ).t.document_id;
    await sealFails(pdf, /Falta el DWG de Planta de sótano/);

    const dwg = await uploadSlot(P.architect, "tec_planta_sotano_dwg", "sotano.dwg");
    await uploadSlot(P.architect, "tec_planta_sotano_pdf", "sotano-v2.pdf");
    await sealFails(pdf, /va por la v1 y el PDF por la v2/);

    assert.equal(await uploadSlot(P.architect, "tec_planta_sotano_dwg", "sotano-v2.dwg"), dwg);
    await tx.as(P.review, REVIEW, [PROJECT, await versionOf(pdf)]);
    const state = await slots();
    assert.equal(slot(state, "tec_planta_sotano_pdf").status, "aprobado");
    assert.equal(slot(state, "tec_planta_sotano_dwg").status, "para_cruce");
  });

  it("el DWG queda compartido pero no sometido: no avisa ni entra en la bandeja", async () => {
    const dwg = await uploadSlot(P.architect, "tec_climatizacion_dwg", "clima.dwg");
    const row = await tx.one(
      P.admin,
      `select v.submitted_at, d.cde_state,
              (select count(*)::int from public.notifications n
                where n.notification_type = 'document_submitted' and n.body like '%' || d.title || '%') as avisos
         from public.documents d join public.document_versions v on v.id = d.current_version_id
        where d.id = $1`,
      [dwg],
    );
    assert.equal(row.submitted_at, null);
    assert.equal(row.cde_state, "shared");
    assert.equal(row.avisos, 0);
  });

  it("[0088] un DWG en borrador sometido después sigue sin someter y sin aviso", async () => {
    const target = (
      await tx.one(P.architect, "select app.slot_target($1, 'tec_climatizacion_dwg', null) as t", [
        PROJECT,
      ])
    ).t;
    const versionId = randomUUID();
    await tx.as(P.architect, "select app.add_document_version($1,$2,$3,$4,1024,$5,$6,false)", [
      target.document_id,
      versionId,
      "clima-v2.dwg",
      mime("clima-v2.dwg"),
      sha(),
      `${PROJECT}/${target.document_id}/${versionId}_clima-v2.dwg`,
    ]);
    await tx.as(P.architect, "select app.submit_document_version($1)", [versionId]);
    const row = await tx.one(
      P.admin,
      `select v.submitted_at, v.cde_state,
              (select count(*)::int from public.notifications n
                where n.notification_type = 'document_submitted' and n.body like '%(v2)%'
                  and n.body like '%Climatización%') as avisos
         from public.document_versions v where v.id = $1`,
      [versionId],
    );
    assert.equal(row.submitted_at, null);
    assert.equal(row.cde_state, "shared");
    assert.equal(row.avisos, 0);
  });

  it("[0088] no se carga en un espacio de una etapa que no está en curso", async () => {
    // CDE-DEMO-002 está en planos técnicos: el anteproyecto ya cerró.
    await tx.expectError(
      P.architect,
      "select app.slot_target($1, 'ante_planta_n1_pdf', null)",
      [PROJECT],
      "CDE01",
    );
  });

  it("lo que falta para cerrar la etapa sale de los espacios", async () => {
    const missing = (await tx.one(P.admin, "select app.stage_missing($1) as m", [PROJECT])).m;
    assert.ok(
      missing.includes("Falta el PDF de Climatización (o márcalo «no aplica»)"),
      missing.join("\n"),
    );
    assert.ok(!missing.some((line) => line.includes("categoría")), missing.join("\n"));
  });
});
