// Calendario por API: actividades sin solapes, participantes, huecos, supervisor y
// amonestaciones. Las actividades se crean en una semana lejana propia de cada ejecución
// (los datos de API se confirman en la BD) y se cancelan al final para liberar la agenda.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { as, DEMO_PROJECT, MISSING_ID, P, openHarnessC, type HarnessC } from "./helpers-c.js";

let h: HarnessC;
let app: FastifyInstance;

// Lunes fijo: la transacción del arnés se revierte, así que la agenda queda libre en cada ejecución.
const day = "2040-01-02";
const at = (hhmm: string) => `${day}T${hhmm}:00-04:00`;

before(async () => {
  h = await openHarnessC();
  app = h.app;
});
after(async () => {
  await h.close();
});

const post = (persona: string, url: string, payload: Record<string, unknown>) =>
  app.inject({ method: "POST", url, headers: as(persona), payload });
const get = (persona: string | null, url: string) =>
  app.inject({ method: "GET", url, headers: persona ? as(persona) : {} });

const inspection = (overrides: Record<string, unknown> = {}) => ({
  projectId: DEMO_PROJECT,
  supervisorId: P.control,
  activityType: "inspeccion",
  title: "Inspección de estructura",
  startsAt: at("10:00"),
  endsAt: at("11:00"),
  ...overrides,
});

describe("actividades", () => {
  let activityId: string;

  it("Control de Obras programa una inspección (201)", async () => {
    const res = await post(P.control, "/api/calendar/activities", inspection());
    assert.equal(res.statusCode, 201, res.body);
    activityId = res.json().activity.id;
    const activity = res.json().activity;
    assert.equal(activity.status, "scheduled");
    assert.equal(activity.project_code, "CDE-DEMO-001");
    assert.equal(activity.supervisor_name, "Control de Obras Demo");
  });

  it("409 si se solapa con el expediente o el supervisor", async () => {
    const overlap = await post(
      P.control,
      "/api/calendar/activities",
      inspection({ title: "Otra", startsAt: at("10:30"), endsAt: at("11:30") }),
    );
    assert.equal(overlap.statusCode, 409);
    assert.match(overlap.json().error, /Conflicto de calendario/);
  });

  it("400 por datos inválidos, 401 sin sesión, 403 para quien no es personal", async () => {
    const invalid = await post(
      P.control,
      "/api/calendar/activities",
      inspection({ endsAt: "mañana" }),
    );
    assert.equal(invalid.statusCode, 400);
    const anonymous = await app.inject({
      method: "POST",
      url: "/api/calendar/activities",
      payload: inspection(),
    });
    assert.equal(anonymous.statusCode, 401);
    const owner = await post(
      P.owner,
      "/api/calendar/activities",
      inspection({ startsAt: at("15:00"), endsAt: at("16:00") }),
    );
    assert.equal(owner.statusCode, 403);
    const reversed = await post(
      P.control,
      "/api/calendar/activities",
      inspection({ startsAt: at("12:00"), endsAt: at("11:00") }),
    );
    assert.equal(reversed.statusCode, 409);
  });

  it("lista por rango según visibilidad", async () => {
    const range = `from=${encodeURIComponent(at("00:00"))}&to=${encodeURIComponent(at("23:59"))}`;
    const owner = await get(P.owner, `/api/calendar/activities?${range}&projectId=${DEMO_PROJECT}`);
    assert.equal(owner.statusCode, 200);
    assert.ok(owner.json().activities.some((a: { id: string }) => a.id === activityId));
    const governance = await get(P.gobernanza, `/api/calendar/activities?${range}`);
    assert.ok(!governance.json().activities.some((a: { id: string }) => a.id === activityId));
    const tooLong = await get(
      P.control,
      `/api/calendar/activities?from=2040-01-01T00:00:00Z&to=2041-01-01T00:00:00Z`,
    );
    assert.equal(tooLong.statusCode, 400);
  });

  it("detalle con participantes; 404 si no existe o no es visible", async () => {
    const res = await get(P.control, `/api/calendar/activities/${activityId}`);
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().participants[0].participant_role, "organizer");
    assert.equal(
      (await get(P.gobernanza, `/api/calendar/activities/${activityId}`)).statusCode,
      404,
    );
    assert.equal((await get(P.control, `/api/calendar/activities/${MISSING_ID}`)).statusCode, 404);
  });

  it("reprograma (200) y rechaza conflictos (409) y a quien no gestiona (403)", async () => {
    const blocker = await post(
      P.control,
      "/api/calendar/activities",
      inspection({
        title: "Seguimiento",
        activityType: "seguimiento",
        startsAt: at("14:00"),
        endsAt: at("15:00"),
      }),
    );
    assert.equal(blocker.statusCode, 201, blocker.body);
    const url = `/api/calendar/activities/${activityId}/reschedule`;
    const conflict = await post(P.control, url, { startsAt: at("14:30"), endsAt: at("15:30") });
    assert.equal(conflict.statusCode, 409);
    const contractor = await post(P.contractor, url, {
      startsAt: at("08:00"),
      endsAt: at("09:00"),
    });
    assert.equal(contractor.statusCode, 403);
    const ok = await post(P.control, url, { startsAt: at("08:00"), endsAt: at("09:00") });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.json().activity.status, "rescheduled");
  });

  it("invita al propietario, que responde; otros no pueden responder", async () => {
    const invite = await post(P.control, `/api/calendar/activities/${activityId}/participants`, {
      userId: P.owner,
    });
    assert.equal(invite.statusCode, 201, invite.body);
    assert.equal(invite.json().participants.length, 2);
    const duplicate = await post(P.control, `/api/calendar/activities/${activityId}/participants`, {
      userId: P.owner,
    });
    assert.equal(duplicate.statusCode, 409);
    const answer = await post(P.owner, `/api/calendar/activities/${activityId}/response`, {
      response: "accepted",
    });
    assert.equal(answer.statusCode, 200);
    assert.equal(answer.json().participant.response_status, "accepted");
    const stranger = await post(P.electrica, `/api/calendar/activities/${activityId}/response`, {
      response: "accepted",
    });
    assert.equal(stranger.statusCode, 403);
    const badStatus = await post(P.control, `/api/calendar/activities/${activityId}/status`, {
      status: "borrada",
    });
    assert.equal(badStatus.statusCode, 400);
  });
});

