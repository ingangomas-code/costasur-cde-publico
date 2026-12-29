// /api/properties: inventario con RLS, paginación, alta y corrección con historial.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  MISSING,
  P,
  adminQuery,
  listAll,
  openHarness,
  propertyIdOf,
  type Harness,
} from "./projects.harness.js";

let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

type Row = { id: string; property_code: string };

describe("GET /api/properties", () => {
  it("401 sin sesión", async () => {
    assert.equal((await h.call(null, "GET", "/api/properties")).statusCode, 401);
  });

  it("pagina con cursor y orden estable por código", async () => {
    const first = await h.call(P.control, "GET", "/api/properties?limit=3");
    assert.equal((first.body.properties as Row[]).length, 3);
    assert.ok(first.body.nextCursor);
    const seen = (await listAll<Row>(h, P.control, "/api/properties", "properties")).map(
      (r) => r.property_code,
    );
    const [{ n }] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.properties",
    );
    assert.equal(seen.length, n);
    assert.equal(new Set(seen).size, n);
    assert.deepEqual(seen, [...seen].sort());
  });

  it("400 con limit fuera de rango o cursor inválido", async () => {
    assert.equal((await h.call(P.control, "GET", "/api/properties?limit=101")).statusCode, 400);
    assert.equal((await h.call(P.control, "GET", "/api/properties?cursor=xyz")).statusCode, 400);
  });

  it("los expedientes archivados no se listan en el resumen del activo", async () => {
    const all = await listAll<Row & { projects: unknown[] }>(
      h,
      P.control,
      "/api/properties",
      "properties",
    );
    const villa2 = all.find((p) => p.property_code === "DEMO-VILLA-002");
    assert.deepEqual(villa2?.projects, []);
  });
});

describe("GET /api/properties/:id", () => {
  let villa1: string;

  before(async () => {
    const res = await h.call(P.owner, "GET", "/api/properties");
    villa1 = (res.body.properties as Row[]).find((p) => p.property_code === "DEMO-VILLA-001")!.id;
  });

  it("Control ve expedientes e historial del activo", async () => {
    const res = await h.call(P.control, "GET", `/api/properties/${villa1}`);
    assert.equal(res.statusCode, 200);
    const property = res.body.property as {
      projects: { project_code: string }[];
      history: { event_type: string }[];
    };
    assert.deepEqual(property.projects.map((p) => p.project_code).sort(), ["CDE-DEMO-001"]);
    assert.equal(property.history[0]?.event_type, "created");
  });

  it("el propietario ve su activo pero no el historial interno", async () => {
    const res = await h.call(P.owner, "GET", `/api/properties/${villa1}`);
    assert.equal(res.statusCode, 200);
    assert.deepEqual((res.body.property as { history: unknown[] }).history, []);
  });

  it("404 si no es visible (contratista ajeno al activo) o no existe; 400 si no es uuid", async () => {
    const lot = (await h.call(P.owner, "GET", "/api/properties")).body.properties as Row[];
    const lot6 = lot.find((p) => p.property_code === "DEMO-LOTE-006")!.id;
    assert.equal((await h.call(P.contractor, "GET", `/api/properties/${lot6}`)).statusCode, 404);
    assert.equal((await h.call(P.control, "GET", `/api/properties/${MISSING}`)).statusCode, 404);
    assert.equal((await h.call(P.control, "GET", "/api/properties/abc")).statusCode, 400);
  });
});

describe("POST /api/properties", () => {
  const body = {
    propertyCode: "test-lote-901",
    propertyType: "solar",
    name: "Lote de prueba 901",
    sector: "Expansión Oeste",
    areaM2: 950.5,
  };

  it("Gobernanza da de alta un activo (201) y queda en el historial", async () => {
    const res = await h.call(P.gobernanza, "POST", "/api/properties", body);
    assert.equal(res.statusCode, 201);
    const property = res.body.property as { id: string; property_code: string; area_m2: string };
    assert.equal(property.property_code, "TEST-LOTE-901");
    assert.equal(Number(property.area_m2), 950.5);
    const detail = await h.call(P.gobernanza, "GET", `/api/properties/${property.id}`);
    assert.equal((detail.body.property as { history: unknown[] }).history.length, 1);
  });

  it("409 con código duplicado", async () => {
    const res = await h.call(P.admin, "POST", "/api/properties", body);
    assert.equal(res.statusCode, 409);
  });

  it("403 para roles sin gobierno (propietario, Control de Obras)", async () => {
    for (const user of [P.owner, P.control]) {
      const res = await h.call(user, "POST", "/api/properties", { ...body, propertyCode: "X-902" });
      assert.equal(res.statusCode, 403, user);
    }
  });

  it("400 con datos inválidos o propietario inexistente; 401 sin sesión", async () => {
    const bad = await h.call(P.gobernanza, "POST", "/api/properties", {
      ...body,
      propertyType: "castillo",
    });
    assert.equal(bad.statusCode, 400);
    const ghost = await h.call(P.gobernanza, "POST", "/api/properties", {
      ...body,
      propertyCode: "X-903",
      ownerUserId: MISSING,
    });
    assert.equal(ghost.statusCode, 400);
    assert.equal((await h.call(null, "POST", "/api/properties", body)).statusCode, 401);
  });
});

