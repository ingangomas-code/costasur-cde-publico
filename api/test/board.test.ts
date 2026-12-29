// /api/projects/:id/comite y /directorio: Comité de Diseño → Directorio (R2.3, migración 0060).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { BoardAgendaResponse, BoardStatusResponse } from "@cde/shared";
import { storage } from "../src/storage/index.js";
import {
  P,
  adminQuery,
  completeStageSlots,
  openHarness,
  propertyIdOf,
  type Harness,
  releaseTestProjects,
} from "./projects.harness.js";

let h: Harness;
let lot6: string;
const stored: string[] = [];

before(async () => {
  h = await openHarness();
  lot6 = await propertyIdOf(h, "DEMO-LOTE-006");
});
after(async () => {
  for (const key of stored) await storage.remove(key).catch(() => undefined);
  await h.close();
});

/** Trámite con el anteproyecto aprobado: queda en el Comité de Diseño. */
async function inCommittee(title: string): Promise<string> {
  await releaseTestProjects(h);
  const created = await h.call(P.owner, "POST", "/api/projects", {
    propertyId: lot6,
    title,
    projectType: "obra_nueva",
    architectEmail: "architect.demo@costasur.com",
  });
  const id = (created.body.project as { id: string }).id;
  await h.call(P.owner, "POST", `/api/projects/${id}/autorizacion/confirmar`, {
    professionalId: P.architect,
    scope: "todo",
  });
  // [0087] Cada espacio del anteproyecto cargado (o «no aplica») y aprobado.
  await completeStageSlots(h, id);
  return id;
}

describe("Comité de Diseño", () => {
  it("el expediente queda en el Comité con su sesión; Revisión Técnica recomienda", async () => {
    const id = await inCommittee("Comité por la API");
    const status = (await h.call(P.architect, "GET", `/api/projects/${id}/comite`))
      .body as unknown as BoardStatusResponse;
    assert.equal(status.phase, "revision_tecnica");
    assert.equal(status.open?.stage, "comite");
    assert.equal(status.waitingDays, 0);

    assert.equal(
      (
        await h.call(P.architect, "POST", `/api/projects/${id}/comite/recomendacion`, {
          recommendation: "favorable",
        })
      ).statusCode,
      403,
    );
    assert.equal(
      (
        await h.call(P.review, "POST", `/api/projects/${id}/comite/recomendacion`, {
          recommendation: "condicionada",
        })
      ).statusCode,
      409,
      "condicionada sin condiciones",
    );
    const ok = await h.call(P.review, "POST", `/api/projects/${id}/comite/recomendacion`, {
      recommendation: "condicionada",
      comment: "Reducir el alero norte.",
    });
    assert.equal(ok.statusCode, 200);
    assert.equal((ok.body.project as { phase: string }).phase, "directorio");

    const agenda = (await h.call(P.admin, "GET", "/api/comite/agenda"))
      .body as unknown as BoardAgendaResponse;
    const item = agenda.items.find((i) => i.project_id === id);
    assert.equal(item?.phase, "directorio");
    assert.equal(item?.recommendation, "condicionada");
  });
});

describe("Directorio de Planificación", () => {
  it("aprobar genera la Carta (PDF en el almacén, publicada y visible al propietario)", async () => {
    const id = await inCommittee("Directorio por la API");
    await h.call(P.review, "POST", `/api/projects/${id}/comite/recomendacion`, {
      recommendation: "favorable",
    });
    assert.equal(
      (
        await h.call(P.review, "POST", `/api/projects/${id}/directorio/decision`, {
          decision: "aprobado",
        })
      ).statusCode,
      403,
      "Revisión Técnica no decide por el Directorio",
    );
    const res = await h.call(P.admin, "POST", `/api/projects/${id}/directorio/decision`, {
      decision: "aprobado",
      comment: "Sin observaciones.",
    });
    assert.equal(res.statusCode, 200);
    assert.equal((res.body.project as { phase: string }).phase, "planos_tecnicos");

    const [letter] = await adminQuery<{
      storage_path: string;
      cde_state: string;
      visible: boolean;
    }>(
      h,
      `select dv.storage_path, d.cde_state, d.visible_to_owner as visible
         from public.documents d join public.document_versions dv on dv.id = d.current_version_id
        where d.project_id = $1 and d.category = 'carta_directorio'`,
      [id],
    );
    assert.ok(letter);
    stored.push(letter.storage_path);
    assert.equal(letter.cde_state, "published");
    assert.equal(letter.visible, true);
    const chunks: Buffer[] = [];
    for await (const chunk of storage.stream(letter.storage_path)) chunks.push(chunk as Buffer);
    const pdf = Buffer.concat(chunks).toString("latin1");
    assert.match(pdf, /^%PDF-1\.4/);
    assert.match(pdf, /SIMULACION - NO VALIDO/);
    assert.match(pdf, /Directorio de Planificaci/);
    // El propietario la ve entre sus documentos.
    const owner = await h.call(P.owner, "GET", `/api/projects/${id}/documents`);
    assert.ok(JSON.stringify(owner.body).includes("Carta de aprobación del Directorio"));
  });

  it("devolver exige motivo y vuelve a anteproyecto; fuera del Directorio, 409", async () => {
    const id = await inCommittee("Devuelto por la API");
    assert.equal(
      (
        await h.call(P.admin, "POST", `/api/projects/${id}/directorio/decision`, {
          decision: "aprobado",
        })
      ).statusCode,
      409,
      "todavía está en el Comité",
    );
    await h.call(P.review, "POST", `/api/projects/${id}/comite/recomendacion`, {
      recommendation: "desfavorable",
      comment: "Excede la construcción total.",
    });
    assert.equal(
      (
        await h.call(P.admin, "POST", `/api/projects/${id}/directorio/decision`, {
          decision: "devuelto",
        })
      ).statusCode,
      409,
    );
    const back = await h.call(P.admin, "POST", `/api/projects/${id}/directorio/decision`, {
      decision: "devuelto",
      comment: "Ajustar las áreas.",
    });
    assert.equal((back.body.project as { phase: string }).phase, "anteproyecto");
  });
});