describe("huecos y supervisores", () => {
  it("huecos libres que respetan las actividades vigentes", async () => {
    const res = await get(
      P.control,
      `/api/calendar/slots?durationMinutes=60&startDate=${day}&projectId=${DEMO_PROJECT}&supervisorId=${P.control}&limit=20&days=1`,
    );
    assert.equal(res.statusCode, 200, res.body);
    const starts = res.json().slots.map((s: { starts_at: string }) => s.starts_at);
    assert.ok(!starts.includes(new Date(at("08:00")).toISOString()), "08:00 ocupado");
    assert.ok(!starts.includes(new Date(at("14:00")).toISOString()), "14:00 ocupado");
    assert.ok(
      starts.includes(new Date(at("10:00")).toISOString()),
      "10:00 quedó libre al reprogramar",
    );
    assert.equal(
      (await get(P.owner, `/api/calendar/slots?durationMinutes=60&startDate=${day}`)).statusCode,
      403,
    );
    assert.equal(
      (await get(P.control, `/api/calendar/slots?durationMinutes=5&startDate=${day}`)).statusCode,
      400,
    );
  });

  it("lista supervisores solo para el personal", async () => {
    const res = await get(P.control, "/api/calendar/supervisors");
    assert.equal(res.statusCode, 200);
    assert.ok(res.json().supervisors.some((s: { id: string }) => s.id === P.control));
    assert.equal((await get(P.owner, "/api/calendar/supervisors")).statusCode, 403);
  });

  it("asigna supervisor principal (201) y no duplica la asignación (409)", async () => {
    const current = await get(P.control, `/api/projects/${DEMO_PROJECT}/supervisor`);
    assert.equal(current.statusCode, 200);
    const active = current
      .json()
      .assignments.find((a: { status: string }) => a.status === "active");
    if (!active || active.supervisor_id !== P.control) {
      const res = await post(P.control, `/api/projects/${DEMO_PROJECT}/supervisor`, {
        supervisorId: P.control,
        notes: "Responsable de obra",
      });
      assert.equal(res.statusCode, 201, res.body);
    }
    const again = await post(P.control, `/api/projects/${DEMO_PROJECT}/supervisor`, {
      supervisorId: P.control,
    });
    assert.equal(again.statusCode, 409);
    const contractor = await post(P.contractor, `/api/projects/${DEMO_PROJECT}/supervisor`, {
      supervisorId: P.control,
    });
    assert.equal(contractor.statusCode, 403);
    assert.equal((await get(P.control, `/api/projects/${MISSING_ID}/supervisor`)).statusCode, 404);
  });
});

describe("amonestaciones", () => {
  it("borrador → emitida → respondida, visible solo para quien corresponde", async () => {
    const url = `/api/projects/${DEMO_PROJECT}/enforcement-actions`;
    const res = await post(P.control, url, {
      actionType: "amonestacion",
      title: "Acopio fuera de zona",
      description: "Material acopiado en la vía de acceso.",
      recipientId: P.contractor,
    });
    assert.equal(res.statusCode, 201, res.body);
    const id = res.json().action.id;
    assert.equal(res.json().action.recipient_name, "Contratista Demo");

    const draftView = await get(P.contractor, url);
    assert.ok(!draftView.json().actions.some((a: { id: string }) => a.id === id));

    const issue = await post(P.control, `/api/enforcement-actions/${id}/status`, {
      status: "issued",
    });
    assert.equal(issue.statusCode, 200);
    const issuedView = await get(P.contractor, url);
    assert.ok(issuedView.json().actions.some((a: { id: string }) => a.id === id));

    const respond = await post(P.contractor, `/api/enforcement-actions/${id}/status`, {
      status: "responded",
      note: "Material retirado",
    });
    assert.equal(respond.json().action.status, "responded");
    const ownerView = await get(P.owner, url);
    assert.ok(!ownerView.json().actions.some((a: { id: string }) => a.id === id));
  });

  it("400, 403, 404 y 409", async () => {
    const url = `/api/projects/${DEMO_PROJECT}/enforcement-actions`;
    assert.equal(
      (
        await post(P.control, url, {
          actionType: "multa",
          title: "X",
          description: "Y",
          recipientId: P.contractor,
        })
      ).statusCode,
      400,
    );
    assert.equal(
      (
        await post(P.contractor, url, {
          actionType: "amonestacion",
          title: "Autoamonestación",
          description: "No",
          recipientId: P.architect,
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await post(P.control, url, {
          actionType: "amonestacion",
          title: "Al propietario",
          description: "No procede",
          recipientId: P.owner,
        })
      ).statusCode,
      409,
    );
    assert.equal(
      (await post(P.control, `/api/enforcement-actions/${MISSING_ID}/status`, { status: "issued" }))
        .statusCode,
      404,
    );
  });
});
