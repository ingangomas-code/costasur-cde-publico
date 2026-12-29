// /api/projects/:id/mensura y /api/mensura/*: puntos de control de Mensura (R3.2).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { SurveyAgendaItem, SurveyStatus } from "@cde/shared";
import { DEMO_PROJECT, MISSING, P, openHarness, type Harness } from "./projects.harness.js";

const MENSURA = "a0000000-0000-4000-8000-00000000000c";
const URL = `/api/projects/${DEMO_PROJECT}/mensura`;
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const point = (status: SurveyStatus, key: string) =>
  status.points.find((p) => p.checkpoint_key === key)!;
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

describe("puntos de control por la API", () => {
  it("se leen con el plazo y lo que falta; 401 sin sesión, 404 inexistente", async () => {
    const res = await h.call(P.owner, "GET", URL);
    assert.equal(res.statusCode, 200);
    const status = res.body as unknown as SurveyStatus;
    assert.equal(status.points.length, 7);
    assert.equal(point(status, "excavacion_relleno").state, "sin_confirmar");
    assert.match(status.earliest_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await h.call(null, "GET", URL)).statusCode, 401);
    assert.equal(
      (await h.call(P.owner, "GET", `/api/projects/${MISSING}/mensura`)).statusCode,
      404,
    );
  });

  it("solicitar, programar y registrar el resultado", async () => {
    const body = { checkpoint: "losas", requestedFor: inDays(30), details: "Losa lista." };
    assert.equal(
      (await h.call(P.contractor, "POST", URL, { ...body, requestedFor: "x" })).statusCode,
      400,
    );
    assert.equal((await h.call(P.owner, "POST", URL, body)).statusCode, 403);
    const created = await h.call(P.contractor, "POST", URL, body);
    assert.equal(created.statusCode, 201);
    const request = point(created.body as unknown as SurveyStatus, "losas").request!;
    assert.equal(request.short_notice, false);
    assert.equal((await h.call(P.contractor, "POST", URL, body)).statusCode, 409);

    const schedule = `/api/mensura/${request.id}/programar`;
    assert.equal(
      (await h.call(P.contractor, "POST", schedule, { scheduledOn: inDays(0) })).statusCode,
      403,
    );
    const scheduled = await h.call(MENSURA, "POST", schedule, {
      scheduledOn: new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(
        new Date(),
      ),
    });
    assert.equal(scheduled.statusCode, 200);
    assert.equal(point(scheduled.body as unknown as SurveyStatus, "losas").state, "programada");

    const result = `/api/mensura/${request.id}/resultado`;
    assert.equal(
      (await h.call(MENSURA, "POST", result, { result: "no_conforme" })).statusCode,
      409,
    );
    const done = await h.call(MENSURA, "POST", result, { result: "conforme" });
    assert.equal(done.statusCode, 200);
    assert.equal(point(done.body as unknown as SurveyStatus, "losas").state, "verificada");
  });

  it("escalar sin confirmación y autorizar a proceder", async () => {
    const status = (await h.call(P.contractor, "GET", URL)).body as unknown as SurveyStatus;
    const id = point(status, "excavacion_relleno").request!.id;
    assert.equal(
      (await h.call(P.control, "POST", `/api/mensura/${id}/autorizar`, { note: "Ok" })).statusCode,
      409,
    );
    assert.equal(
      (await h.call(P.contractor, "POST", `/api/mensura/${id}/escalar`, {})).statusCode,
      200,
    );
    const ok = await h.call(P.control, "POST", `/api/mensura/${id}/autorizar`, {
      note: "Proceder con registro fotográfico.",
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(
      point(ok.body as unknown as SurveyStatus, "excavacion_relleno").state,
      "autorizada",
    );
  });

  it("reprogramar: valida la fecha y la solicitud", async () => {
    const url = `/api/mensura/${MISSING}/reprogramar`;
    const mensura = "a0000000-0000-4000-8000-00000000000c";
    assert.equal((await h.call(mensura, "POST", url, { scheduledOn: "mañana" })).statusCode, 400);
    assert.equal(
      (await h.call(mensura, "POST", url, { scheduledOn: "2099-01-10" })).statusCode,
      404,
    );
  });

  it("agenda: Mensura ve lo abierto con su plazo; el propietario, nada", async () => {
    const res = await h.call(MENSURA, "GET", "/api/mensura/agenda");
    assert.equal(res.statusCode, 200);
    const items = res.body.items as unknown as SurveyAgendaItem[];
    assert.ok(items.length > 0);
    assert.ok(items.some((i) => i.state === "sin_confirmar"));
    const owner = await h.call(P.owner, "GET", "/api/mensura/agenda");
    assert.deepEqual(owner.body.items, []);
  });
});
