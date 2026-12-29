// Pruebas de API con fastify.inject contra Postgres real (seed demo).
// Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { FastifyInstance } from "fastify";
import { pool } from "../src/db.js";
import { buildServer } from "../src/server.js";

const OWNER = "a0000000-0000-4000-8000-000000000003";
const CONTROL = "a0000000-0000-4000-8000-000000000007";

let app: FastifyInstance;

before(async () => {
  process.env.LOG_LEVEL = "silent";
  app = await buildServer();
});

after(async () => {
  await app.close();
  await pool.end();
});

describe("salud y sesión", () => {
  it("GET /api/health responde ok", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().status, "ok");
  });

  it("GET /api/me sin sesión devuelve me = null", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().me, null);
  });

  it("lista las 13 personas demo", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/personas" });
    assert.equal(res.json().personas.length, 13);
  });

  it("entrar como persona fija la cookie y /api/me la reconoce", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      payload: { userId: OWNER },
    });
    assert.equal(login.statusCode, 200);
    const cookie = login.cookies.find((c) => c.name === "cde_persona");
    assert.ok(cookie, "cookie de sesión");
    const me = await app.inject({
      method: "GET",
      url: "/api/me",
      cookies: { cde_persona: cookie.value },
    });
    assert.equal(me.json().me.profile.email, "owner.demo@costasur.com");
  });

  it("rechaza personas inexistentes (404) y cuerpos inválidos (400)", async () => {
    const missing = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      payload: { userId: "00000000-0000-4000-8000-000000000000" },
    });
    assert.equal(missing.statusCode, 404);
    const invalid = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      payload: { userId: "no-es-uuid" },
    });
    assert.equal(invalid.statusCode, 400);
  });

  it("JSON mal formado o cuerpo JSON vacío devuelven 400, no 500", async () => {
    const malformed = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      headers: { "content-type": "application/json" },
      payload: "{no es json",
    });
    assert.equal(malformed.statusCode, 400);
    const empty = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      headers: { "content-type": "application/json" },
      payload: "",
    });
    assert.equal(empty.statusCode, 400);
  });

  it("ignora cookies falsificadas (sin firma válida)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/me",
      cookies: { cde_persona: `${CONTROL}.firma-falsa` },
    });
    assert.equal(res.json().me, null);
  });
});

describe("GET /api/properties (RLS)", () => {
  it("401 sin sesión", async () => {
    const res = await app.inject({ method: "GET", url: "/api/properties" });
    assert.equal(res.statusCode, 401);
  });

  it("el propietario solo ve sus 5 activos", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/properties",
      headers: { "x-cde-user": OWNER },
    });
    const codes = res.json().properties.map((p: { property_code: string }) => p.property_code);
    assert.deepEqual(codes, [
      "DEMO-LOTE-006",
      "DEMO-LOTE-008",
      "DEMO-VILLA-001",
      "DEMO-VILLA-004",
      "DEMO-VILLA-005",
    ]);
  });

  it("Control de Obras ve el inventario completo", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/properties",
      headers: { "x-cde-user": CONTROL },
    });
    // Inventario poblado (seed 03): la primera página va llena y hay más páginas.
    const body = res.json();
    assert.equal(body.properties.length, 50);
    assert.ok(body.nextCursor);
    assert.ok(body.properties.every((p: { owner_user_id: string | null }) => "owner_user_id" in p));
  });
});
