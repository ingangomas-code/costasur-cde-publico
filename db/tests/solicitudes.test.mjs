// Solicitudes con el expediente abierto (migración 0084, decisiones del autor del 28/11/2026):
// propuestas de cambio, solicitudes del expediente, modificaciones en paralelo y el menú.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { URL_OWNER, connect } from "./lib/session.mjs";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const MENU = "select app.project_solicitudes($1) as s";
const PROPOSE = "select * from app.propose_change($1, $2)";
const DECIDE_PROPOSAL = "select * from app.decide_change_proposal($1, $2, $3)";
const WITHDRAW_PROPOSAL = "select * from app.withdraw_change_proposal($1)";
const REQUEST = "select * from app.create_project_request($1, $2, $3, $4, $5, $6, $7, $8, $9)";
const DECIDE_REQUEST = "select * from app.decide_project_request($1, $2, $3, $4)";
const CANCEL_REQUEST = "select * from app.cancel_project_request($1)";
const OPEN_MOD = "select * from app.open_modification($1, $2)";
const INBOX = "select app.solicitudes_inbox() as items";
const PLANOS_PROJECT = "b0000000-0000-4000-8000-000000000002"; // CDE-DEMO-002, planos técnicos

const menuOf = async (user, project = DEMO_PROJECT) => {
  const s = (await tx.one(user, MENU, [project])).s;
  return { ...s, byKey: Object.fromEntries(s.menu.map((item) => [item.key, item])) };
};
const tomorrow = async () => (await tx.one(P.admin, "select (current_date + 1)::text as d")).d;

describe("menú «+ Solicitudes» según perfil y fase", () => {
  it("obra activa: el propietario propone; el contratista pide modificación, horario y equipo", async () => {
    const owner = await menuOf(P.owner);
    assert.equal(owner.role, "propietario");
    assert.equal(owner.byKey.propuesta.enabled, true);
    assert.equal(owner.byKey.modificacion.enabled, false);
    assert.match(owner.byKey.modificacion.reason, /Arquitectura/);
    assert.equal(owner.byKey.fuera_horario.enabled, true);

    const contractor = await menuOf(P.contractor);
    assert.equal(contractor.role, "contratista");
    for (const key of [
      "modificacion",
      "propuesta",
      "area_anexa",
      "reunion",
      "fuera_horario",
      "equipo_pesado",
      "inspeccion",
      "otra",
    ]) {
      assert.equal(contractor.byKey[key].enabled, true, key);
    }

    const architect = await menuOf(P.architect);
    assert.equal(architect.byKey.modificacion.enabled, true);
    assert.equal(architect.byKey.propuesta.enabled, false);
    assert.equal(architect.byKey.equipo_pesado.enabled, false);
  });

  it("antes de la obra: un cambio es una nueva versión; no hay permisos de obra", async () => {
    const architect = await menuOf(P.architect, PLANOS_PROJECT);
    assert.equal(architect.byKey.nueva_version.enabled, true);
    assert.equal(architect.byKey.modificacion.enabled, false);
    assert.equal(architect.byKey.fuera_horario.enabled, false);
    assert.match(architect.byKey.fuera_horario.reason, /inicio de obra/);
  });

  it("un departamento no tiene menú de solicitudes", async () => {
    const control = await menuOf(P.control);
    assert.equal(control.role, null);
    assert.deepEqual(control.menu, []);
  });
});

