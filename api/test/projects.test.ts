// /api/projects: listado con filtros y paginación, detalle con miembros y conteos, alta.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  DEMO_PROJECT,
  MISSING,
  P,
  adminQuery,
  listAll,
  openHarness,
  propertyIdOf,
  type Harness,
} from "./projects.harness.js";

let h: Harness;
let lot6: string;

before(async () => {
  h = await openHarness();
  lot6 = await propertyIdOf(h, "DEMO-LOTE-006");
});
after(async () => {
  await h.close();
});

type ProjectRow = { id: string; project_code: string; property: { property_code: string } | null };
const codes = (body: Record<string, unknown>) =>
  (body.projects as ProjectRow[]).map((p) => p.project_code).sort();

describe("GET /api/projects", () => {
  it("401 sin sesión; 400 con filtros inválidos", async () => {
    assert.equal((await h.call(null, "GET", "/api/projects")).statusCode, 401);
    assert.equal((await h.call(P.admin, "GET", "/api/projects?phase=demolicion")).statusCode, 400);
    assert.equal((await h.call(P.admin, "GET", "/api/projects?propertyId=1")).statusCode, 400);
  });

  it("cada rol ve solo sus expedientes (RLS)", async () => {
    assert.deepEqual(codes((await h.call(P.owner, "GET", "/api/projects")).body), [
      "CDE-DEMO-001",
      "CDE-DEMO-002",
    ]);
    assert.deepEqual(codes((await h.call(P.contractor, "GET", "/api/projects")).body), [
      "CDE-DEMO-001",
    ]);
    const [{ n }] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.projects",
    );
    assert.equal((await listAll(h, P.admin, "/api/projects", "projects")).length, n);
    assert.equal((await listAll(h, P.gobernanza, "/api/projects", "projects")).length, n);
  });

  it("incluye el activo y filtra por fase, estado y activo", async () => {
    const all = await h.call(P.owner, "GET", "/api/projects");
    // Cada expediente activo del propietario está en su propia villa.
    const villaOf = (code: string) =>
      (all.body.projects as ProjectRow[]).find((p) => p.project_code === code)?.property
        ?.property_code;
    assert.equal(villaOf("CDE-DEMO-001"), "DEMO-VILLA-001");
    assert.equal(villaOf("CDE-DEMO-002"), "DEMO-VILLA-004");
    const archived = await listAll<ProjectRow & { phase: string }>(
      h,
      P.admin,
      "/api/projects?phase=archivo",
      "projects",
    );
    assert.ok(archived.length > 4 && archived.every((p) => p.phase === "archivo"));
    const active = await listAll<ProjectRow & { operational_status: string }>(
      h,
      P.admin,
      "/api/projects?status=obra_activa",
      "projects",
    );
    assert.ok(active.some((p) => p.project_code === "CDE-DEMO-001"));
    assert.ok(active.every((p) => p.operational_status === "obra_activa"));
    const byProperty = await h.call(P.admin, "GET", `/api/projects?propertyId=${lot6}`);
    assert.deepEqual(codes(byProperty.body), []);
  });

  it("pagina con cursor sin repetir ni perder expedientes", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const suffix: string = cursor ? `&cursor=${cursor}` : "";
      const res = await h.call(P.admin, "GET", `/api/projects?limit=50${suffix}`);
      seen.push(...(res.body.projects as ProjectRow[]).map((p) => p.id));
      cursor = res.body.nextCursor as string | null;
    } while (cursor);
    const [{ n }] = await adminQuery<{ n: number }>(
      h,
      "select count(*)::int as n from public.projects",
    );
    assert.equal(seen.length, n);
    assert.equal(new Set(seen).size, n);
  });
});

describe("GET /api/projects/:id", () => {
  type Detail = {
    project_code: string;
    property: { property_code: string } | null;
    members: { membership_role: string; display_name: string | null; status: string }[];
    summary: Record<string, number>;
  };

  it("Control ve miembros con nombre y conteos internos", async () => {
    const res = await h.call(P.control, "GET", `/api/projects/${DEMO_PROJECT}`);
    assert.equal(res.statusCode, 200);
    const project = res.body.project as Detail;
    assert.equal(project.property?.property_code, "DEMO-VILLA-001");
    // Las columnas date viajan como YYYY-MM-DD (sin desplazamiento por zona horaria).
    assert.equal((res.body.project as { start_date: string }).start_date, "2026-06-15");
    const contractor = project.members.find((m) => m.membership_role === "contratista");
    assert.equal(contractor?.display_name, "Contratista Demo");
    assert.equal(project.summary.logbook_entries, 2);
    assert.equal(project.summary.open_incidents, 1);
    assert.equal(project.summary.pending_requests, 1);
    assert.equal(project.summary.active_licenses, 1);
  });

  it("el propietario ve el expediente, pero los conteos internos le salen en cero", async () => {
    const res = await h.call(P.owner, "GET", `/api/projects/${DEMO_PROJECT}`);
    assert.equal(res.statusCode, 200);
    const summary = (res.body.project as Detail).summary;
    assert.equal(summary.open_incidents, 0);
    assert.equal(summary.logbook_entries, 0);
    assert.equal(summary.reviews, 0);
    assert.equal(summary.active_licenses, 1, "las licencias sí son visibles para el propietario");
  });

  it("404 si no es visible o no existe; 400 si el id no es uuid", async () => {
    const hist = await h.call(P.admin, "GET", "/api/projects?phase=archivo&limit=1");
    const histId = (hist.body.projects as ProjectRow[])[0]!.id;
    assert.equal((await h.call(P.contractor, "GET", `/api/projects/${histId}`)).statusCode, 404);
    assert.equal((await h.call(P.admin, "GET", `/api/projects/${MISSING}`)).statusCode, 404);
    assert.equal((await h.call(P.admin, "GET", "/api/projects/123")).statusCode, 400);
  });
});

