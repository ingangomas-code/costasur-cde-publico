// /api/projects/:id/formulario: Formulario de Entrega digital y takeoff capa 1 (R2.2, 0058).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { DeliveryFormResponse, TakeoffRow } from "@cde/shared";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { storage } from "../src/storage/index.js";
import { P, openHarness, propertyIdOf, registerDoc, type Harness } from "./projects.harness.js";

let h: Harness;
let projectId: string;

// Caso ficticio «Los Limones F-27» (fixtures/costasur/README.md).
const F27 = {
  area_solar_m2: 1850,
  huella_m2: 520,
  construccion_total_m2: 885,
  area_verde_m2: 970,
  rodamiento_m2: 360,
  niveles: 2,
  altura_cumbrera_m: 9.2,
  npt_m: 0.8,
  retiro_frontal_m: 6,
  retiro_posterior_m: 6,
  retiro_lateral_izq_m: 5,
  retiro_lateral_der_m: 5,
  techo_plano_pct: 12,
  pendiente_principal_grados: 25,
  pendiente_secundaria_grados: 18,
  dormitorios: 4,
  estacionamientos: 4,
  estacionamientos_techados: 2,
};

before(async () => {
  h = await openHarness();
  const lot = await propertyIdOf(h, "DEMO-LOTE-006");
  const terrain = await h.call(P.admin, "PATCH", `/api/properties/${lot}/terreno`, {
    sectorId: "los-limones",
  });
  assert.equal(terrain.statusCode, 200);
  const created = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: lot,
    title: "F-27 por la API",
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  projectId = (created.body.project as { id: string }).id;
  await h.call(P.owner, "POST", `/api/projects/${projectId}/autorizacion/confirmar`, {
    professionalId: P.architect,
    scope: "todo",
  });
});
after(async () => {
  await h.close();
});

// Propietaria ficticia del caso F-27.
const OWNER = {
  nombres: "Laura Isabel",
  apellidos: "Méndez Ortiz",
  telefono: "809-555-0142",
  correo: "laura.mendez@ejemplo.test",
  documento: "000-1234567-1",
};

const url = (rest = "") => `/api/projects/${projectId}/formulario${rest}`;

describe("formulario de entrega", () => {
  it("takeoff en vivo del F-27: números, no cadenas, y un solo aviso", async () => {
    const res = await h.call(P.architect, "POST", url("/takeoff"), { data: F27 });
    assert.equal(res.statusCode, 200);
    const rows = res.body.takeoff as TakeoffRow[];
    const total = rows.find((r) => r.rule === "construccion_max")!;
    assert.equal(total.value, 47.8);
    assert.equal(total.limit_value, 45);
    assert.deepEqual(
      rows.filter((r) => r.result !== "cumple").map((r) => r.rule),
      ["construccion_max"],
    );
  });

  it("guardar por partes, someter con 409 si falta algo y 200 al completarlo", async () => {
    const partial: Partial<typeof F27> = { ...F27 };
    delete partial.npt_m;
    assert.equal((await h.call(P.architect, "PATCH", url(), { data: partial })).statusCode, 200);
    const blocked = await h.call(P.architect, "POST", url("/someter"));
    assert.equal(blocked.statusCode, 409);
    assert.match(String(blocked.body.error), /Altura del NPT/);

    await h.call(P.architect, "PATCH", url(), { data: { npt_m: 0.8 } });
    // Sin los datos del propietario (§2) tampoco se somete; los llena el propietario.
    assert.equal((await h.call(P.architect, "POST", url("/someter"))).statusCode, 409);
    assert.equal((await h.call(P.owner, "PATCH", url("/propietario"), OWNER)).statusCode, 200);
    const ok = await h.call(P.architect, "POST", url("/someter"));
    assert.equal(ok.statusCode, 200);

    const read = (await h.call(P.owner, "GET", url())).body as unknown as DeliveryFormResponse;
    assert.ok(read.form?.submitted_at);
    assert.equal(read.form?.takeoff?.find((t) => t.rule === "construccion_max")?.result, "aviso");
    assert.equal(read.takeoff.length, read.form?.takeoff?.length);
  });

  it("400 con campos desconocidos o negativos; 403 a quien no tramita; 404 al ajeno", async () => {
    assert.equal(
      (await h.call(P.architect, "PATCH", url(), { data: { otro: 1 } })).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.architect, "PATCH", url(), { data: { huella_m2: -1 } })).statusCode,
      400,
    );
    assert.equal(
      (await h.call(P.review, "PATCH", url(), { data: { huella_m2: 1 } })).statusCode,
      403,
    );
    assert.equal((await h.call(P.contractor, "GET", url())).statusCode, 404);
  });
});