describe("propuestas de cambio: directo a Arquitectura", () => {
  it("el propietario propone; el arquitecto la ve pero no decide; Arquitectura acepta y abre la modificación", async () => {
    const proposal = await tx.one(P.owner, PROPOSE, [
      DEMO_PROJECT,
      "Añadir una piscina en el patio trasero",
    ]);
    assert.equal(proposal.proposer_role, "propietario");
    await tx.expectError(P.architect, PROPOSE, [DEMO_PROJECT, "Cambio del arquitecto"], "42501");
    await tx.expectError(P.owner, PROPOSE, [DEMO_PROJECT, "corto"], "CDE01");

    const seen = await menuOf(P.architect);
    assert.ok(
      seen.proposals.some((p) => p.id === proposal.id),
      "el arquitecto la ve",
    );
    assert.equal(seen.can_decide_proposals, false);
    await tx.expectError(P.architect, DECIDE_PROPOSAL, [proposal.id, true, null], "42501");
    await tx.expectError(P.control, DECIDE_PROPOSAL, [proposal.id, true, null], "42501");

    const inbox = (await tx.one(P.review, INBOX)).items;
    assert.ok(inbox.some((item) => item.kind === "propuesta" && item.id === proposal.id));

    await tx.expectError(P.review, DECIDE_PROPOSAL, [proposal.id, false, " "], "CDE01");
    const accepted = await tx.one(P.review, DECIDE_PROPOSAL, [proposal.id, true, null]);
    assert.equal(accepted.status, "aceptada");
    assert.ok(accepted.modification_id, "con la obra activa, abre una modificación");
    await tx.expectError(P.review, DECIDE_PROPOSAL, [proposal.id, true, null], "CDE01");
  });

  it("el contratista propone y puede retirarla mientras no se decida", async () => {
    const proposal = await tx.one(P.contractor, PROPOSE, [
      DEMO_PROJECT,
      "Cambiar el acabado de la fachada",
    ]);
    assert.equal(proposal.proposer_role, "contratista");
    await tx.expectError(P.owner, WITHDRAW_PROPOSAL, [proposal.id], "42501");
    const withdrawn = await tx.one(P.contractor, WITHDRAW_PROPOSAL, [proposal.id]);
    assert.equal(withdrawn.status, "retirada");
  });

  it("antes de la obra, aceptarla no abre modificación (va como nueva versión)", async () => {
    const proposal = await tx.one(P.owner, PROPOSE, [
      PLANOS_PROJECT,
      "Ampliar la terraza dos metros",
    ]);
    const accepted = await tx.one(P.review, DECIDE_PROPOSAL, [proposal.id, true, null]);
    assert.equal(accepted.modification_id, null);
  });
});

describe("modificaciones: el contratista las pide y van en paralelo", () => {
  it("dos modificaciones abiertas a la vez en la obra activa", async () => {
    await tx.as(P.contractor, OPEN_MOD, [DEMO_PROJECT, "Cambio de ventanas en la fachada norte"]);
    await tx.as(P.architect, OPEN_MOD, [DEMO_PROJECT, "Ajuste de la escalera exterior"]);
    const status = (
      await tx.one(P.owner, "select app.modification_status($1) as s", [DEMO_PROJECT])
    ).s;
    assert.ok(status.open_list.length >= 2);
    assert.equal(status.can_modify, true);
  });

  it("antes de la obra no se pide modificación", async () => {
    await tx.expectError(P.architect, OPEN_MOD, [PLANOS_PROJECT, "Cambio temprano"], "CDE01");
  });
});

