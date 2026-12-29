// Endurecimiento de la API: cabeceras de seguridad, id de petición, límites de tasa y de cuerpo,
// redacción de logs y cierre ordenado. Requiere: npm run db:up && npm run db:reset
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Writable } from "node:stream";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { config } from "../src/config.js";
import { pool } from "../src/db.js";
import { rateBucket } from "../src/lib/rate-limit.js";
import { cspHeaderValue, contentSecurityPolicy } from "../src/lib/security-headers.js";
import { shutdown } from "../src/lib/shutdown.js";
import { buildServer } from "../src/server.js";

const OWNER = "a0000000-0000-4000-8000-000000000003";

let app: FastifyInstance;
const opened: FastifyInstance[] = [];

async function server(options: Parameters<typeof buildServer>[0] = {}) {
  const instance = await buildServer(options);
  opened.push(instance);
  return instance;
}

before(async () => {
  process.env.LOG_LEVEL = "silent";
  app = await server();
});

after(async () => {
  for (const instance of opened) await instance.close();
  await pool.end();
});

describe("cabeceras de seguridad", () => {
  it("aplica la CSP del CDE y las cabeceras de helmet", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(res.statusCode, 200);
    const csp = String(res.headers["content-security-policy"]);
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/, "sin 'unsafe-inline' ni 'unsafe-eval' en scripts");
    assert.match(csp, /style-src [^;]*https:\/\/fonts\.googleapis\.com/);
    assert.match(csp, /font-src [^;]*https:\/\/fonts\.gstatic\.com/);
    // Mapa de Casa de Campo (MapLibre): teselas y fuentes se piden con fetch y se pintan como imagen.
    for (const origin of ["https://tiles.openfreemap.org", "https://server.arcgisonline.com"]) {
      assert.match(csp, new RegExp(`img-src [^;]*${origin.replaceAll(".", "\\.")}`));
      assert.match(csp, new RegExp(`connect-src [^;]*${origin.replaceAll(".", "\\.")}`));
    }
    assert.match(csp, /worker-src 'self' blob:/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.doesNotMatch(csp, /upgrade-insecure-requests/, "no en local (http)");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "SAMEORIGIN");
    assert.equal(res.headers["referrer-policy"], "strict-origin-when-cross-origin");
    assert.equal(res.headers["cross-origin-opener-policy"], "same-origin");
    assert.equal(res.headers["x-powered-by"], undefined);
    assert.equal(res.headers["strict-transport-security"], undefined, "HSTS solo en producción");
  });

  it("la CSP de producción añade upgrade-insecure-requests", () => {
    const value = cspHeaderValue(contentSecurityPolicy({ production: true }));
    assert.match(value, /upgrade-insecure-requests/);
  });

  it("las respuestas de error también llevan las cabeceras", async () => {
    const res = await app.inject({ method: "GET", url: "/api/projects" });
    assert.equal(res.statusCode, 401);
    assert.ok(res.headers["content-security-policy"]);
    assert.ok(res.headers["x-request-id"]);
  });
});

describe("id de petición", () => {
  it("genera un UUID por petición y lo devuelve en x-request-id", async () => {
    const a = await app.inject({ method: "GET", url: "/api/health" });
    const b = await app.inject({ method: "GET", url: "/api/health" });
    assert.match(String(a.headers["x-request-id"]), /^[0-9a-f-]{36}$/);
    assert.notEqual(a.headers["x-request-id"], b.headers["x-request-id"]);
  });

  it("respeta el id de un proxy si es seguro y descarta el que no lo es", async () => {
    const kept = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: { "x-request-id": "proxy-123.abc" },
    });
    assert.equal(kept.headers["x-request-id"], "proxy-123.abc");
    const replaced = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: { "x-request-id": "malo\ninyectado" },
    });
    assert.notEqual(replaced.headers["x-request-id"], "malo\ninyectado");
    assert.match(String(replaced.headers["x-request-id"]), /^[0-9a-f-]{36}$/);
  });
});

