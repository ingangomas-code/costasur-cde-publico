import { DOCUMENT_CATEGORIES } from "@cde/shared";
import { InterventionRequestCard } from "../../features/governance/InterventionRequestCard";
import {
  ExecutiveAreasCard,
  PermitsCard,
  showsExecutiveAreas,
  showsPermits,
} from "../../features/phase2/Phase2Cards";
import { BoardCard } from "../../features/board/BoardCard";
import {
  DeliveryFormSummaryCard,
  showsDeliveryForm,
} from "../../features/delivery-form/DeliveryForm";
import { AuthorizationEvidenceCard } from "../../features/authorization/AuthorizationEvidence";
import { useParams } from "react-router-dom";
import { useModifying } from "../../features/modification/api";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import { TakeoffAiReviewCard } from "../../features/ai/TakeoffAiReviewCard";
import { ModificationCard } from "../../features/modification/ModificationCard";
import { SolicitudesCard } from "../../features/solicitudes/SolicitudesCard";
import { detailParts } from "../../features/control/projectDetail";
import { DocumentCenter, useProjectDocuments, useWorkspaceFocus } from "../../features/documents";
import { phaseShort } from "../../features/portal/labels";
import { ProjectDetailFrame, ProjectDetailHeader } from "../../features/portal/ProjectDetailFrame";
import type { ProjectDetail } from "../../features/projects/api";
import { PhaseRoute } from "../../features/projects/PhaseRoute";
import {
  isAwaitingDecision,
  reviewStageForPhase,
  approvalEffect,
  STAGE_CATEGORIES,
  STAGE_LABELS,
  stageDocuments,
} from "../../features/review/stages";
import { usePhaseChangeNotice } from "../../features/review/usePhaseChangeNotice";
import { useProjectSlots } from "../../features/workspace/api";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { slotStageOfReview, usesSlots } from "../../features/workspace/mode";
import { ReviewHistory } from "./review/ReviewHistory";
import { StageReviewPanel } from "./review/StageReviewPanel";

/** RevisionTecnicaProjectDetails del MVP: revisión de Arquitectura del expediente. */
export default function RevisionTecnicaProjectDetails() {
  const { id } = useParams();
  return (
    <ProjectDetailFrame
      projectId={id}
      backTo="/revision-tecnica/proyectos"
      backLabel="Volver a revisión"
      loadingLabel="Cargando expediente de revisión…"
    >
      {(detail) => <ReviewWorkspace detail={detail} />}
    </ProjectDetailFrame>
  );
}

