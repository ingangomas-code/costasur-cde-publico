import type { DocumentVersionView } from "@cde/shared";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import {
  annotationBox,
  openCountByPage,
  rectBetween,
  toPdfPoint,
  visibleAnnotations,
} from "./annotations";
import {
  canSubmitVersion,
  decisionRequiresComment,
  filterDocuments,
  MAX_UPLOAD_BYTES,
  sortVersions,
  stageAcceptsCategory,
  titleFromFilename,
  uploadErrorMessage,
  validateDecision,
  validateUploadFile,
  versionOutcome,
  viewerKind,
} from "./logic";
import { nextZoom } from "./pdf/zoom";

function version(overrides: Partial<DocumentVersionView> = {}): DocumentVersionView {
  return {
    id: "v1",
    document_id: "d1",
    version_number: 1,
    original_filename: "plano.pdf",
    mime_type: "application/pdf",
    file_size_bytes: 2048,
    checksum_sha256: "a".repeat(64),
    cde_state: "wip",
    uploaded_by: "u1",
    submitted_at: null,
    reviewed_at: null,
    approved_at: null,
    rejected_at: null,
    rejection_reason: null,
    created_at: "2026-11-01T10:00:00Z",
    ...overrides,
  };
}

describe("validación de carga", () => {
  it("acepta los formatos del contrato sin importar mayúsculas", () => {
    for (const name of ["a.pdf", "b.PNG", "c.jpg", "d.jpeg", "e.docx", "f.DWG", "g.dxf"]) {
      expect(validateUploadFile({ name, size: 10 })).toBeNull();
    }
  });

  it("rechaza extensiones no admitidas, archivos vacíos y los que superan el máximo", () => {
    expect(validateUploadFile({ name: "virus.exe", size: 10 })).toMatch(
      /Formato no admitido \(\.exe\)/,
    );
    expect(validateUploadFile({ name: "sin-extension", size: 10 })).toMatch(/Formato no admitido/);
    expect(validateUploadFile({ name: "vacio.pdf", size: 0 })).toBe("El archivo está vacío.");
    expect(validateUploadFile({ name: "grande.pdf", size: MAX_UPLOAD_BYTES + 1 })).toMatch(
      /máximo es 200 MB/,
    );
    expect(validateUploadFile({ name: "justo.pdf", size: MAX_UPLOAD_BYTES })).toBeNull();
  });

  it("sugiere un título legible a partir del nombre", () => {
    expect(titleFromFilename("plano_electrico-v2.pdf")).toBe("plano electrico v2");
    expect(titleFromFilename(".pdf")).toBe(".pdf");
  });

  it("explica en español los errores 413, 415, 403 y sin conexión", () => {
    expect(uploadErrorMessage(new ApiError(413, "Payload Too Large"))).toMatch(/tamaño máximo/);
    expect(uploadErrorMessage(new ApiError(415, "x"))).toMatch(/extensión no coincide/);
    expect(uploadErrorMessage(new ApiError(403, "No puedes cargar en esta fase"))).toBe(
      "No tienes permiso para cargar este documento en la fase actual del expediente. (No puedes cargar en esta fase).",
    );
    expect(uploadErrorMessage(new ApiError(403, "Error 403"))).toBe(
      "No tienes permiso para cargar este documento en la fase actual del expediente.",
    );
    expect(uploadErrorMessage(new ApiError(0, "x"))).toMatch(/No hay conexión/);
    expect(uploadErrorMessage(new Error("raro"))).toBe("raro");
  });
});

