// Avisos que faltaban (migración 0076). Requiere: npm run db:reset. Va en serie: usa CDE-DEMO-001/002.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
const PAISAJISMO = "a0000000-0000-4000-8000-00000000000b";

let tx;
let demo2;
before(async () => {
  tx = await openTx();
  demo2 = (
    await tx.one(P.admin, "select id from public.projects where project_code = 'CDE-DEMO-002'")
  ).id;
});
after(async () => {
  await tx.close();
});

/** Avisos de una persona por tipo y texto (todo ocurre en una transacción: misma hora). */
const inbox = async (user, type, text) =>
  (
    await tx.as(
      user,
      `select title, body from public.notifications
        where user_id = $1 and notification_type = $2 and body like '%' || $3 || '%'
        order by created_at, title`,
      [user, type, text],
    )
  ).rows;

const register = (project, category, title) => {
  const doc = randomUUID();
  const version = randomUUID();
  const sha = (randomUUID() + randomUUID()).replaceAll("-", "");
  return tx.as(
    P.architect,
    "select app.register_document($1, $2, $3, $4, $5, null, false, 'p.pdf', 'application/pdf', 10, $6, $7)",
    [doc, version, project, category, title, sha, `${project}/${doc}/${version}_p.pdf`],
  );
};

describe("avisos (0076)", () => {
  it("someter un plano eléctrico avisa a Electricidad con el código y el plazo", async () => {
    const title = "Plano eléctrico de la terraza";
    await register(demo2, "electrico", title);
    const [n] = await inbox(P.electrica, "document_submitted", title);
    assert.ok(n, "Electricidad recibe el aviso");
    assert.match(n.title, /Electricidad/);
    assert.match(n.body, /^CDE-DEMO-002: «Plano eléctrico de la terraza» \(v1\).*10 días hábiles/);
    assert.equal(
      (await inbox(P.architect, "document_submitted", title)).length,
      0,
      "no a quien somete",
    );
    assert.equal(
      (await inbox(P.legal, "document_submitted", title)).length,
      0,
      "no a otro departamento",
    );
  });

  it("si el departamento no era miembro, recibe acceso para revisar", async () => {
    const p = (
      await tx.as(
        P.admin,
        `select p.id from public.projects p
          where p.phase = 'anteproyecto'
            and exists (select 1 from public.project_members pm where pm.project_id = p.id
                         and pm.user_id = $1 and pm.status = 'active' and pm.can_submit)
            and not exists (select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = $2)
          limit 1`,
        [P.architect, PAISAJISMO],
      )
    ).rows[0]?.id;
    if (!p) return; // el seed no trae ese caso
    const can = "select app.can_access_project($1) as ok";
    assert.equal((await tx.one(PAISAJISMO, can, [p])).ok, false);
    await register(p, "paisajismo", "Paisajismo del jardín");
    assert.equal((await tx.one(PAISAJISMO, can, [p])).ok, true);
  });

  it("Mensura: la solicitud llega a Mensura; programación y resultado al contratista", async () => {
    const soon = (await tx.one(P.admin, "select (current_date + 12)::text as d")).d;
    const req = await tx.one(P.contractor, "select * from app.request_survey($1, $2, $3, $4)", [
      DEMO_PROJECT,
      "techo",
      soon,
      "Vaciado del techo",
    ]);
    const [toMensura] = await inbox(MENSURA, "survey", "CDE-DEMO-001: Vaciado de techo pedida");
    assert.match(toMensura.body, /^CDE-DEMO-001: Vaciado de techo pedida para el/);

    const today = (await tx.one(P.admin, "select current_date::text as d")).d;
    await tx.as(MENSURA, "select * from app.schedule_survey($1, $2)", [req.id, today]);
    await tx.as(MENSURA, "select * from app.record_survey_result($1, $2, $3)", [
      req.id,
      "conforme",
      null,
    ]);
    const mine = await inbox(P.contractor, "survey", "CDE-DEMO-001: Vaciado de techo");
    assert.deepEqual(mine.map((n) => n.title).sort(), [
      "Inspección de Mensura programada",
      "Mensura: inspección verificada",
    ]);
    assert.ok(mine.every((n) => n.body.startsWith("CDE-DEMO-001: ")));
    assert.ok(
      (await inbox(P.control, "survey", "CDE-DEMO-001: Vaciado de techo")).length >= 2,
      "también Control",
    );
  });

  it("el Directorio recibe el expediente que espera su decisión", async () => {
    const p = await tx.one(
      P.admin,
      `select p.id, p.project_code from public.projects p
         join public.project_board_reviews r on r.project_id = p.id and r.stage = 'comite' and r.decided_at is null
        where p.phase = 'revision_tecnica' limit 1`,
    );
    await tx.as(P.review, "select * from app.record_committee_recommendation($1, $2, $3)", [
      p.id,
      "favorable",
      null,
    ]);
    const [n] = await inbox(P.admin, "board_directorio", p.project_code);
    assert.ok(n, "Administración General (Directorio) recibe el aviso");
    assert.ok(n.body.startsWith(`${p.project_code}: `));
  });

  it("todo aviso de un expediente lleva su código", async () => {
    for (const user of [P.owner, P.architect, P.contractor, P.review, P.control, P.electrica]) {
      const { n } = await tx.one(
        user,
        `select count(*)::int as n from public.notifications x join public.projects p on p.id = x.project_id
          where position(p.project_code in x.body) = 0 and position(p.project_code in x.title) = 0`,
      );
      assert.equal(n, 0, `${user} tiene avisos sin código`);
    }
  });
});