describe("límite del cuerpo JSON", () => {
  it(`rechaza con 413 un JSON mayor de ${config.CDE_JSON_BODY_LIMIT_KB} kB`, async () => {
    const big = JSON.stringify({ userId: OWNER, relleno: "x".repeat(300 * 1024) });
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/persona",
      headers: { "content-type": "application/json" },
      payload: big,
    });
    assert.equal(res.statusCode, 413);
    assert.equal(res.json().error, "El cuerpo de la petición es demasiado grande");
  });
});

describe("límites de tasa", () => {
  it("clasifica las peticiones por cubeta", () => {
    const get = { method: "GET", url: "/api/projects", headers: {} };
    const persona = { method: "POST", url: "/api/auth/persona", headers: {} };
    const upload = {
      method: "POST",
      url: "/api/projects/x/documents",
      headers: { "content-type": "multipart/form-data; boundary=abc" },
    };
    assert.equal(rateBucket(get), "general");
    assert.equal(rateBucket({ ...get, url: "/api/auth/personas" }), "general");
    assert.equal(rateBucket(persona), "persona");
    assert.equal(rateBucket({ ...persona, url: "/api/auth/persona?x=1" }), "persona");
    assert.equal(rateBucket(upload), "upload");
  });

  it("los valores por defecto no estorban a la demo ni a las subidas habituales", () => {
    assert.ok(config.CDE_RATE_LIMIT_MAX >= 600, "navegación general");
    assert.ok(config.CDE_RATE_LIMIT_PERSONA_MAX >= 60, "cambio de persona");
    assert.ok(config.CDE_RATE_LIMIT_UPLOAD_MAX >= 10, "subidas");
    assert.ok(config.CDE_RATE_LIMIT_PERSONA_MAX < config.CDE_RATE_LIMIT_MAX);
    assert.ok(config.CDE_RATE_LIMIT_UPLOAD_MAX < config.CDE_RATE_LIMIT_MAX);
  });

  it("POST /api/auth/persona responde 429 al superar su cupo, con Retry-After", async () => {
    const limited = await server({ rateLimits: { persona: 3, general: 100 } });
    for (let i = 0; i < 3; i += 1) {
      const ok = await limited.inject({
        method: "POST",
        url: "/api/auth/persona",
        payload: { userId: OWNER },
      });
      assert.equal(ok.statusCode, 200, `intento ${i + 1}`);
      assert.equal(ok.headers["x-ratelimit-limit"], "3");
    }
    const blocked = await limited.inject({
      method: "POST",
      url: "/api/auth/persona",
      payload: { userId: OWNER },
    });
    assert.equal(blocked.statusCode, 429);
    assert.match(blocked.json().error, /Demasiadas solicitudes/);
    assert.ok(Number(blocked.headers["retry-after"]) > 0);
    assert.ok(blocked.headers["x-request-id"]);

    // La cubeta general es independiente: la navegación sigue funcionando.
    const browse = await limited.inject({
      method: "GET",
      url: "/api/me",
      headers: { "x-cde-user": OWNER },
    });
    assert.equal(browse.statusCode, 200);
  });

  it("las subidas multipart tienen su propio cupo, más estricto", async () => {
    const limited = await server({ rateLimits: { upload: 1, general: 100 } });
    const multipart = {
      method: "POST" as const,
      url: "/api/projects/00000000-0000-4000-8000-000000000000/documents",
      headers: {
        "content-type": "multipart/form-data; boundary=x",
        "x-cde-user": OWNER,
      },
      payload: "--x--\r\n",
    };
    const first = await limited.inject(multipart);
    assert.notEqual(first.statusCode, 429);
    const second = await limited.inject(multipart);
    assert.equal(second.statusCode, 429);
  });

  it("la cubeta general limita el resto de la API y /api/health queda exenta", async () => {
    const limited = await server({ rateLimits: { general: 2 } });
    const hit = () =>
      limited.inject({ method: "GET", url: "/api/me", headers: { "x-cde-user": OWNER } });
    assert.equal((await hit()).statusCode, 200);
    assert.equal((await hit()).statusCode, 200);
    assert.equal((await hit()).statusCode, 429);
    for (let i = 0; i < 4; i += 1) {
      const health = await limited.inject({ method: "GET", url: "/api/health" });
      assert.equal(health.statusCode, 200);
    }
  });

  it("se puede desactivar (CDE_RATE_LIMIT_ENABLED=false)", async () => {
    const unlimited = await server({ rateLimits: { enabled: false, general: 1 } });
    for (let i = 0; i < 3; i += 1) {
      const res = await unlimited.inject({ method: "GET", url: "/api/auth/personas" });
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers["x-ratelimit-limit"], undefined);
    }
  });
});