function ReviewWorkspace({ detail }: { detail: ProjectDetail }) {
  const { project, property } = detailParts(detail);
  const modifying = useModifying(project.id, project.phase);
  const stage = reviewStageForPhase(project.phase, modifying);
  usePhaseChangeNotice(project.phase);
  // Sin revisión pendiente, se consulta lo que corresponde a la fase: en el Comité y el
  // Directorio, el anteproyecto que deciden; después, los planos técnicos.
  const atBoard = project.phase === "revision_tecnica" || project.phase === "directorio";
  const consulted = atBoard ? STAGE_CATEGORIES.anteproyecto : STAGE_CATEGORIES.planos_tecnicos;
  const categories = [...(stage ? STAGE_CATEGORIES[stage] : consulted)];
  const workspace = useWorkspaceFocus<HTMLElement>();
  const documents = useProjectDocuments(project.id);
  const inWorkspace = new Set(stageDocuments(documents.data ?? [], categories).map((d) => d.id));
  // Abajo solo lo que no está ya en el panel de revisión (carta, formularios, permisos…).
  const otherCategories = DOCUMENT_CATEGORIES.filter((category) => !categories.includes(category));
  // [ADR 0019] Los planos se revisan en el visor de tres columnas, arriba. La carta de
  // autorización (sin espacio) sigue en el panel de revisión de siempre.
  const slots = useProjectSlots(project.id);
  // El mismo visor para todos: con espacios, siempre arriba. Si lo que se dictamina ahora no es
  // un plano (la carta de autorización), su panel va debajo del visor.
  const slotsView = usesSlots(project.project_type);
  const inSlots = slotsView && (!stage || slotStageOfReview(stage) !== null);
  const unassigned = new Set((slots.data?.unassigned ?? []).map((item) => item.id));
  const legacyPending = inSlots
    ? stageDocuments(documents.data ?? [], categories)
        .filter((document) => isAwaitingDecision(document) && unassigned.has(document.id))
        .map((document) => document.id)
    : [];
  const noStageText = `En ${phaseShort(project.phase).toLowerCase()} no hay revisión de Arquitectura pendiente: se muestran ${atBoard ? "los documentos del anteproyecto" : "los planos técnicos"} en consulta.`;
  const reviewPanel = (only?: string[]) => (
    <StageReviewPanel
      project={project}
      stage={stage}
      stageLabel={
        only
          ? "Documentos sin espacio pendientes de dictamen"
          : stage
            ? STAGE_LABELS[stage]
            : phaseShort(project.phase)
      }
      categories={categories}
      approvalEffect={stage ? approvalEffect(stage, project.procedure_track) : undefined}
      noStageText={noStageText}
      selectedId={workspace.selectedId}
      onSelect={workspace.setSelectedId}
      containerRef={workspace.ref}
      only={only}
    />
  );

  return (
    <>
      <ProjectDetailHeader
        backTo="/revision-tecnica/proyectos"
        backLabel="Volver a proyectos"
        eyebrow="Revisión de Arquitectura"
        detail={{ ...detail, property: property as ProjectDetail["property"] }}
      />
      {/* Si lo que se dictamina ahora no es un plano (la carta de autorización), su panel va
          con el visor; sin espacios documentales, solo el panel. */}
      {!slotsView && (
        <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:py-8">
          {reviewPanel()}
          {legacyPending.length > 0 && reviewPanel(legacyPending)}
        </div>
      )}
      <ExpedienteTabs
        aside={<PhaseRoute phase={project.phase} track={project.procedure_track} />}
        viewer={
          slotsView ? (
            <>
              <ExpedienteWorkspace
                projectId={project.id}
                audience="revision"
                review={
                  inSlots
                    ? {
                        stage,
                        noStageText,
                        approvalEffect: stage
                          ? approvalEffect(stage, project.procedure_track)
                          : undefined,
                        categories: stage ? STAGE_CATEGORIES[stage] : [],
                      }
                    : undefined
                }
              />
              {(!inSlots || legacyPending.length > 0) && (
                <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:py-8">
                  {!inSlots && reviewPanel()}
                  {legacyPending.length > 0 && reviewPanel(legacyPending)}
                </div>
              )}
            </>
          ) : null
        }
        sections={[
          {
            id: "tramite",
            content: (
              <>
                {project.phase === "autorizacion_inicial" && (
                  <AuthorizationEvidenceCard projectId={project.id} />
                )}
                <BoardCard projectId={project.id} action="recomendar" />
                {showsExecutiveAreas(project) && (
                  <ExecutiveAreasCard projectId={project.id} canDeclare={false} />
                )}
                {showsDeliveryForm(project) && (
                  <DeliveryFormSummaryCard projectId={project.id} audience="revision" />
                )}
                {showsDeliveryForm(project) && <TakeoffAiReviewCard projectId={project.id} />}
                {showsPermits(project) && <PermitsCard projectId={project.id} canEdit={false} />}
                <ModificationCard projectId={project.id} audience="revision" />
                <SolicitudesCard projectId={project.id} projectCode={project.project_code} />
                <BoundaryCard projectId={project.id} />
                <DocumentCenter
                  projectId={project.id}
                  categories={otherCategories}
                  title="Otros documentos del expediente"
                  onOpenCurrent={(id) => inWorkspace.has(id) && workspace.focus(id)}
                />
                <InterventionRequestCard projectId={project.id} />
              </>
            ),
          },
          { id: "historial", content: <ReviewHistory projectId={project.id} /> },
        ]}
      />
    </>
  );
}