describe("PATCH /api/properties/:id", () => {
  let lot7: string;

  before(async () => {
    lot7 = await propertyIdOf(h, "DEMO-LOTE-007");
  });

  it("Gobernanza corrige metadata y asigna titular; el historial guarda valor anterior y nuevo", async () => {
    const res = await h.call(P.gobernanza, "PATCH", `/api/properties/${lot7}`, {
      name: "Lote Demo 7 — Corregido",
      address: null,
    });
    assert.equal(res.statusCode, 200);
    assert.equal((res.body.property as { name: string }).name, "Lote Demo 7 — Corregido");
    assert.equal((res.body.property as { address: string | null }).address, null);

    const owner = await h.call(P.gobernanza, "PATCH", `/api/properties/${lot7}`, {
      ownerUserId: P.owner,
    });
    assert.equal(owner.statusCode, 200);

    const detail = await h.call(P.gobernanza, "GET", `/api/properties/${lot7}`);
    const history = (
      detail.body.property as {
        history: { event_type: string; changes: Record<string, { old: unknown; new: unknown }> }[];
      }
    ).history;
    // En el arnés todo ocurre en una transacción (mismo now()): se busca por tipo, no por posición.
    const ownership = history.find((e) => e.event_type === "ownership_change");
    assert.equal(ownership?.changes.owner_user_id?.new, P.owner);
    const correction = history.find((e) => e.event_type === "metadata_correction");
    assert.equal(correction?.changes.name?.new, "Lote Demo 7 — Corregido");
  });

  it("403 si el rol ve el activo pero no puede corregirlo (propietario, Control)", async () => {
    const lot6 = await propertyIdOf(h, "DEMO-LOTE-006");
    assert.equal(
      (await h.call(P.owner, "PATCH", `/api/properties/${lot6}`, { name: "X" })).statusCode,
      403,
    );
    assert.equal(
      (await h.call(P.control, "PATCH", `/api/properties/${lot6}`, { name: "X" })).statusCode,
      403,
    );
  });

  it("404 si no existe; 400 sin campos o con campos inválidos", async () => {
    assert.equal(
      (await h.call(P.gobernanza, "PATCH", `/api/properties/${MISSING}`, { name: "X" })).statusCode,
      404,
    );
    assert.equal(
      (await h.call(P.gobernanza, "PATCH", `/api/properties/${lot7}`, {})).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.gobernanza, "PATCH", `/api/properties/${lot7}`, { latitude: 200 }))
        .statusCode,
      400,
    );
  });

  it("400 al asignar un titular inexistente", async () => {
    const res = await h.call(P.gobernanza, "PATCH", `/api/properties/${lot7}`, {
      ownerUserId: MISSING,
    });
    assert.equal(res.statusCode, 400);
  });
});

describe("terreno y estatus del activo (R1.1)", () => {
  const idOf = (code: string) => propertyIdOf(h, code);

  it("el detalle trae los retiros efectivos y las reglas del sector", async () => {
    const id = await idOf("DEMO-VILLA-003");
    const res = await h.call(P.control, "GET", `/api/properties/${id}`);
    assert.equal(res.statusCode, 200);
    const property = res.body.property as {
      setbacks: { side_m: number; source: string };
      sector_rule: { name: string; typology: string };
    };
    assert.equal(property.sector_rule.name, "Los Mangos");
    assert.equal(property.sector_rule.typology, "T2");
    assert.equal(property.setbacks.side_m, 5);
    assert.equal(property.setbacks.source, "sector");
  });

  it("Legal corrige el terreno; el arquitecto recibe 403 y un campo inválido 400", async () => {
    const id = await idOf("DEMO-LOTE-009");
    const ok = await h.call(P.legal, "PATCH", `/api/properties/${id}/terreno`, {
      cadastralDesignation: "Parcela ficticia 00-F",
      mergedLots: 2,
      adjacentTo: "lago",
    });
    assert.equal(ok.statusCode, 200);
    const property = ok.body.property as { merged_lots: number; adjacent_to: string };
    assert.equal(property.merged_lots, 2);
    assert.equal(property.adjacent_to, "lago");
    const denied = await h.call(P.architect, "PATCH", `/api/properties/${id}/terreno`, {
      lotFrontM: 20,
    });
    assert.equal(denied.statusCode, 403);
    const bad = await h.call(P.legal, "PATCH", `/api/properties/${id}/terreno`, { mergedLots: 9 });
    assert.equal(bad.statusCode, 400);
    const unknownSector = await h.call(P.legal, "PATCH", `/api/properties/${id}/terreno`, {
      sectorId: "no-existe",
    });
    assert.equal(unknownSector.statusCode, 400);
  });

  it("Control de Obras cambia el estatus con motivo; repetirlo da 409", async () => {
    const id = await idOf("DEMO-LOTE-010");
    const body = { buildStatus: "villa", reason: "Vivienda habitable verificada en sitio" };
    const ok = await h.call(P.control, "POST", `/api/properties/${id}/estatus`, body);
    assert.equal(ok.statusCode, 200);
    assert.equal((ok.body.property as { build_status: string }).build_status, "villa");
    assert.equal(
      (await h.call(P.control, "POST", `/api/properties/${id}/estatus`, body)).statusCode,
      409,
    );
    const owner = await h.call(P.owner, "POST", `/api/properties/${id}/estatus`, body);
    assert.equal(owner.statusCode, 403);
    const short = await h.call(P.control, "POST", `/api/properties/${id}/estatus`, {
      buildStatus: "solar",
      reason: "x",
    });
    assert.equal(short.statusCode, 400);
  });
});
