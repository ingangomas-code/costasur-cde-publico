import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ReviewRow } from "../../../features/architect/reviewStatus";
import type { DocumentWithCurrent } from "../../../features/documents";
import { fakeSession, renderWithProviders } from "../../../test/utils";
import { StageDecisionAside } from "./StageDecisionAside";

const electric = {
  id: "d1",
  project_id: "p1",
  category: "electrico",
  title: "Planos eléctricos",
  description: null,
  cde_state: "shared",
  visible_to_owner: false,
  current_version_id: "v1",
  created_by: "u1",
  created_at: "2026-11-20T10:00:00Z",
  updated_at: "2026-11-20T10:00:00Z",
  current_version: {
    id: "v1",
    document_id: "d1",
    version_number: 1,
    original_filename: "e.pdf",
    mime_type: "application/pdf",
    file_size_bytes: 10,
    checksum_sha256: "a".repeat(64),
    cde_state: "shared",
    uploaded_by: "u1",
    submitted_at: "2026-11-20T10:00:00Z",
    reviewed_at: null,
    approved_at: null,
    rejected_at: null,
    rejection_reason: null,
    created_at: "2026-11-20T10:00:00Z",
  },
} as unknown as DocumentWithCurrent;

const favorable = {
  id: "r1",
  project_id: "p1",
  document_version_id: "v1",
  department_id: "dep-e",
  department_slug: "electrica",
  department_name: "Electricidad",
  reviewer_id: "u9",
  workflow_stage: "planos_tecnicos",
  decision: "aprobado",
  comment: null,
  created_at: "2026-11-21T10:00:00Z",
} as ReviewRow;

function renderAside(disciplineReviewer: boolean, reviews: ReviewRow[] = []) {
  return renderWithProviders(
    <StageDecisionAside
      projectId="p1"
      document={electric}
      reviews={reviews}
      stage="planos_tecnicos"
      noStageText="Sin etapa"
      onDecided={() => undefined}
      disciplineReviewer={disciplineReviewer}
    />,
    { session: fakeSession(disciplineReviewer ? ["electrica"] : ["revision_tecnica"]) },
  );
}

describe("plano de disciplina: dictamen del departamento y sello de Arquitectura (0083)", () => {
  it("sin dictamen favorable, Arquitectura no puede aprobar y sabe por qué; puede devolver", () => {
    renderAside(false);
    expect(screen.getByRole("radio", { name: /Aprobar/ })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Devolver/ })).toBeEnabled();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Falta el dictamen favorable de Electricidad",
    );
  });

  it("con el dictamen favorable, Arquitectura aprueba y sella", () => {
    renderAside(false, [favorable]);
    expect(screen.getByRole("radio", { name: /Aprobar/ })).toBeEnabled();
    expect(screen.getByRole("note")).toHaveTextContent("sellas el plano");
  });

  it("Electricidad da dictamen «Favorable», no aprueba", () => {
    renderAside(true);
    expect(screen.queryByRole("radio", { name: /Aprobar/ })).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Favorable/ })).toBeEnabled();
    expect(screen.getByRole("note")).toHaveTextContent("Arquitectura y Diseño, que sella");
  });
});
