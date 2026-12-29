import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { buildPdf } from "../e2e/support/pdf";

/*
 * Centro documental con PLANOS REALES (láminas A1 de un proyecto aprobado). Los archivos NO se
 * versionan: se leen de CDE_REAL_PLANS_DIR solo en la máquina del autor.
 *   CDE_REAL_PLANS_DIR="C:/…/PLANOS FINALES APROBADOS" npm run audit:plans
 * Recorre un expediente completo sobre DEMO-LOTE-006 y mide subida, integridad, descarga
 * parcial, renderizado en el visor, anotaciones, permisos y cierre automático de etapas.
 * Deja audit-output/real-plans.json y capturas del visor.
 */
const DIR = process.env.CDE_REAL_PLANS_DIR ?? "";
const OUT = "audit-output";
const U = {
  owner: "a0000000-0000-4000-8000-000000000003",
  architect: "a0000000-0000-4000-8000-000000000004",
  review: "a0000000-0000-4000-8000-000000000006",
};
const PLANS = {
  planta: "Planta Catalina 6 Final Aprobada-Modelo.pdf",
  elevaciones: "Elevaciones Catalina 6 Finales Aprobados-Modelo.pdf",
  conjunto: "C6_Modificacion_Acceso_Vehicular.pdf",
  secciones: "La_Catalina_6-Sellados_pag2.pdf",
  duplicado: "La_Catalina_6-Sellados_pag2 1.pdf",
  anexo: "DRIVEWAY.pdf",
  sellados: "La Catalina #6-Sellados_ (1).pdf",
};

test.skip(!DIR || !existsSync(DIR), "Define CDE_REAL_PLANS_DIR con la carpeta de planos reales");

const metrics: Record<string, unknown> = { uploads: [], renders: [], checks: {} };
const sha = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");

async function as(request: APIRequestContext, user: string) {
  const res = await request.post("/api/auth/persona", { data: { userId: user } });
  expect(res.ok(), `entrar como ${user}`).toBeTruthy();
}

async function upload(
  request: APIRequestContext,
  projectId: string,
  file: string,
  category: string,
  title: string,
) {
  const buffer =
    file.endsWith(".pdf") && !existsSync(join(DIR, file))
      ? buildPdf(title)
      : readFileSync(join(DIR, file));
  const started = Date.now();
  const res = await request.post(`/api/projects/${projectId}/documents`, {
    multipart: {
      file: { name: basename(file), mimeType: "application/pdf", buffer },
      category,
      title,
      submit: "true",
    },
    timeout: 120_000,
  });
  const ms = Date.now() - started;
  const body = await res.json();
  (metrics.uploads as unknown[]).push({
    file,
    category,
    status: res.status(),
    mb: +(buffer.length / 1048576).toFixed(2),
    ms,
    mbPerS: +(buffer.length / 1048576 / (ms / 1000)).toFixed(1),
    error: res.ok() ? undefined : body.error,
  });
  expect(res.status(), `${file}: ${body.error ?? ""}`).toBe(201);
  return { documentId: body.document.id as string, versionId: body.version.id as string, buffer };
}

