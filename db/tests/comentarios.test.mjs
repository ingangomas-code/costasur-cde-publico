// Comentarios bajo el plano (0091): solo Costasur marca y comenta; el arquitecto y el
// contratista responden; el propietario no ve la conversación (ve los planos y su estado).
// Se firma por área o papel, sin datos personales.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { DEMO_PROJECT, P, openTx } from "./works.helpers.mjs";

/** Plano arquitectónico vigente y publicado de CDE-DEMO-001 (obra activa, con contratista). */
const PLANO = "d0000000-0000-4000-8000-000000010101";

let tx;
before(async () => {
  tx = await openTx();
});
after(async () => {
  await tx.close();
});

const COMMENT = `insert into public.document_annotations
  (id, document_version_id, author_id, annotation_type, content, visibility)
  values ($1, $2, $3, 'comment', $4, $5)`;
const REPLY = `insert into public.document_annotation_replies (annotation_id, author_id, content)
  values ($1, $2, $3)`;

async function comment(userId, visibility = "project_members") {
  const id = randomUUID();
  await tx.as(userId, COMMENT, [id, PLANO, userId, "Verificar el retiro norte", visibility]);
  return id;
}

describe("0091 · comentarios bajo el plano", () => {
  it("Costasur marca y comenta; el propietario, el arquitecto y el contratista no", async () => {
    assert.ok(await comment(P.review));
    assert.ok(await comment(P.control));
    for (const userId of [P.owner, P.architect, P.contractor]) {
      await tx.expectError(
        userId,
        COMMENT,
        [randomUUID(), PLANO, userId, "No debería", "published"],
        "42501",
      );
    }
    assert.equal(
      (await tx.one(P.architect, "select app.comments_as_costasur($1) as r", [DEMO_PROJECT])).r,
      false,
    );
    assert.equal(
      (await tx.one(P.control, "select app.comments_as_costasur($1) as r", [DEMO_PROJECT])).r,
      true,
    );
  });

  it("el arquitecto y el contratista responden; el propietario no ve la conversación", async () => {
    const id = await comment(P.review);
    await tx.as(P.architect, REPLY, [id, P.architect, "Corregido en la próxima versión"]);
    await tx.as(P.contractor, REPLY, [id, P.contractor, "Confirmado en sitio"]);
    await tx.as(P.review, REPLY, [id, P.review, "Verificado"]);
    await tx.expectError(P.owner, REPLY, [id, P.owner, "No debería"], "42501");

    const replies =
      "select content from public.document_annotation_replies where annotation_id = $1 order by created_at, id";
    assert.equal((await tx.as(P.contractor, replies, [id])).rows.length, 3);
    assert.equal((await tx.as(P.owner, replies, [id])).rows.length, 0, "sin respuestas");
    const owner = await tx.one(
      P.owner,
      "select count(*)::int as n from public.document_annotations where id = $1",
      [id],
    );
    assert.equal(owner.n, 0, "ni el comentario");
  });

  it("ni siquiera de un comentario publicado lee el propietario las respuestas", async () => {
    const id = await comment(P.review, "published");
    await tx.as(P.architect, REPLY, [id, P.architect, "Respondido"]);
    const seen = await tx.one(
      P.owner,
      "select count(*)::int as n from public.document_annotation_replies where annotation_id = $1",
      [id],
    );
    assert.equal(seen.n, 0);
  });

  it("nadie responde en nombre de otro ni un comentario resuelto", async () => {
    const id = await comment(P.review);
    await tx.expectError(P.architect, REPLY, [id, P.contractor, "Suplantación"], "42501");
    await tx.as(
      P.review,
      "update public.document_annotations set status = 'resolved' where id = $1",
      [id],
    );
    await tx.expectError(P.architect, REPLY, [id, P.architect, "Tarde"], "42501");
  });

  it("las respuestas siguen la visibilidad del comentario", async () => {
    const internal = await comment(P.review, "internal");
    await tx.as(P.architect, REPLY, [internal, P.architect, "Visto"]);
    const owner = await tx.one(
      P.owner,
      "select count(*)::int as n from public.document_annotation_replies where annotation_id = $1",
      [internal],
    );
    assert.equal(owner.n, 0, "el propietario no ve lo interno ni sus respuestas");
    await tx.expectError(P.contractor, REPLY, [internal, P.contractor, "No lo ve"], "42501");
  });

  it("una respuesta no se edita ni se borra", async () => {
    const id = await comment(P.review);
    await tx.as(P.architect, REPLY, [id, P.architect, "Original"]);
    await tx.expectError(
      P.architect,
      "update public.document_annotation_replies set content = 'Cambiada' where annotation_id = $1",
      [id],
      "42501",
    );
    await tx.expectError(
      P.architect,
      "delete from public.document_annotation_replies where annotation_id = $1",
      [id],
      "42501",
    );
  });

  it("se firma por área o papel, sin datos de la persona", async () => {
    const label = (userId) =>
      tx.one(P.owner, "select app.participant_label($1, $2) as l", [userId, DEMO_PROJECT]);
    assert.equal((await label(P.architect)).l, "Arquitecto");
    assert.equal((await label(P.contractor)).l, "Contratista");
    assert.equal((await label(P.owner)).l, "Propietario");
    const area = (await label(P.control)).l;
    assert.ok(area && !["Arquitecto", "Contratista", "Propietario"].includes(area), area);
  });
});