describe("POST /api/projects", () => {
  const body = () => ({
    propertyId: lot6,
    title: "Villa en lote 6",
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });

  it("el propietario abre un expediente sobre su activo (201)", async () => {
    const res = await h.call(P.owner, "POST", "/api/projects", body());
    assert.equal(res.statusCode, 201);
    const project = res.body.project as { id: string; phase: string; project_code: string };
    assert.equal(project.phase, "autorizacion_inicial");
    assert.match(project.project_code, /^DEMO-LOTE-006-\d{4}-\d{4}$/);

    const detail = await h.call(P.owner, "GET", `/api/projects/${project.id}`);
    const members = (
      detail.body.project as { members: { membership_role: string; status: string }[] }
    ).members;
    assert.ok(members.some((m) => m.membership_role === "arquitecto" && m.status === "pending"));
  });

  it("403 si no es el propietario del activo (contratista, Control)", async () => {
    for (const user of [P.contractor, P.control]) {
      assert.equal((await h.call(user, "POST", "/api/projects", body())).statusCode, 403, user);
    }
  });

  it("409 con arquitecto inválido o código duplicado", async () => {
    const architect = await h.call(P.owner, "POST", "/api/projects", {
      ...body(),
      architectEmail: "contractor.demo@costasur.com",
    });
    assert.equal(architect.statusCode, 409);
    const duplicate = await h.call(P.owner, "POST", "/api/projects", {
      ...body(),
      projectCode: "CDE-DEMO-001",
    });
    assert.equal(duplicate.statusCode, 409);
  });

  it("404 con activo inexistente; 400 con datos inválidos; 401 sin sesión", async () => {
    const missing = await h.call(P.owner, "POST", "/api/projects", {
      ...body(),
      propertyId: MISSING,
    });
    assert.equal(missing.statusCode, 404);
    const invalid = await h.call(P.owner, "POST", "/api/projects", { ...body(), projectType: "x" });
    assert.equal(invalid.statusCode, 400);
    const noTitle = await h.call(P.owner, "POST", "/api/projects", { ...body(), title: "   " });
    assert.equal(noTitle.statusCode, 400);
    assert.equal((await h.call(null, "POST", "/api/projects", body())).statusCode, 401);
  });
});

describe("POST /api/projects/:id/tramitadores (R1.4)", () => {
  it("el propietario designa tramitadores; el arquitecto recibe 403; más de dos, 400", async () => {
    const detail = await h.call(P.owner, "GET", `/api/projects/${DEMO_PROJECT}`);
    const members = (
      detail.body.project as {
        members: { user_id: string; membership_role: string; can_submit: boolean }[];
      }
    ).members;
    assert.ok(members.some((m) => m.membership_role === "arquitecto" && m.can_submit));
    const url = `/api/projects/${DEMO_PROJECT}/tramitadores`;
    const ok = await h.call(P.owner, "POST", url, { userIds: [P.owner] });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(
      (ok.body.submitters as { membership_role: string }[]).map((s) => s.membership_role),
      ["propietario"],
    );
    assert.equal(
      (await h.call(P.architect, "POST", url, { userIds: [P.architect] })).statusCode,
      403,
    );
    const many = await h.call(P.owner, "POST", url, {
      userIds: [P.owner, P.architect, P.contractor],
    });
    assert.equal(many.statusCode, 400);
  });

  it("el expediente expone su vía y la versión del Manual", async () => {
    const detail = await h.call(P.owner, "GET", `/api/projects/${DEMO_PROJECT}`);
    const project = detail.body.project as { procedure_track: string; norm_version: string };
    assert.equal(project.procedure_track, "mayor");
    assert.equal(project.norm_version, "CSD-PLD-POL-01.02 VR.4");
  });
});