describe("solicitudes del expediente", () => {
  it("fuera de horario: la pide el contratista y la decide Control de Obras", async () => {
    const day = await tomorrow();
    const request = await tx.one(P.contractor, REQUEST, [
      DEMO_PROJECT,
      "fuera_horario",
      null,
      "Vaciado de losa el domingo",
      "Vaciado continuo de la losa del segundo nivel",
      day,
      null,
      "07:00",
      "13:00",
    ]);
    assert.equal(request.department, "control_obras");
    await tx.expectError(
      P.contractor,
      REQUEST,
      [
        DEMO_PROJECT,
        "fuera_horario",
        null,
        "Sin fecha",
        "Trabajos nocturnos de prueba",
        null,
        null,
        null,
        null,
      ],
      "CDE01",
    );
    await tx.expectError(P.review, DECIDE_REQUEST, [request.id, true, null, null], "42501");
    const inbox = (await tx.one(P.control, INBOX)).items;
    assert.ok(inbox.some((item) => item.kind === "solicitud" && item.id === request.id));
    const approved = await tx.one(P.control, DECIDE_REQUEST, [request.id, true, "De 7 a 1", null]);
    assert.equal(approved.status, "aprobada");
  });

  it("equipo pesado: el arquitecto no la pide; antes de la obra tampoco", async () => {
    const day = await tomorrow();
    await tx.expectError(
      P.architect,
      REQUEST,
      [
        DEMO_PROJECT,
        "equipo_pesado",
        null,
        "Grúa",
        "Grúa para subir la piscina prefabricada",
        day,
        null,
        null,
        null,
      ],
      "42501",
    );
    await tx.expectError(
      P.owner,
      REQUEST,
      [
        PLANOS_PROJECT,
        "equipo_pesado",
        null,
        "Grúa",
        "Grúa para subir la piscina prefabricada",
        day,
        null,
        null,
        null,
      ],
      "CDE01",
    );
  });

  it("reunión con Arquitectura: la acepta Arquitectura y queda en el calendario", async () => {
    const request = await tx.one(P.owner, REQUEST, [
      DEMO_PROJECT,
      "reunion",
      "arquitectura",
      "Revisar la fachada",
      "Quiero revisar con Arquitectura la fachada norte",
      null,
      null,
      null,
      null,
    ]);
    assert.equal(request.department, "arquitectura");
    await tx.expectError(P.control, DECIDE_REQUEST, [request.id, true, null, null], "42501");
    await tx.expectError(P.review, DECIDE_REQUEST, [request.id, true, null, null], "CDE01");
    const when = (await tx.one(P.admin, "select (now() + interval '2 days') as t")).t;
    const approved = await tx.one(P.review, DECIDE_REQUEST, [request.id, true, null, when]);
    assert.ok(approved.calendar_activity_id);
    const attendee = await tx.one(
      P.admin,
      "select count(*)::int n from public.calendar_activity_participants where activity_id = $1 and user_id = $2",
      [approved.calendar_activity_id, P.owner],
    );
    assert.equal(attendee.n, 1);
  });

  it("otra: quien la pidió la cancela; nadie más", async () => {
    const request = await tx.one(P.architect, REQUEST, [
      DEMO_PROJECT,
      "otra",
      null,
      "Acceso de topógrafo",
      "Permitir el acceso del topógrafo el viernes",
      null,
      null,
      null,
      null,
    ]);
    await tx.expectError(P.owner, CANCEL_REQUEST, [request.id], "42501");
    const cancelled = await tx.one(P.architect, CANCEL_REQUEST, [request.id]);
    assert.equal(cancelled.status, "cancelada");
  });

  it("un departamento no pide solicitudes del expediente", async () => {
    await tx.expectError(
      P.control,
      REQUEST,
      [
        DEMO_PROJECT,
        "otra",
        null,
        "Prueba",
        "Una solicitud de Control de Obras",
        null,
        null,
        null,
        null,
      ],
      "42501",
    );
  });
});

describe("sábados de oficina", () => {
  it("los plazos de los departamentos cuentan el sábado como medio día", async () => {
    const db = await connect(URL_OWNER);
    try {
      // Viernes 20 → lunes 30 de noviembre de 2026: 6 días laborables y 2 sábados (= 1 día).
      const { rows } = await db.query(
        `select internal.office_days('2026-11-20', '2026-11-30') as office,
                internal.business_days('2026-11-20', '2026-11-30') as business,
                internal.business_days('2026-11-20', '2026-11-23') as one_saturday`,
      );
      assert.equal(Number(rows[0].office), 7);
      assert.equal(rows[0].business, 7);
      assert.equal(rows[0].one_saturday, 1); // sábado (0,5) + lunes (1) → 1
    } finally {
      await db.end();
    }
  });
});
