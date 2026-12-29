// /api/projects/:id/vigencia, /api/prorrogas y /api/estatus/propuestas (R3.3).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyBaseLogger } from "fastify";
import type { LicenseValidityStatus, PendingExtension, StatusProposal } from "@cde/shared";
import { runDailyChecks } from "../src/jobs/daily-checks.js";
import { DEMO_PROJECT, P, openHarness, registerDoc, type Harness } from "./projects.harness.js";

const URL = `/api/projects/${DEMO_PROJECT}/vigencia`;
let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const plusDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

describe("vigencia y prórroga por la API", () => {
  it("la vigencia de CDE-DEMO-001", async () => {
    const res = await h.call(P.owner, "GET", URL);
    assert.equal(res.statusCode, 200);
    const status = res.body as unknown as LicenseValidityStatus;
    assert.equal(status.license?.license_number, "COSTASUR-LIC-0001");
    assert.deepEqual(status.thresholds, [60, 30, 15]);
  });

  it("pedir, ver en la bandeja del Directorio y aprobar", async () => {
    const status = (await h.call(P.owner, "GET", URL)).body as unknown as LicenseValidityStatus;
    const expires = status.license!.expires_at!;
    const schedule = await registerDoc(h, P.contractor, DEMO_PROJECT, "cronograma", "Cronograma");
    const body = {
      until: plusDays(expires, 60),
      reason: "Retraso por lluvias de octubre",
      scheduleDocumentId: schedule.documentId,
    };
    const prorroga = `${URL}/prorroga`;
    assert.equal(
      (await h.call(P.contractor, "POST", prorroga, { ...body, until: "x" })).statusCode,
      400,
    );
    assert.equal((await h.call(P.architect, "POST", prorroga, body)).statusCode, 403);
    const created = await h.call(P.contractor, "POST", prorroga, body);
    assert.equal(created.statusCode, 201);
    assert.equal(
      (created.body as unknown as LicenseValidityStatus).extensions[0]!.status,
      "pendiente",
    );

    const inbox = (await h.call(P.admin, "GET", "/api/prorrogas")).body
      .extensions as unknown as PendingExtension[];
    const pending = inbox.find((e) => e.project_id === DEMO_PROJECT)!;
    assert.equal(pending.license_number, "COSTASUR-LIC-0001");
    const decide = `/api/prorrogas/${pending.id}/decision`;
    assert.equal((await h.call(P.control, "POST", decide, { approve: true })).statusCode, 403);
    const ok = await h.call(P.admin, "POST", decide, { approve: true, note: "Justificado" });
    assert.equal(ok.statusCode, 200);
    assert.equal((ok.body as unknown as LicenseValidityStatus).license?.expires_at, body.until);
    assert.equal(
      (await h.call(P.admin, "POST", decide, { approve: false, note: "x" })).statusCode,
      409,
    );
  });
});

describe("propuestas de estatus", () => {
  it("Control las ve y decide; el propietario no las ve", async () => {
    const owner = await h.call(P.owner, "GET", "/api/estatus/propuestas");
    assert.deepEqual(owner.body.proposals, []);
    const list = (await h.call(P.control, "GET", "/api/estatus/propuestas")).body
      .proposals as unknown as StatusProposal[];
    assert.ok(list.length > 0);
    const url = `/api/estatus/propuestas/${list[0]!.id}/decision`;
    assert.equal((await h.call(P.owner, "POST", url, { accept: true })).statusCode, 403);
    assert.equal((await h.call(P.control, "POST", url, { accept: false })).statusCode, 409);
    const accepted = await h.call(P.control, "POST", url, { accept: true, note: "Confirmado" });
    assert.equal(accepted.statusCode, 200);
    assert.equal((accepted.body.proposal as { status: string }).status, "aceptada");
    const all = (await h.call(P.control, "GET", "/api/estatus/propuestas?todas=1")).body
      .proposals as unknown as StatusProposal[];
    assert.ok(all.some((p) => p.status === "aceptada"));
  });

  it("la revisión diaria se ejecuta sin sesión y registra el resultado", async () => {
    const logged: unknown[] = [];
    const log = {
      info: (data: unknown) => logged.push(data),
      error: (error: unknown) => logged.push({ error }),
    } as unknown as FastifyBaseLogger;
    await runDailyChecks(log);
    assert.equal(logged.length, 1);
    assert.ok("dailyChecks" in (logged[0] as object), JSON.stringify(logged[0]));
  });
});
