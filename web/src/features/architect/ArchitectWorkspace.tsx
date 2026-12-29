import type { ReactNode } from "react";
import { ExecutiveAreasCard, showsExecutiveAreas } from "../phase2/Phase2Cards";
import { BoardCard } from "../board/BoardCard";
import { BoundaryCard } from "../boundary/BoundaryCard";
import { SanctionsCard } from "../sanctions/SanctionsCard";
import {
  DeliveryFormAssistant,
  DeliveryFormSummaryCard,
  showsDeliveryForm,
} from "../delivery-form/DeliveryForm";
import { useProjectDocuments } from "../documents";
import { useModifying } from "../modification/api";
import { ModificationCard } from "../modification/ModificationCard";
import { SolicitudesCard } from "../solicitudes/SolicitudesCard";
import { AuthorizationLetterPanel } from "../owner/AuthorizationLetterPanel";
import { useProjectReviews, type ProjectDetail } from "../projects/api";
import { PhaseRoute } from "../projects/PhaseRoute";
import { StageChecklist } from "../projects/StageChecklist";
import { architectGates } from "./plans";
import { PlanSetPanel } from "./PlanSetPanel";
import { showsPanelSpec } from "../panels/labels";
import { PanelSpecCard } from "../panels/PanelSpecCard";
import type { ReviewRow } from "./reviewStatus";
import { ExpedienteTabs } from "../workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../workspace/ExpedienteWorkspace";
import { usesSlots } from "../workspace/mode";

const GATE_TITLES: Record<string, string> = {
  autorizacion_inicial: "La carta aún debe ser aprobada por Arquitectura",
  anteproyecto: "Puede someter el anteproyecto",
  revision_tecnica: "El anteproyecto está en el Comité de Diseño",
  directorio: "El anteproyecto espera al Directorio de Planificación",
  planos_tecnicos: "Puede someter los planos técnicos",
};

/**
 * Cuerpo del expediente arquitectónico (ADR 0019, 0021): junto a las pestañas, la ruta del
 * expediente; debajo, el visor de planos en tres columnas y, en la pestaña «Trámite», el resto (cierre de etapa,
 * carta, comité, formulario, solicitudes…).
 */
export function ArchitectWorkspace({
  detail,
  aside,
}: {
  detail: ProjectDetail;
  /** Junto a la ruta del expediente: el cambio de expediente. */
  aside?: ReactNode;
}) {
  const { project } = detail;
  const documents = useProjectDocuments(project.id);
  const reviews = useProjectReviews(project.id);
  const reviewRows = reviews.data as ReviewRow[] | undefined;
  const modifying = useModifying(project.id, project.phase);
  const gates = architectGates(project.phase, modifying);
  const slotsView = usesSlots(project.project_type);

  return (
    <>
      {/* [ADR 0021] El visor arriba; el resto del trámite en su pestaña (carga al abrirla). */}
      <ExpedienteTabs
        aside={
          <>
            {aside}
            <PhaseRoute
              phase={project.phase}
              track={project.procedure_track}
              headline={
                GATE_TITLES[project.phase] ?? "El expediente avanzó a la etapa de inicio de obra"
              }
            />
          </>
        }
        viewer={
          slotsView ? <ExpedienteWorkspace projectId={project.id} reviews={reviewRows} /> : null
        }
        sections={[
          {
            id: "tramite",
            content: (
              <>
                <StageChecklist projectId={project.id} />

                {gates.letter && (
                  <AuthorizationLetterPanel
                    projectId={project.id}
                    canUpload={gates.letter}
                    reviews={reviewRows}
                    description="La carta del propietario habilita al arquitecto. Si Arquitectura la devuelve, carga una nueva versión."
                  />
                )}

                <BoardCard projectId={project.id} />

                {showsExecutiveAreas(project) && (
                  <ExecutiveAreasCard
                    projectId={project.id}
                    canDeclare={project.phase === "planos_tecnicos"}
                  />
                )}

                {showsDeliveryForm(project) &&
                  (project.phase === "anteproyecto" ? (
                    <DeliveryFormAssistant projectId={project.id} />
                  ) : (
                    <DeliveryFormSummaryCard projectId={project.id} audience="revision" />
                  ))}

                <ModificationCard projectId={project.id} audience="tramita" />
                <SolicitudesCard projectId={project.id} projectCode={project.project_code} />
                <BoundaryCard projectId={project.id} />
                <SanctionsCard projectId={project.id} canIssue={false} recipients={[]} />
                {showsPanelSpec(project) && <PanelSpecCard projectId={project.id} />}
                {!slotsView && (
                  <PlanSetPanel
                    projectId={project.id}
                    phase={project.phase}
                    projectType={project.project_type}
                    modifying={modifying}
                    documents={documents.data}
                    documentsLoading={documents.isLoading}
                    documentsError={documents.error}
                    reviews={reviewRows}
                  />
                )}
              </>
            ),
          },
        ]}
      />
    </>
  );
}