describe("logs estructurados", () => {
  it("son JSON con reqId y no contienen cookies, identidad ni querystring", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(...String(chunk).split("\n").filter(Boolean));
        callback();
      },
    });
    const previous = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = "info";
    const logged = await server({ logStream: stream });
    process.env.LOG_LEVEL = previous;

    const login = await logged.inject({
      method: "POST",
      url: "/api/auth/persona",
      payload: { userId: OWNER },
    });
    const cookie = login.cookies.find((c) => c.name === "cde_persona");
    assert.ok(cookie);
    await logged.inject({
      method: "GET",
      url: "/api/properties?q=Juan%20P%C3%A9rez",
      headers: { "x-cde-user": OWNER },
      cookies: { cde_persona: cookie.value },
    });
    // Un log que incluya cabeceras por error también sale redactado.
    logged.log.info({ headers: { cookie: "secreto=1", "x-cde-user": OWNER } }, "prueba");

    const text = lines.join("\n");
    assert.ok(lines.length >= 4, "hay líneas de log");
    for (const line of lines) {
      const entry = JSON.parse(line) as { reqId?: string; msg: string };
      if (entry.msg === "incoming request") assert.ok(entry.reqId);
    }
    assert.ok(!text.includes(OWNER), "sin el id de la persona");
    assert.ok(!text.includes(cookie.value), "sin la cookie firmada");
    assert.ok(!text.includes("secreto=1"));
    assert.ok(!text.includes("Juan"), "sin querystring");
    assert.match(text, /"path":"\/api\/properties"/);
    assert.match(text, /\[redactado\]/);
  });
});

describe("cierre ordenado", () => {
  it("cierra Fastify y después el pool de Postgres", async () => {
    const ownPool = new pg.Pool({ connectionString: config.DATABASE_URL_APP, max: 1 });
    await ownPool.query("select 1");
    const instance = await buildServer();
    let closedHook = false;
    instance.addHook("onClose", async () => {
      closedHook = true;
    });
    await instance.ready();
    await shutdown(instance, ownPool);
    assert.ok(closedHook, "Fastify cerró");
    assert.equal(ownPool.ended, true, "pool cerrado");
    assert.equal(ownPool.totalCount, 0, "sin conexiones abiertas");
  });
});

describe("identidad por cabecera (F5)", () => {
  it("fuera del runner de pruebas la cabecera x-cde-user se ignora", async () => {
    const script = [
      "delete process.env.NODE_TEST_CONTEXT;",
      "process.env.LOG_LEVEL='silent';",
      "const { buildServer } = await import('./api/src/server.ts');",
      "const { pool } = await import('./api/src/db.ts');",
      "const app = await buildServer();",
      "const res = await app.inject({ method: 'GET', url: '/api/me', headers: { 'x-cde-user': 'a0000000-0000-4000-8000-000000000001' } });",
      "console.log(JSON.stringify(res.json().me));",
      "await app.close(); await pool.end();",
    ].join("\n");
    const { execFileSync } = await import("node:child_process");
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    delete env.CDE_IDENTITY_HEADER;
    const out = execFileSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", script],
      {
        env,
        encoding: "utf8",
      },
    );
    assert.equal(out.trim().split("\n").at(-1), "null");
  });
});
