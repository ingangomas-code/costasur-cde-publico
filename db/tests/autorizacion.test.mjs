// R2.1 · Autorización del propietario con evidencia tipificada (migración 0056).
// Requiere: npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, freeOwnerLot, openTx, registerDoc } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

// Remitente del correo ficticio «Los Limones F-27» (fixtures/costasur/ejemplos): la
// propietaria del caso, que no es la propietaria registrada del lote demo.
const F27_SENDER = "laura.mendez@ejemplo.test";

/** Abre un trámite nuevo en autorización inicial (arquitecto demo pendiente). */
async function newProject(type = "obra_nueva") {
  const lot = { id: await freeOwnerLot(tx, type) };
  return tx.one(
    P.owner,
    "select * from app.create_project($1, null, 'Autorización R2.1', $2, 'architect.demo@costasur.com')",
    [lot.id, type],
  );
}

const CONFIRM = "select * from app.confirm_owner_authorization($1, $2, $3, $4, $5)";
const EVIDENCE =
  "select * from app.register_authorization_evidence($1, $2, $3, $4, $5, $6, $7, $8, $9)";

describe("confirmación del propietario dentro del CDE", () => {
  it("abre la fase siguiente, activa al arquitecto y lo deja de tramitador", async () => {
    const project = await newProject();
    const after = await tx.one(P.owner, CONFIRM, [project.id, P.architect, "F-1234", "todo", null]);
    assert.equal(after.phase, "anteproyecto");
    // [0085] La generada al abrir queda sustituida (revocada); esta es la confirmada.
    const auth = await tx.one(
      P.architect,
      "select * from public.project_authorizations where project_id = $1 and status <> 'revocada'",
      [project.id],
    );
    assert.equal(auth.evidence_type, "cde");
    assert.equal(auth.status, "vigente");
    assert.equal(auth.professional_license, "F-1234");
    assert.deepEqual(auth.submitter_ids, [P.architect]);
    const member = await tx.one(
      P.owner,
      "select status, can_submit from public.project_members where project_id = $1 and user_id = $2",
      [project.id, P.architect],
    );
    assert.deepEqual(member, { status: "active", can_submit: true });
  });

  it("la vía decide la fase: paneles va a planos técnicos y mantenimiento a inicio de obra", async () => {
    for (const [type, phase] of [
      ["paneles_solares", "planos_tecnicos"],
      ["mantenimiento", "inicio_obra"],
    ]) {
      const project = await newProject(type);
      const after = await tx.one(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
      assert.equal(after.phase, phase, type);
    }
  });

  it("el propietario puede someter él mismo junto al arquitecto; nadie más", async () => {
    const project = await newProject();
    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "todo", [P.architect, P.owner]]);
    const { rows } = await tx.as(
      P.owner,
      "select user_id from public.project_members where project_id = $1 and can_submit order by user_id",
      [project.id],
    );
    assert.deepEqual(rows.map((r) => r.user_id).sort(), [P.owner, P.architect].sort());

    const other = await newProject();
    await tx.expectError(
      P.owner,
      CONFIRM,
      [other.id, P.architect, null, "todo", [P.contractor]],
      "CDE01",
    );
  });

  it("solo el propietario, y solo a un profesional del expediente", async () => {
    const project = await newProject();
    // Revisión Técnica participa en el expediente, pero la autorización es del propietario.
    await tx.expectError(P.review, CONFIRM, [project.id, P.architect, null, "todo", null], "42501");
    await tx.expectError(P.owner, CONFIRM, [project.id, P.review, null, "todo", null], "CDE01");
  });
});

