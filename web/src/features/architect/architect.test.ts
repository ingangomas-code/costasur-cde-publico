import type { DocumentCategory } from "@cde/shared";
import { describe, expect, it } from "vitest";
import type { DocumentWithCurrent } from "../documents/api";
import {
  ANTEPROJECT_SHEETS,
  TECHNICAL_SHEETS,
  architectGates,
  canUploadSheet,
  extraDocuments,
  extraSheet,
  matchSheets,
} from "./plans";
import { disciplineDictamen, documentReviewStatus, type ReviewRow } from "./reviewStatus";

const doc = (
  id: string,
  category: DocumentCategory,
  title: string,
  version: Partial<NonNullable<DocumentWithCurrent["current_version"]>> | null = {},
): DocumentWithCurrent => ({
  id,
  project_id: "p1",
  category,
  title,
  description: null,
  cde_state: "shared",
  visible_to_owner: true,
  current_version_id: version ? `${id}-v` : null,
  created_by: "u1",
  created_at: "2026-11-01T10:00:00Z",
  updated_at: "2026-11-01T10:00:00Z",
  current_version: version
    ? {
        id: `${id}-v`,
        document_id: id,
        version_number: 1,
        original_filename: "a.pdf",
        mime_type: "application/pdf",
        file_size_bytes: 10,
        checksum_sha256: "x",
        cde_state: "shared",
        uploaded_by: "u1",
        submitted_at: "2026-11-01T10:00:00Z",
        reviewed_at: null,
        approved_at: null,
        rejected_at: null,
        rejection_reason: null,
        created_at: "2026-11-01T10:00:00Z",
        ...version,
      }
    : null,
});

const review = (versionId: string, decision: ReviewRow["decision"], at: string, comment = "") =>
  ({
    id: `${versionId}-${at}`,
    project_id: "p1",
    document_version_id: versionId,
    department_id: "d1",
    reviewer_id: "u2",
    workflow_stage: "anteproyecto",
    decision,
    comment,
    created_at: at,
  }) as ReviewRow;

describe("gates del arquitecto (reflejan app.can_upload_category)", () => {
  it("la carta solo en autorización inicial", () => {
    expect(architectGates("autorizacion_inicial").letter).toBe(true);
    expect(architectGates("anteproyecto").letter).toBe(false);
  });

  it("anteproyecto, memoria y planos técnicos según la fase", () => {
    const sheet = (key: string) =>
      [...ANTEPROJECT_SHEETS, ...TECHNICAL_SHEETS].find((s) => s.key === key)!;
    expect(canUploadSheet(sheet("planta_conjunto"), "anteproyecto")).toBe(true);
    expect(canUploadSheet(sheet("planta_conjunto"), "planos_tecnicos")).toBe(false);
    expect(canUploadSheet(sheet("memoria_descriptiva"), "planos_tecnicos")).toBe(true);
    expect(canUploadSheet(sheet("electrico"), "anteproyecto")).toBe(false);
    expect(canUploadSheet(sheet("electrico"), "planos_tecnicos")).toBe(true);
    expect(canUploadSheet(sheet("electrico"), "inicio_obra")).toBe(false);
    // Paisajismo: opcional en anteproyecto y obligatorio en planos técnicos.
    expect(canUploadSheet(sheet("paisajismo_anteproyecto"), "anteproyecto")).toBe(true);
    expect(canUploadSheet(sheet("paisajismo"), "planos_tecnicos")).toBe(true);
    expect(canUploadSheet(sheet("formulario_entrega"), "anteproyecto")).toBe(true);
    expect(canUploadSheet(sheet("formulario_entrega"), "planos_tecnicos")).toBe(false);
  });

  it("la pestaña de planos técnicos se abre desde planos técnicos", () => {
    expect(architectGates("anteproyecto").technicalVisible).toBe(false);
    expect(architectGates("planos_tecnicos").technicalVisible).toBe(true);
    expect(architectGates("obra_activa").technicalVisible).toBe(true);
  });

  it("las hojas solo usan categorías que existen en la BD", () => {
    const allowed = [
      "modelo_bim",
      "anteproyecto",
      "planta_conjunto",
      "planta_nivel",
      "elevaciones",
      "secciones",
      "curvas_nivel",
      "memoria_descriptiva",
      "arquitectonico",
      "estructural",
      "electrico",
      "hidrosanitario",
      "climatizacion",
      "paisajismo",
      "formulario_entrega",
      "calculo_areas",
      "planta_techos",
      "materiales_fachada",
      "perspectivas",
      "equipos_auxiliares",
      "contexto_colindantes",
    ];
    for (const sheet of [...ANTEPROJECT_SHEETS, ...TECHNICAL_SHEETS])
      expect(allowed).toContain(sheet.category);
  });
});

