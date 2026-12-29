// /api/kb: base de conocimiento normativa (ADR 0008). Lectura con sesión; sin escritura.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { P, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

describe("GET /api/kb/sectores", () => {
  it("401 sin sesión", async () => {
    assert.equal((await h.call(null, "GET", "/api/kb/sectores")).statusCode, 401);
  });

  it("el propietario ve los 33 sectores con su tipología", async () => {
    const res = await h.call(P.owner, "GET", "/api/kb/sectores");
    assert.equal(res.statusCode, 200);
    const sectors = res.body.sectors as { id: string; typology: string }[];
    assert.equal(sectors.length, 33);
    assert.ok(sectors.every((s) => /^T[1-4]$/.test(s.typology)));
  });

  it("detalle de Los Limones: T1, 10 m, retiro lateral 5 m; 404 si no existe", async () => {
    const res = await h.call(P.architect, "GET", "/api/kb/sectores/los-limones");
    assert.equal(res.statusCode, 200);
    const sector = res.body.sector as Record<string, string>;
    assert.equal(sector.typology, "T1");
    assert.equal(Number(sector.max_height_m), 10);
    assert.equal(Number(sector.setback_side_m), 5);
    assert.equal((await h.call(P.architect, "GET", "/api/kb/sectores/no-existe")).statusCode, 404);
    assert.equal((await h.call(P.architect, "GET", "/api/kb/sectores/NO_VALE")).statusCode, 400);
  });
});

describe("GET /api/kb/buscar", () => {
  it("cita documento, sección y página, con el Manual 2026 primero", async () => {
    const res = await h.call(P.owner, "GET", "/api/kb/buscar?q=cerco%20perimetral");
    assert.equal(res.statusCode, 200);
    const hits = res.body.hits as { document_code: string; section: string; page: number }[];
    assert.ok(hits.length > 0);
    assert.equal(hits[0]?.document_code, "CSD-PLD-POL-01.02");
    assert.equal(hits[0]?.section, "7.3");
    assert.ok((hits[0]?.page ?? 0) > 0);
  });

  it("400 con una consulta demasiado corta", async () => {
    assert.equal((await h.call(P.owner, "GET", "/api/kb/buscar?q=a")).statusCode, 400);
  });
});

describe("GET /api/kb/infracciones", () => {
  it("38 infracciones con monto de referencia y la regla de reincidencia", async () => {
    const res = await h.call(P.control, "GET", "/api/kb/infracciones");
    assert.equal(res.statusCode, 200);
    assert.equal((res.body.infractions as unknown[]).length, 38);
    assert.equal((res.body.rules as { reincidencia_factor: number }).reincidencia_factor, 2);
  });
});

describe("POST /api/kb/evaluar-densidad", () => {
  it("caso ficticio F-27: avisa por construcción total y deja someter", async () => {
    const res = await h.call(P.architect, "POST", "/api/kb/evaluar-densidad", {
      lotAreaM2: 1850,
      footprintM2: 520,
      totalConstructionM2: 885,
      greenAreaM2: 970,
      pavingAreaM2: 360,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.hasWarnings, true);
    const checks = res.body.checks as { rule: string; result: string }[];
    assert.deepEqual(
      checks.filter((c) => c.result === "aviso").map((c) => c.rule),
      ["construccion_max"],
    );
  });

  it("400 sin área de solar o con más de 4 solares", async () => {
    const bad = await h.call(P.architect, "POST", "/api/kb/evaluar-densidad", { lots: 2 });
    assert.equal(bad.statusCode, 400);
    const many = await h.call(P.architect, "POST", "/api/kb/evaluar-densidad", {
      lotAreaM2: 1000,
      lots: 5,
    });
    assert.equal(many.statusCode, 400);
  });
});

describe("biblioteca de normativa (R1.5)", () => {
  it("lista la normativa y las plantillas en blanco; el Manual 2026 primero", async () => {
    const res = await h.call(P.owner, "GET", "/api/kb/documentos");
    assert.equal(res.statusCode, 200);
    const docs = res.body.documents as { code: string; kind: string; prevails: boolean }[];
    assert.equal(docs[0]?.code, "CSD-PLD-POL-01.02");
    assert.equal(docs[0]?.prevails, true);
    assert.deepEqual(
      docs
        .filter((d) => d.kind === "plantilla")
        .map((d) => d.code)
        .sort(),
      ["CDE-CARTA-AUTORIZACION", "CSD-PLD-FOR-01.01", "CSD-PLD-FOR-01.05"],
    );
  });

  it("sirve el PDF; 404 si no existe; 401 sin sesión", async () => {
    const res = await h.app.inject({
      method: "GET",
      url: "/api/kb/documentos/CSD-PLD-FOR-01.01/archivo",
      headers: { "x-cde-user": P.architect },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["content-type"], "application/pdf");
    assert.equal(res.rawPayload.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(
      (await h.call(P.architect, "GET", "/api/kb/documentos/NO-EXISTE/archivo")).statusCode,
      404,
    );
    assert.equal(
      (await h.call(null, "GET", "/api/kb/documentos/CSD-PLD-FOR-01.01/archivo")).statusCode,
      401,
    );
  });
});