describe("alcance de la autorización (0057)", () => {
  const LETTER =
    "select app.register_document(gen_random_uuid(), gen_random_uuid(), $1, 'calculo_areas', 'Áreas', null, false, 'a.pdf', 'application/pdf', 10, $2, 'x/y/z')";

  it("el alcance tiene que existir en la vía: paneles no tiene anteproyecto", async () => {
    const project = await newProject("paneles_solares");
    await tx.expectError(
      P.owner,
      CONFIRM,
      [project.id, P.architect, null, "anteproyecto", null],
      "22023",
    );
    const ok = await tx.one(P.owner, CONFIRM, [project.id, P.architect, null, "tecnicos", null]);
    assert.equal(ok.phase, "planos_tecnicos");
  });

  it("solo técnicos: en anteproyecto el arquitecto no sube; al ampliarlo, sí (sin mover la fase)", async () => {
    const project = await newProject();
    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "tecnicos", null]);
    const upload = await tx.one(
      P.architect,
      "select app.can_upload_category($1, 'calculo_areas') as ok",
      [project.id],
    );
    assert.equal(upload.ok, false, "fuera de su alcance");
    await tx.expectError(P.architect, LETTER, [project.id, "c".repeat(64)], "42501");

    // El propietario siempre puede someter, aunque el profesional esté fuera de alcance.
    await tx.as(P.owner, "select app.set_project_submitters($1, $2::uuid[])", [
      project.id,
      [P.architect, P.owner],
    ]);
    const owner = await tx.one(
      P.owner,
      "select app.can_upload_category($1, 'calculo_areas') as ok",
      [project.id],
    );
    assert.equal(owner.ok, true);

    const again = await tx.one(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
    assert.equal(again.phase, "anteproyecto", "cambiar la autorización no mueve la fase");
    const now = await tx.one(
      P.architect,
      "select app.can_upload_category($1, 'calculo_areas') as ok",
      [project.id],
    );
    assert.equal(now.ok, true);
    const { rows } = await tx.as(
      P.owner,
      "select scope, status from public.project_authorizations where project_id = $1 order by scope, status",
      [project.id],
    );
    // [0085] La autorización generada al abrir el proyecto queda sustituida.
    assert.deepEqual(
      rows.map((r) => [r.scope, r.status]),
      [
        ["tecnicos", "revocada"],
        ["todo", "revocada"],
        ["todo", "vigente"],
      ],
    );
  });

  it("confirmar en el CDE archiva la carta que esperaba a Revisión Técnica", async () => {
    const project = await newProject();
    const letter = await registerDoc(tx, P.owner, project.id, "autorizacion", "Carta");
    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
    const doc = await tx.one(
      P.admin,
      `select d.cde_state, dv.cde_state as version_state from public.documents d
         join public.document_versions dv on dv.id = d.current_version_id where d.id = $1`,
      [letter.documentId],
    );
    assert.deepEqual(doc, { cde_state: "archive", version_state: "archive" });
    // Ya no es trabajo pendiente de Arquitectura.
    const pending = await tx.one(
      P.admin,
      "select count(*)::int as n from app.department_workload() where project_id = $1",
      [project.id],
    );
    assert.equal(pending.n, 0);
  });

  it("los tramitadores de la autorización siguen al panel «Tramitador»", async () => {
    const project = await newProject();
    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
    await tx.as(P.owner, "select app.set_project_submitters($1, $2::uuid[])", [
      project.id,
      [P.owner],
    ]);
    const auth = await tx.one(
      P.owner,
      "select submitter_ids from public.project_authorizations where project_id = $1 and status = 'vigente'",
      [project.id],
    );
    assert.deepEqual(auth.submitter_ids, [P.owner]);
  });
});