describe("hojas predefinidas", () => {
  it("reconoce las plantas por nivel por el título y deja el resto como otras hojas", () => {
    const documents = [
      doc("a", "planta_nivel", "Planta arquitectónica · 2do nivel"),
      doc("b", "planta_nivel", "Plantas generales"),
      doc("c", "planta_conjunto", "Implantación"),
      doc("d", "anexos", "Render"),
      doc("e", "electrico", "Eléctrico"),
    ];
    const rows = matchSheets(ANTEPROJECT_SHEETS, documents);
    const byKey = Object.fromEntries(rows.map((row) => [row.sheet.key, row.document?.id ?? null]));
    expect(byKey.planta_nivel_2).toBe("a");
    expect(byKey.planta_nivel_1).toBeNull();
    expect(byKey.planta_conjunto).toBe("c");
    expect(extraDocuments("anteproyecto", documents).map((d) => d.id)).toEqual(["b", "d"]);
  });

  it("una hoja extra lleva el título del documento y su categoría, para tener su sello de estado", () => {
    const sheet = extraSheet(doc("d", "anexos", "Render"));
    expect(sheet).toMatchObject({ key: "d", label: "Render", category: "anexos" });
  });
});

describe("estado de revisión por documento", () => {
  it("sin archivo: pendiente", () => {
    expect(documentReviewStatus(null).key).toBe("pending_upload");
    expect(documentReviewStatus(doc("x", "anteproyecto", "A", null)).key).toBe("pending_upload");
  });

  it("sometido: en revisión; publicado: aprobado", () => {
    expect(documentReviewStatus(doc("x", "anteproyecto", "A")).key).toBe("in_review");
    expect(
      documentReviewStatus(doc("x", "anteproyecto", "A", { cde_state: "published" })).key,
    ).toBe("approved");
  });

  it("devuelto: pide nueva versión con el comentario de la última revisión", () => {
    const document = doc("x", "anteproyecto", "A", { cde_state: "wip", rejected_at: "t" });
    const status = documentReviewStatus(document, [
      review("x-v", "comentado", "2026-11-02T10:00:00Z", "viejo"),
      review("x-v", "devuelto", "2026-11-03T10:00:00Z", "Ajustar retiros"),
      review("otra", "aprobado", "2026-11-04T10:00:00Z"),
    ]);
    expect(status).toMatchObject({
      key: "returned",
      needsNewVersion: true,
      comment: "Ajustar retiros",
    });
  });

  it("sin revisiones visibles (propietario) se deduce del estado de la versión", () => {
    const status = documentReviewStatus(
      doc("x", "autorizacion", "Carta", { cde_state: "wip", rejection_reason: "Falta firma" }),
    );
    expect(status.key).toBe("draft");
    const returned = documentReviewStatus(
      doc("x", "autorizacion", "Carta", {
        cde_state: "wip",
        rejected_at: "t",
        rejection_reason: "Falta firma",
      }),
    );
    expect(returned).toMatchObject({ key: "returned", comment: "Falta firma" });
  });

  it("plano de disciplina: dictamen del departamento y luego el sello (0083)", () => {
    const electric = doc("e", "electrico", "Eléctrico");
    const dictamen = (decision: ReviewRow["decision"]) => ({
      ...review("e-v", decision, "2026-11-02T10:00:00Z"),
      department_slug: "electrica",
    });
    expect(disciplineDictamen(electric, [])).toMatchObject({
      key: "pending",
      department: "Electricidad",
    });
    expect(documentReviewStatus(electric, []).key).toBe("in_review");
    expect(disciplineDictamen(electric, [dictamen("aprobado")])?.key).toBe("favorable");
    expect(documentReviewStatus(electric, [dictamen("aprobado")]).key).toBe("awaiting_seal");
    // Sin revisiones visibles (propietario) no hay indicador de dictamen.
    expect(disciplineDictamen(electric, undefined)).toBeNull();
    // Los planos sin disciplina no llevan dictamen.
    expect(disciplineDictamen(doc("a", "arquitectonico", "Arq"), [])).toBeNull();
  });

  it("con comentarios sigue en revisión", () => {
    const status = documentReviewStatus(doc("x", "anteproyecto", "A"), [
      review("x-v", "comentado", "2026-11-02T10:00:00Z", "Revisar cota"),
    ]);
    expect(status).toMatchObject({ key: "commented", needsNewVersion: false });
  });
});
