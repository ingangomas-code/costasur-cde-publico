import { useParams } from "react-router-dom";
import { useModifying } from "../../features/modification/api";
import type { PageProps } from "../../app/pages";
import { activeMembers, detailParts } from "../../features/control/projectDetail";
import { DocumentCenter, useProjectDocuments, useWorkspaceFocus } from "../../features/documents";
import { isAwaitingDecision, stageDocuments } from "../../features/review/stages";
import { useProjectSlots } from "../../features/workspace/api";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { slotStageOfReview, usesSlots } from "../../features/workspace/mode";
import { phaseShort, statusLabel } from "../../features/portal/labels";
import { ExpedienteHeader } from "../../features/portal/ExpedienteHeader";
import { ProjectDetailFrame } from "../../features/portal/ProjectDetailFrame";
import { PageContainer } from "../../features/portal/PageLayout";
import type { ProjectDetail } from "../../features/projects/api";
import { formatDate } from "../../features/projects/labels";
import { PhaseRoute } from "../../features/projects/PhaseRoute";
import {
  departmentConfig,
  departmentReviewStage,
  type DepartmentConfig,
} from "../../features/review/departments";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import { PanelSpecCard } from "../../features/panels/PanelSpecCard";
import { showsPanelSpec } from "../../features/panels/labels";
import { showsSurvey } from "../../features/survey/labels";
import { SurveyCard } from "../../features/survey/SurveyCard";
import { ErrorState } from "../../ui";
import { DepartmentWorksView } from "./department/DepartmentWorksView";
import { ReviewHistory } from "./review/ReviewHistory";
import { StageReviewPanel } from "./review/StageReviewPanel";

/** DepartmentProjectDetails del MVP: dictamen del departamento sobre un expediente. */
export default function DepartmentProjectDetails({ department = "", deptKey = "" }: PageProps) {
  const { id } = useParams();
  const back = `/${deptKey}/proyectos`;
  const config = departmentConfig(deptKey);
  return (
    <ProjectDetailFrame
      projectId={id}
      backTo={back}
      backLabel={`Volver a Proyectos (${department})`}
      loadingLabel="Cargando expediente…"
    >
      {(detail) =>
        config ? (
          <DepartmentWorkspace
            detail={detail}
            config={config}
            department={department}
            back={back}
          />
        ) : (
          <PageContainer>
            <ErrorState error={null} title="Departamento no reconocido." />
          </PageContainer>
        )
      }
    </ProjectDetailFrame>
  );
}

interface WorkspaceProps {
  detail: ProjectDetail;
  config: DepartmentConfig;
  department: string;
  back: string;
}

function DepartmentWorkspace({ detail, config, department, back }: WorkspaceProps) {
  const { project, property, members } = detailParts(detail);
  const modifying = useModifying(project.id, project.phase);
  const stage = departmentReviewStage(config, project.phase, modifying);
  const workspace = useWorkspaceFocus<HTMLElement>();
  const documents = useProjectDocuments(project.id);
  const slots = useProjectSlots(project.id);
  const slotsView = usesSlots(project.project_type);
  // [ADR 0019] Las disciplinas dictaminan sus planos en el visor de tres columnas. Legal revisa
  // documentos sin espacio (carta, títulos): su panel de siempre, con los planos de consulta.
  const reviewsInViewer =
    slotsView &&
    config.kind === "review" &&
    config.key !== "legal" &&
    (!stage || slotStageOfReview(stage) !== null);
  const unassigned = new Set((slots.data?.unassigned ?? []).map((item) => item.id));
  const legacyPending = reviewsInViewer
    ? stageDocuments(documents.data ?? [], config.categories)
        .filter((document) => isAwaitingDecision(document) && unassigned.has(document.id))
        .map((document) => document.id)
    : [];
  const noStageText = `${department} dictamina durante los planos técnicos; el expediente está en ${phaseShort(project.phase).toLowerCase()}.`;
  const reviewPanel = (only?: string[]) => (
    <StageReviewPanel
      project={project}
      stage={stage}
      stageLabel={
        only ? `Documentos sin espacio · ${department}` : `Emitir dictamen · ${department}`
      }
      categories={config.categories}
      noStageText={noStageText}
      emptyText={`No hay documentos versionados de ${department.toLowerCase()} en este expediente.`}
      selectedId={workspace.selectedId}
      onSelect={workspace.setSelectedId}
      containerRef={workspace.ref}
      disciplineReviewer
      only={only}
    />
  );
  const viewer = slotsView && (
    <ExpedienteWorkspace
      projectId={project.id}
      audience={config.kind === "review" && config.key !== "legal" ? "disciplina" : "inspeccion"}
      review={
        reviewsInViewer
          ? { stage, noStageText, disciplineReviewer: true, categories: config.categories }
          : undefined
      }
    />
  );

  return (
    <>
      <ExpedienteHeader
        backTo={back}
        backLabel={`Volver a Proyectos (${department})`}
        eyebrow={department}
        title={project.title}
        description={[
          project.project_code,
          property && `${property.name} · ${property.property_code}`,
          `Actualizado ${formatDate(project.updated_at)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      />

      {/* [ADR 0021] El visor arriba, con el panel de lo que dictamina si no es un plano (Legal);
          lo demás, en sus pestañas. */}
      {!slotsView && (
        <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:py-8">
          {config.kind === "review" && reviewPanel()}
          {legacyPending.length > 0 && reviewPanel(legacyPending)}
        </div>
      )}
      <ExpedienteTabs
        aside={
          <>
            <span className="text-label font-normal text-muted">
              {statusLabel(project.operational_status)}
            </span>
            <PhaseRoute phase={project.phase} track={project.procedure_track} title="Fase actual" />
          </>
        }
        viewer={
          slotsView ? (
            <>
              {viewer}
              {((config.kind === "review" && !reviewsInViewer) || legacyPending.length > 0) && (
                <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:py-8">
                  {config.kind === "review" && !reviewsInViewer && reviewPanel()}
                  {legacyPending.length > 0 && reviewPanel(legacyPending)}
                </div>
              )}
            </>
          ) : null
        }
        sections={[
          config.key === "electrica" &&
            showsPanelSpec(project) && {
              id: "tramite",
              content: <PanelSpecCard projectId={project.id} />,
            },
          (config.key === "mensura" || config.kind !== "review") && {
            id: "agenda",
            content: (
              <>
                {config.key === "mensura" && <BoundaryCard projectId={project.id} />}
                {config.key === "mensura" && showsSurvey(project) && (
                  <SurveyCard projectId={project.id} audience="mensura" />
                )}
                {config.kind !== "review" && (
                  <DepartmentWorksView project={project} members={activeMembers(members)} />
                )}
                {/* Sin visor, el juego de planos sigue en su lista. */}
                {config.kind !== "review" && !slotsView && (
                  <DocumentCenter
                    projectId={project.id}
                    categories={config.categories}
                    title="Juego de planos"
                  />
                )}
              </>
            ),
          },
          config.kind === "review" && {
            id: "historial",
            content: <ReviewHistory projectId={project.id} departmentSlug={config.key} />,
          },
        ]}
      />
    </>
  );
}