describe("evidencia por correo o carta (la valida Revisión Técnica)", () => {
  it("correo del F-27: el remitente no es el propietario registrado → aviso, no bloqueo", async () => {
    const project = await newProject();
    const letter = await registerDoc(tx, P.architect, project.id, "autorizacion", "Correo F-27");
    const evidence = await tx.one(P.architect, EVIDENCE, [
      project.id,
      letter.documentId,
      "correo",
      F27_SENDER,
      P.architect,
      "F-0001",
      "todo",
      "2026-11-11",
      null,
    ]);
    assert.equal(evidence.status, "pendiente");
    assert.equal(evidence.sender_matches, false);

    // Revisión Técnica decide (G1): aprobada, la evidencia queda vigente y se abre la fase.
    const after = await tx.one(
      P.review,
      "select * from app.submit_workflow_review($1, $2, 'autorizacion', 'aprobado', 'ok')",
      [project.id, letter.versionId],
    );
    assert.equal(after.phase, "anteproyecto");
    const auth = await tx.one(
      P.review,
      "select status from public.project_authorizations where id = $1",
      [evidence.id],
    );
    assert.equal(auth.status, "vigente");
  });

  it("correo desde el correo registrado del propietario: coincide", async () => {
    const project = await newProject();
    const letter = await registerDoc(tx, P.owner, project.id, "autorizacion", "Correo propio");
    const owner = await tx.one(P.owner, "select email from public.profiles where id = $1", [
      P.owner,
    ]);
    const evidence = await tx.one(P.owner, EVIDENCE, [
      project.id,
      letter.documentId,
      "correo",
      owner.email.toUpperCase(),
      P.architect,
      null,
      "anteproyecto",
      "2026-11-20",
      null,
    ]);
    assert.equal(evidence.sender_matches, true);
  });

  it("carta rechazada: la evidencia queda rechazada y el expediente no avanza", async () => {
    const project = await newProject();
    const letter = await registerDoc(tx, P.architect, project.id, "autorizacion", "Carta");
    const evidence = await tx.one(P.architect, EVIDENCE, [
      project.id,
      letter.documentId,
      "carta",
      null,
      P.architect,
      null,
      "todo",
      "2026-11-20",
      null,
    ]);
    assert.equal(evidence.sender_matches, null);
    await tx.as(
      P.review,
      "select app.submit_workflow_review($1, $2, 'autorizacion', 'rechazado', 'Firma ilegible')",
      [project.id, letter.versionId],
    );
    const auth = await tx.one(
      P.review,
      "select status from public.project_authorizations where id = $1",
      [evidence.id],
    );
    assert.equal(auth.status, "rechazada");
  });

  it("valida remitente, fecha y documento; la confirmación en el CDE sustituye a la pendiente", async () => {
    const project = await newProject();
    const letter = await registerDoc(tx, P.architect, project.id, "autorizacion", "Correo");
    const args = (over) => {
      const base = [
        project.id,
        letter.documentId,
        "correo",
        F27_SENDER,
        P.architect,
        null,
        "todo",
        "2026-11-20",
        null,
      ];
      for (const [i, v] of Object.entries(over)) base[Number(i)] = v;
      return base;
    };
    await tx.expectError(P.architect, EVIDENCE, args({ 3: "no-es-correo" }), "22023");
    await tx.expectError(P.architect, EVIDENCE, args({ 7: "2999-01-01" }), "CDE01");
    await tx.expectError(P.architect, EVIDENCE, args({ 2: "cde" }), "22023");
    await tx.expectError(P.contractor, EVIDENCE, args({}), "42501");
    const pending = await tx.one(P.architect, EVIDENCE, args({}));

    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
    const { rows } = await tx.as(
      P.owner,
      // Misma transacción: el mismo created_at; se ordena por el tipo de evidencia.
      "select id, evidence_type, status from public.project_authorizations where project_id = $1 order by evidence_type, status desc",
      [project.id],
    );
    // [0085] Más la autorización generada al abrir el proyecto, ya sustituida.
    assert.deepEqual(
      rows.map((r) => [r.evidence_type, r.status]),
      [
        ["cde", "vigente"],
        ["cde", "revocada"],
        ["correo", "revocada"],
      ],
    );
    assert.equal(rows[2].id, pending.id);
  });

  it("solo la ven los participantes del expediente", async () => {
    const project = await newProject();
    await tx.as(P.owner, CONFIRM, [project.id, P.architect, null, "todo", null]);
    const seen = async (user) =>
      (
        await tx.as(
          user,
          "select count(*)::int as n from public.project_authorizations where project_id = $1",
          [project.id],
        )
      ).rows[0].n;
    // [0085] La generada al abrir (sustituida) y la confirmada.
    assert.equal(await seen(P.owner), 2);
    assert.equal(await seen(P.architect), 2);
    assert.equal(await seen(P.contractor), 0);
  });
});
