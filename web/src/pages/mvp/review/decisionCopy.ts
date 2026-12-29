import type { DocumentWithCurrent } from "../../../features/documents";
import type { WorkflowStage } from "@cde/shared";
import {
  disciplineDictamen,
  SEAL_DEPARTMENT,
  type ReviewRow,
} from "../../../features/architect/reviewStatus";

interface DecisionCopy {
  approveLabel?: string;
  approveBlockedReason?: string;
  note?: string;
}

/**
 * Qué puede hacer cada revisor sobre el plano (0083). Solo Arquitectura y Diseño sella: un
 * departamento de disciplina da su dictamen «Favorable», y Arquitectura sella el plano cuando
 * ya lo tiene.
 */
export function decisionCopy(
  document: DocumentWithCurrent,
  reviews: ReviewRow[] | undefined,
  stage: WorkflowStage,
  disciplineReviewer: boolean,
): DecisionCopy {
  if (stage !== "planos_tecnicos" && stage !== "modificacion") return {};
  const dictamen = disciplineDictamen(document, reviews ?? []);
  if (!dictamen) return {};
  if (disciplineReviewer) {
    return {
      approveLabel: "Favorable",
      note: `Tu dictamen favorable pasa a ${SEAL_DEPARTMENT}, que sella el plano.`,
    };
  }
  if (dictamen.key !== "favorable") {
    return {
      approveBlockedReason: `Falta el dictamen favorable de ${dictamen.department}. Puedes comentarlo o devolverlo.`,
    };
  }
  return { note: `${dictamen.department} dio dictamen favorable: al aprobar, sellas el plano.` };
}
