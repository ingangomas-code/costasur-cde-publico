// /api/contractor-project-requests: solicitud de proyecto del contratista con revisión
// doble Legal + Control de Obras. La aprobación abre el expediente sobre el activo existente.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { ContractorProjectRequest } from "@cde/shared";
import { MISSING, P, adminQuery, openHarness, type Harness } from "./projects.harness.js";

let h: Harness;

before(async () => {
  h = await openHarness();
});
after(async () => {
  await h.close();
});

const URL = "/api/contractor-project-requests";
const body = (overrides: Record<string, unknown> = {}) => ({
  propertyReference: "DEMO-LOTE-006",
  projectTitle: "Casa de huéspedes",
  // 0085: el solar solo admite obra nueva o limpieza.
  projectType: "obra_nueva",
  ownerName: "Propietario Demo",
  ownerEmail: "owner.demo@costasur.com",
  architectEmail: "architect.demo@costasur.com",
  companyName: "Constructora Demo SRL",
  companyPhone: "809-555-0100",
  workItems: "Cimentación, muros, cubierta y terminaciones.",
  estimatedDuration: "6 meses",
  ...overrides,
});

describe("POST /api/contractor-project-requests", () => {
  it("401 sin sesión; 403 si no es contratista; 400 con datos inválidos", async () => {
    assert.equal((await h.call(null, "POST", URL, body())).statusCode, 401);
    for (const user of [P.owner, P.legal, P.control]) {
      assert.equal((await h.call(user, "POST", URL, body())).statusCode, 403, user);
    }
    assert.equal(
      (await h.call(P.contractor, "POST", URL, body({ ownerEmail: "x" }))).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.contractor, "POST", URL, body({ workItems: "" }))).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.contractor, "POST", URL, body({ projectType: "obra_menor" }))).statusCode,
      400,
    );
  });

  it("el contratista crea la solicitud (201) y no puede duplicarla (409)", async () => {
    const res = await h.call(P.contractor, "POST", URL, body());
    assert.equal(res.statusCode, 201);
    const request = res.body.request as ContractorProjectRequest;
    assert.equal(request.status, "submitted");
    assert.equal(request.requested_by_name, "Contratista Demo");
    assert.equal((await h.call(P.contractor, "POST", URL, body())).statusCode, 409);
    const architect = await h.call(
      P.contractor,
      "POST",
      URL,
      body({ propertyReference: "DEMO-VILLA-001", architectEmail: "legal.demo@costasur.com" }),
    );
    assert.equal(architect.statusCode, 409);
  });
});

describe("GET /api/contractor-project-requests", () => {
  it("lo ven quien solicita, Legal y Control; el propietario y el arquitecto no", async () => {
    for (const user of [P.contractor, P.legal, P.control, P.admin]) {
      const res = await h.call(user, "GET", URL);
      assert.equal((res.body.requests as unknown[]).length, 1, user);
    }
    for (const user of [P.owner, P.architect, P.gobernanza]) {
      const res = await h.call(user, "GET", URL);
      assert.equal(res.statusCode, 200);
      assert.equal((res.body.requests as unknown[]).length, 0, user);
    }
    const filtered = await h.call(P.legal, "GET", `${URL}?status=approved`);
    assert.equal((filtered.body.requests as unknown[]).length, 0);
    assert.equal((await h.call(P.legal, "GET", `${URL}?status=x`)).statusCode, 400);
    assert.equal((await h.call(null, "GET", URL)).statusCode, 401);
  });

  it("GET /:id: 200 para Legal; 404 para quien no la ve o si no existe", async () => {
    const list = await h.call(P.legal, "GET", URL);
    const id = (list.body.requests as ContractorProjectRequest[])[0]!.id;
    assert.equal((await h.call(P.legal, "GET", `${URL}/${id}`)).statusCode, 200);
    assert.equal((await h.call(P.owner, "GET", `${URL}/${id}`)).statusCode, 404);
    assert.equal((await h.call(P.legal, "GET", `${URL}/${MISSING}`)).statusCode, 404);
    assert.equal((await h.call(P.legal, "GET", `${URL}/abc`)).statusCode, 400);
  });
});

describe("POST /api/contractor-project-requests/:id/review", () => {
  let id: string;

  before(async () => {
    const list = await h.call(P.contractor, "GET", URL);
    id = (list.body.requests as ContractorProjectRequest[])[0]!.id;
  });

  const review = (user: string, department: string, decision: string, note?: string) =>
    h.call(user, "POST", `${URL}/${id}/review`, { department, decision, note });

  it("403 por departamento ajeno; 400 inválido; 404 inexistente; 409 rechazo sin motivo", async () => {
    assert.equal((await review(P.control, "legal", "approved")).statusCode, 403);
    assert.equal((await review(P.contractor, "control_obras", "approved")).statusCode, 403);
    assert.equal((await review(P.legal, "finanzas", "approved")).statusCode, 400);
    const missing = await h.call(P.legal, "POST", `${URL}/${MISSING}/review`, {
      department: "legal",
      decision: "approved",
    });
    assert.equal(missing.statusCode, 404);
    assert.equal((await review(P.legal, "legal", "rejected")).statusCode, 409);
  });

  it("Legal y Control aprueban: se abre el expediente y el propietario lo ve", async () => {
    const legal = await review(P.legal, "legal", "approved", "Titularidad verificada.");
    assert.equal(legal.statusCode, 200);
    assert.equal((legal.body.request as ContractorProjectRequest).status, "in_review");

    const control = await review(P.control, "control_obras", "approved", "Empresa en regla.");
    assert.equal(control.statusCode, 200);
    const request = control.body.request as ContractorProjectRequest;
    assert.equal(request.status, "approved");
    assert.ok(request.project_id);
    assert.match(request.project_code ?? "", /^DEMO-LOTE-006-/);

    const owner = await h.call(P.owner, "GET", `/api/projects/${request.project_id}`);
    assert.equal(owner.statusCode, 200);
    assert.equal((owner.body.project as { phase: string }).phase, "autorizacion_inicial");
    const contractor = await h.call(P.contractor, "GET", `/api/projects/${request.project_id}`);
    assert.equal(
      contractor.statusCode,
      404,
      "designado, pero aún no autorizado por el propietario",
    );

    const [membership] = await adminQuery<{ status: string }>(
      h,
      "select status from public.project_members where project_id = $1 and membership_role = 'contratista'",
      [request.project_id],
    );
    assert.equal(membership?.status, "pending");

    assert.equal((await review(P.legal, "legal", "approved")).statusCode, 409);
  });
});