describe("lectura del PDF 01.01", () => {
  const fixtures = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../fixtures/costasur",
  );

  /** Carga un PDF del repositorio como Formulario de Entrega del expediente (en el almacén). */
  async function uploadForm(file: string) {
    const doc = await registerDoc(
      h,
      P.architect,
      projectId,
      "formulario_entrega",
      "Formulario 01.01",
    );
    const key = `${projectId}/${doc.documentId}/${doc.versionId}_plano.pdf`;
    const temp = await storage.tempPath();
    await copyFile(path.join(fixtures, file), temp);
    await storage.put(key, temp);
    return key;
  }

  it("el PDF del F-27 da los mismos números que el formulario digital", async () => {
    const key = await uploadForm(
      "ejemplos/CSD-PLD-FOR-01.01_ejemplo-ficticio_completo_los-limones-F27.pdf",
    );
    try {
      const res = await h.call(P.architect, "POST", url("/importar"));
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body.data, F27);
      assert.equal((res.body.read as string[]).length, 18);
      assert.equal(res.body.noFields, false);
    } finally {
      await storage.remove(key);
    }
  });

  it("sin formulario cargado: 404", async () => {
    // Villa libre del propietario: una propiedad admite un solo expediente abierto (0084).
    const lot = await propertyIdOf(h, "DEMO-VILLA-005");
    const created = await h.call(P.owner, "POST", "/api/projects", {
      propertyId: lot,
      title: "Sin formulario",
      projectType: "remodelacion",
      architectEmail: "architect.demo@costasur.com",
    });
    const other = (created.body.project as { id: string }).id;
    const res = await h.call(P.owner, "POST", `/api/projects/${other}/formulario/importar`);
    assert.equal(res.statusCode, 404);
  });
});

describe("datos del propietario (§2) por la API", () => {
  it("el arquitecto y Revisión Técnica los ven; Administración General no (sí sabe que faltan o no)", async () => {
    await h.call(P.owner, "PATCH", url("/propietario"), OWNER);
    const arch = await h.call(P.architect, "GET", url("/propietario"));
    assert.equal((arch.body.owner as { nombres: string }).nombres, "Laura Isabel");
    const review = await h.call(P.review, "GET", url("/propietario"));
    assert.ok(review.body.owner);
    const admin = await h.call(P.admin, "GET", url("/propietario"));
    assert.equal(admin.statusCode, 200);
    assert.equal(admin.body.owner, null);
    assert.equal(admin.body.complete, true, "sabe que están llenos, sin verlos");
    assert.doesNotMatch(JSON.stringify(admin.body), /Laura|ejemplo\.test|000-1234567/);
  });

  it("solo el propietario los guarda (403); datos malos, 400", async () => {
    assert.equal((await h.call(P.architect, "PATCH", url("/propietario"), OWNER)).statusCode, 403);
    assert.equal(
      (
        await h.call(P.owner, "PATCH", url("/propietario"), {
          nombres: "Laura",
          apellidos: "Méndez",
        })
      ).statusCode,
      400,
    );
  });
});