async function review(
  request: APIRequestContext,
  projectId: string,
  versionId: string,
  stage: string,
) {
  const res = await request.post(`/api/projects/${projectId}/reviews`, {
    data: {
      documentVersionId: versionId,
      stage,
      decision: "aprobado",
      comment: "Conforme (auditoría)",
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).project ?? (await res.json());
}

async function phase(request: APIRequestContext, projectId: string) {
  return (await (await request.get(`/api/projects/${projectId}`)).json()).project.phase as string;
}

async function openViewer(page: Page, title: string, pages: number) {
  const row = page
    .getByRole("listitem")
    .filter({ hasText: title })
    .filter({ has: page.getByRole("button", { name: "Ver", exact: true }) })
    .first();
  const started = Date.now();
  await row.getByRole("button", { name: "Ver", exact: true }).click();
  // El documento en revisión ya se muestra arriba (espacio de revisión); el que abre «Ver» en el
  // centro documental es el último visor con ese título.
  const viewers = page.getByRole("region", { name: `Visor: ${title}` });
  const viewer = viewers.last();
  await expect(viewer.getByRole("img", { name: `Página 1 de ${pages}` })).toBeVisible({
    timeout: 60_000,
  });
  const ms = Date.now() - started;
  const heapMb = await page.evaluate(() => {
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return memory ? +(memory.usedJSHeapSize / 1048576).toFixed(1) : null;
  });
  const openViewers = await viewers.count();
  (metrics.renders as unknown[]).push({ title, pages, firstPageMs: ms, heapMb, openViewers });
  return viewer;
}

test("expediente completo con planos reales", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  mkdirSync(`${OUT}/plans`, { recursive: true });
  const request = page.request;
  await page.goto("/");

  // 1. Propietario abre el expediente y sube la carta; Revisión Técnica la aprueba.
  await as(request, U.owner);
  const props = await (await request.get("/api/properties")).json();
  const lot = props.properties.find(
    (p: { property_code: string }) => p.property_code === "DEMO-LOTE-006",
  );
  const created = await request.post("/api/projects", {
    data: {
      propertyId: lot.id,
      title: "Villa Catalina 6 — planos reales",
      projectType: "obra_nueva",
      architectEmail: "architect.demo@costasur.com",
    },
  });
  expect(created.status()).toBe(201);
  const projectId = (await created.json()).project.id as string;
  const letter = await upload(
    request,
    projectId,
    "carta-autorizacion.pdf",
    "autorizacion",
    "Carta de autorización",
  );
  await as(request, U.review);
  await review(request, projectId, letter.versionId, "autorizacion");
  expect(await phase(request, projectId)).toBe("anteproyecto");

  // 2. Arquitecto: hojas reales del anteproyecto (una a una y dos en paralelo).
  await as(request, U.architect);
  const planta = await upload(
    request,
    projectId,
    PLANS.planta,
    "planta_nivel",
    "Planta arquitectónica Catalina 6",
  );
  const elevaciones = await upload(
    request,
    projectId,
    PLANS.elevaciones,
    "elevaciones",
    "Elevaciones Catalina 6",
  );
  const secciones = await upload(
    request,
    projectId,
    PLANS.secciones,
    "secciones",
    "Secciones Catalina 6",
  );
  const [conjunto, anexo] = await Promise.all([
    upload(
      request,
      projectId,
      PLANS.conjunto,
      "planta_conjunto",
      "Planta de conjunto — acceso vehicular",
    ),
    upload(request, projectId, PLANS.anexo, "anexos", "Anexo — driveway"),
  ]);

  // 3. Versión idéntica (mismos bytes que la v1): ¿la detecta el sistema?
  const dup = readFileSync(join(DIR, PLANS.duplicado));
  const dupRes = await request.post(`/api/documents/${secciones.documentId}/versions`, {
    multipart: {
      file: { name: PLANS.duplicado, mimeType: "application/pdf", buffer: dup },
      submit: "true",
    },
  });
  const dupBody = await dupRes.json();
  (metrics.checks as Record<string, unknown>).duplicateVersion = {
    sameBytesAsV1: sha(dup) === sha(secciones.buffer),
    status: dupRes.status(),
    accepted: dupRes.status() === 201,
    message: dupBody.error,
  };
  const seccionesVersion = dupRes.ok() ? (dupBody.version.id as string) : secciones.versionId;

  // 4. Integridad: descarga completa = sha256 del archivo original; descarga parcial (Range).
  const integrity: unknown[] = [];
  for (const [name, item] of Object.entries({ planta, elevaciones, conjunto, anexo })) {
    const full = await request.get(`/api/document-versions/${item.versionId}/file`);
    const body = await full.body();
    const range = await request.get(`/api/document-versions/${item.versionId}/file`, {
      headers: { Range: "bytes=0-1023" },
    });
    integrity.push({
      name,
      status: full.status(),
      sha256Ok: sha(body) === sha(item.buffer),
      contentType: full.headers()["content-type"],
      rangeStatus: range.status(),
      rangeBytes: (await range.body()).length,
    });
  }
  (metrics.checks as Record<string, unknown>).integrity = integrity;

  // 5. Revisión Técnica: qué falta, aprobaciones y cierre automático del anteproyecto.
  await as(request, U.review);
  const before = await (await request.get(`/api/projects/${projectId}/stage-missing`)).json();
  for (const item of [planta, elevaciones, conjunto, anexo]) {
    await review(request, projectId, item.versionId, "anteproyecto");
  }
  const beforeLast = await phase(request, projectId);
  await review(request, projectId, seccionesVersion, "anteproyecto");
  (metrics.checks as Record<string, unknown>).anteproyecto = {
    missingBefore: before.missing,
    phaseBeforeLastApproval: beforeLast,
    phaseAfter: await phase(request, projectId),
  };
  expect(await phase(request, projectId)).toBe("planos_tecnicos");

  // 6. Juego sellado completo (7 láminas A1, 11 MB) como plano arquitectónico.
  await as(request, U.architect);
  const sellados = await upload(
    request,
    projectId,
    PLANS.sellados,
    "arquitectonico",
    "Juego sellado Catalina 6",
  );
  await as(request, U.review);

  // 7. Visor: renderizado real de cada lámina, anotación en la página 3 del juego sellado.
  await page.goto(`/revision-tecnica/proyectos/${projectId}`);
  for (const [title, pages] of [
    ["Planta arquitectónica Catalina 6", 1],
    ["Elevaciones Catalina 6", 1],
    ["Juego sellado Catalina 6", 7],
  ] as const) {
    const viewer = await openViewer(page, title, pages);
    await viewer.screenshot({ path: `${OUT}/plans/${title.replace(/\W+/g, "_")}.png` });
  }
  const note = await request.post(`/api/document-versions/${sellados.versionId}/annotations`, {
    data: {
      pageNumber: 3,
      annotationType: "comment",
      x: 40,
      y: 30,
      content: "Auditoría: verificar cota de nivel de piso terminado.",
      visibility: "internal",
    },
  });
  (metrics.checks as Record<string, unknown>).annotationPage3 = note.status();

  await review(request, projectId, sellados.versionId, "planos_tecnicos");
  (metrics.checks as Record<string, unknown>).planosTecnicos = {
    phaseAfter: await phase(request, projectId),
  };

  // 8. Propietario: solo ve la carta (visible) y nada interno; no descarga láminas internas.
  await as(request, U.owner);
  const ownerDocs = await (
    await request.get(`/api/projects/${projectId}/documents?limit=100`)
  ).json();
  const internal = await request.get(`/api/document-versions/${sellados.versionId}/file`);
  (metrics.checks as Record<string, unknown>).owner = {
    visibleTitles: (ownerDocs.documents ?? []).map((d: { title: string }) => d.title),
    internalFileStatus: internal.status(),
  };
  expect(internal.status()).toBe(404);

  writeFileSync(`${OUT}/real-plans.json`, JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics, null, 2));
});