describe("versiones y estados", () => {
  it("ordena de la más nueva a la más antigua", () => {
    const sorted = sortVersions([
      version({ version_number: 1 }),
      version({ version_number: 3 }),
      version({ version_number: 2 }),
    ]);
    expect(sorted.map((item) => item.version_number)).toEqual([3, 2, 1]);
  });

  it("solo deja someter la versión vigente en borrador", () => {
    expect(canSubmitVersion(version({ cde_state: "wip" }), "v1")).toBe(true);
    expect(canSubmitVersion(version({ cde_state: "wip" }), "v2")).toBe(false);
    expect(canSubmitVersion(version({ cde_state: "shared" }), "v1")).toBe(false);
    expect(canSubmitVersion(null, "v1")).toBe(false);
  });

  it("deduce el resultado de revisión", () => {
    expect(versionOutcome(version())).toBe("draft");
    expect(
      versionOutcome(version({ cde_state: "shared", submitted_at: "2026-11-02T00:00:00Z" })),
    ).toBe("in_review");
    expect(
      versionOutcome(version({ cde_state: "published", approved_at: "2026-11-03T00:00:00Z" })),
    ).toBe("approved");
    expect(versionOutcome(version({ cde_state: "archive" }))).toBe("archived");
    const returned = version({
      cde_state: "wip",
      submitted_at: "2026-11-02T00:00:00Z",
      rejected_at: "2026-11-03T00:00:00Z",
    });
    expect(versionOutcome(returned)).toBe("rejected");
    // Devuelta y vuelta a someter: otra vez en revisión.
    expect(
      versionOutcome({ ...returned, cde_state: "shared", submitted_at: "2026-11-04T00:00:00Z" }),
    ).toBe("in_review");
    // Una versión ya sustituida no sigue «en revisión».
    expect(versionOutcome(version({ cde_state: "shared" }), false)).toBe("superseded");
    expect(versionOutcome(version({ approved_at: "2026-11-03T00:00:00Z" }), false)).toBe(
      "approved",
    );
  });

  it("elige el visor por tipo de archivo", () => {
    expect(viewerKind(version())).toBe("pdf");
    expect(viewerKind(version({ original_filename: "a.dxf", mime_type: "image/vnd.dxf" }))).toBe(
      "dxf",
    );
    expect(viewerKind(version({ original_filename: "a.dwg", mime_type: "image/vnd.dwg" }))).toBe(
      "dwg",
    );
    expect(viewerKind(version({ original_filename: "a.png", mime_type: "image/png" }))).toBe(
      "image",
    );
    expect(viewerKind(version({ original_filename: "a.jpg", mime_type: "image/jpeg" }))).toBe(
      "image",
    );
    expect(
      viewerKind(
        version({
          original_filename: "a.docx",
          mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
      ),
    ).toBe("docx");
  });

  it("filtra por categorías, oculta archivados y ordena por actualización", () => {
    const docs = [
      {
        id: "1",
        category: "electrico" as const,
        cde_state: "shared" as const,
        updated_at: "2026-01-01",
      },
      {
        id: "2",
        category: "legal" as const,
        cde_state: "shared" as const,
        updated_at: "2026-03-01",
      },
      {
        id: "3",
        category: "electrico" as const,
        cde_state: "archive" as const,
        updated_at: "2026-02-01",
      },
      {
        id: "4",
        category: "electrico" as const,
        cde_state: "published" as const,
        updated_at: "2026-04-01",
      },
    ];
    expect(filterDocuments(docs, { categories: ["electrico"] }).map((d) => d.id)).toEqual([
      "4",
      "1",
    ]);
    expect(filterDocuments(docs, { showArchived: true }).map((d) => d.id)).toEqual([
      "4",
      "2",
      "3",
      "1",
    ]);
  });
});

describe("revisión", () => {
  it("refleja qué categorías se dictaminan en cada etapa", () => {
    expect(stageAcceptsCategory("autorizacion", "autorizacion")).toBe(true);
    expect(stageAcceptsCategory("autorizacion", "legal")).toBe(false);
    expect(stageAcceptsCategory("anteproyecto", "planta_conjunto")).toBe(true);
    expect(stageAcceptsCategory("planos_tecnicos", "electrico")).toBe(true);
    expect(stageAcceptsCategory("planos_tecnicos", "anteproyecto")).toBe(false);
    expect(stageAcceptsCategory("legal", "licencia")).toBe(true);
  });

  it("exige comentario al devolver, rechazar o comentar", () => {
    expect(decisionRequiresComment("devuelto")).toBe(true);
    expect(decisionRequiresComment("rechazado")).toBe(true);
    expect(decisionRequiresComment("aprobado")).toBe(false);
    expect(validateDecision(null, "")).toBe("Elige una decisión.");
    expect(validateDecision("devuelto", "  ")).toMatch(/obligatorio/);
    expect(validateDecision("rechazado", "Motivo")).toBeNull();
    expect(validateDecision("comentado", "")).toBe("Escribe el comentario.");
    expect(validateDecision("aprobado", "")).toBeNull();
  });
});

describe("geometría de anotaciones", () => {
  const rect = { left: 100, top: 50, width: 400, height: 600 };

  it("convierte el puntero a unidades PDF y lo limita a la página", () => {
    expect(toPdfPoint({ clientX: 300, clientY: 250 }, rect, 2)).toEqual({ x: 100, y: 100 });
    expect(toPdfPoint({ clientX: 0, clientY: 9999 }, rect, 2)).toEqual({ x: 0, y: 300 });
  });

  it("normaliza el rectángulo arrastrado y crea uno por defecto si no hubo arrastre", () => {
    expect(rectBetween({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 60,
    });
    expect(rectBetween({ x: 10, y: 10 }, { x: 11, y: 12 })).toEqual({
      x: 10,
      y: 10,
      width: 120,
      height: 40,
    });
  });

  it("escala la caja y trata comentario, nota y marcador como puntos", () => {
    expect(
      annotationBox({ annotation_type: "rectangle", x: 80, y: 260, width: 160, height: 120 }, 0.5),
    ).toEqual({ left: 40, top: 130, width: 80, height: 60, isPoint: false });
    expect(
      annotationBox({ annotation_type: "note", x: 345, y: 120, width: null, height: null }, 1),
    ).toMatchObject({ left: 345, top: 120, isPoint: true });
  });

  it("filtra por página, oculta archivadas y cuenta las abiertas", () => {
    const items = [
      { page_number: 1, status: "open" as const },
      { page_number: 1, status: "resolved" as const },
      { page_number: 2, status: "archived" as const },
      { page_number: 2, status: "open" as const },
    ];
    expect(visibleAnnotations(items, { page: 2 })).toHaveLength(1);
    expect(visibleAnnotations(items, { showArchived: true })).toHaveLength(4);
    expect([...openCountByPage(items)]).toEqual([
      [1, 1],
      [2, 1],
    ]);
  });

  it("avanza el zoom por pasos desde la escala actual", () => {
    expect(nextZoom(0.86, "in")).toEqual({ mode: "manual", value: 1 });
    expect(nextZoom(0.86, "out")).toEqual({ mode: "manual", value: 0.75 });
    expect(nextZoom(3, "in")).toEqual({ mode: "manual", value: 3 });
    expect(nextZoom(0.5, "out")).toEqual({ mode: "manual", value: 0.25 });
    expect(nextZoom(0.25, "out")).toEqual({ mode: "manual", value: 0.25 });
    // Desde «ajustar» con una lámina A1 (≈ 21 %), acercar va al 25 %.
    expect(nextZoom(0.21, "in")).toEqual({ mode: "manual", value: 0.25 });
  });
});
