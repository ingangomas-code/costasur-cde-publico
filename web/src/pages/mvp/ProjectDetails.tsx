import { PermitsCard, showsPermits } from "../../features/phase2/Phase2Cards";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import { ClosureCard } from "../../features/closure/ClosureCard";
import { ModificationCard } from "../../features/modification/ModificationCard";
import { SolicitudesCard } from "../../features/solicitudes/SolicitudesCard";
import { showsValidity } from "../../features/validity/labels";
import { LicenseValidityCard } from "../../features/validity/LicenseValidityCard";
import { showsSurvey } from "../../features/survey/labels";
import { PanelSpecCard } from "../../features/panels/PanelSpecCard";
import { showsPanelSpec } from "../../features/panels/labels";
import { SurveyCard } from "../../features/survey/SurveyCard";
import { showsWorksRegistration } from "../../features/works-registration/labels";
import { WorksRegistrationCard } from "../../features/works-registration/WorksRegistrationCard";
import { BoardCard } from "../../features/board/BoardCard";
import { useParams, Link } from "react-router-dom";
import { DocumentCenter } from "../../features/documents";
import { OwnerAuthorizationCard } from "../../features/authorization/OwnerAuthorizationCard";
import {
  DeliveryFormSummaryCard,
  showsDeliveryForm,
} from "../../features/delivery-form/DeliveryForm";
import { OwnerFormDataCard } from "../../features/delivery-form/OwnerFormData";
import { AuthorizationLetterPanel } from "../../features/owner/AuthorizationLetterPanel";
import { ContractorAuthorizationPanel } from "../../features/owner/ContractorAuthorizationPanel";
import { SubmittersPanel } from "../../features/owner/SubmittersPanel";
import { OwnerNextStep } from "../../features/owner/OwnerNextStep";
import { OwnerTimeline } from "../../features/owner/OwnerTimeline";
import { canWithdraw, WithdrawProjectCard } from "../../features/owner/WithdrawProjectCard";
import { detailMembers, detailProperty } from "../../features/owner/projectDetail";
import {
  formatDate,
  PHASE_LABELS,
  PROCEDURE_TRACK_LABELS,
  PROJECT_TYPE_LABELS,
} from "../../features/projects/labels";
import { PhaseRoute } from "../../features/projects/PhaseRoute";
import { ProjectStatusBadge } from "../../features/projects/ProjectStatusBadge";
import { ExpedienteHeader } from "../../features/portal/ExpedienteHeader";
import { ProjectDetailFrame } from "../../features/portal/ProjectDetailFrame";
import { SectionTitle } from "../../features/portal/PageLayout";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { usesSlots } from "../../features/workspace/mode";

const BASE = "/propietario/mis-propiedades";

/**
 * ProjectDetails del MVP (expediente visto por el propietario). Solo consume lo que la BD deja
 * ver al propietario: expediente, documentos visibles para él y eventos marcados como visibles.
 * Nunca pide revisiones, bitácora ni incidencias (información interna).
 */
export default function ProjectDetails() {
  const { id } = useParams();
  return (
    <ProjectDetailFrame
      projectId={id}
      backTo={BASE}
      backLabel="Volver a Mis Propiedades"
      loadingLabel="Cargando expediente…"
    >
      {(detail) => {
        const { project } = detail;
        const property = detailProperty(detail);
        return (
          <>
            <ExpedienteHeader
              backTo={BASE}
              backLabel="Volver a Mis Propiedades"
              title={project.title}
              description={`${project.project_code} · ${property?.address ?? property?.name ?? "Ubicación pendiente"}`}
            />

            {/* [ADR 0019, 0021] El visor arriba; el resto del expediente, en la pestaña «Trámite».
                El propietario ve los planos y su estado: sin agenda, supervisión ni reportes. */}
            <ExpedienteTabs
              aside={
                <>
                  <ProjectStatusBadge status={project.operational_status} />
                  <PhaseRoute phase={project.phase} track={project.procedure_track} />
                </>
              }
              viewer={
                usesSlots(project.project_type) ? (
                  <ExpedienteWorkspace projectId={project.id} audience="propietario" />
                ) : null
              }
              sections={[
                {
                  id: "tramite",
                  anchors: ["contratista", "registro-obra"],
                  content: (
                    <>
                      <section className="rounded-panel border border-line bg-surface p-6">
                        <SectionTitle
                          eyebrow={PHASE_LABELS[project.phase]}
                          title="Siguiente paso"
                        />
                        <div className="mt-4 rounded-panel bg-canvas-sunken p-4">
                          <OwnerNextStep projectId={project.id} phase={project.phase} />
                        </div>
                        <dl className="mt-7 grid grid-cols-2 gap-5 border-t border-line pt-7 md:grid-cols-3">
                          <Metric label="Tipo" value={PROJECT_TYPE_LABELS[project.project_type]} />
                          <Metric
                            label="Vía de trámite"
                            value={PROCEDURE_TRACK_LABELS[project.procedure_track]}
                          />
                          <div>
                            <dt className="text-caption text-muted">Normativa aplicable</dt>
                            <dd className="mt-2 text-sm font-semibold text-ink">
                              <Link
                                to="../../normativa"
                                relative="path"
                                className="text-accent-strong hover:underline"
                              >
                                {project.norm_version ?? "Ver normativa"}
                              </Link>
                            </dd>
                          </div>
                          <Metric label="Inicio" value={formatDate(project.start_date)} />
                          <Metric
                            label="Entrega estimada"
                            value={formatDate(project.target_end_date)}
                          />
                        </dl>
                      </section>

                      <OwnerAuthorizationCard projectId={project.id} />
                      {project.phase === "autorizacion_inicial" && (
                        <AuthorizationLetterPanel
                          projectId={project.id}
                          canUpload
                          description="¿Prefiere una carta firmada o su correo? Súbalo aquí: Arquitectura lo revisa antes de habilitar a su profesional."
                        />
                      )}
                      <div id="contratista" className="scroll-mt-24">
                        <ContractorAuthorizationPanel
                          projectId={project.id}
                          phase={project.phase}
                          members={detailMembers(detail)}
                        />
                      </div>
                      {project.phase === "inicio_obra" && (
                        <div id="registro-obra" className="scroll-mt-24">
                          <WorksRegistrationCard
                            projectId={project.id}
                            phase={project.phase}
                            audience="propietario"
                          />
                        </div>
                      )}
                      <SubmittersPanel projectId={project.id} members={detailMembers(detail)} />
                      <BoardCard projectId={project.id} />
                      {showsDeliveryForm(project) && project.phase === "anteproyecto" && (
                        <OwnerFormDataCard projectId={project.id} />
                      )}
                      {showsDeliveryForm(project) && (
                        <DeliveryFormSummaryCard projectId={project.id} audience="propietario" />
                      )}
                      {showsPermits(project) && (
                        <PermitsCard projectId={project.id} canEdit={project.phase !== "cierre"} />
                      )}
                      {/* Con la obra en marcha: licencia, cierre, cambios y Mensura. */}
                      {showsValidity(project) && (
                        <LicenseValidityCard projectId={project.id} audience="propietario" />
                      )}
                      <ClosureCard projectId={project.id} audience="lectura" />
                      <ModificationCard projectId={project.id} audience="tramita" />
                      <SolicitudesCard projectId={project.id} projectCode={project.project_code} />
                      {showsSurvey(project) && (
                        <SurveyCard projectId={project.id} audience="lectura" />
                      )}
                      <BoundaryCard projectId={project.id} />
                      {showsPanelSpec(project) && <PanelSpecCard projectId={project.id} />}
                      {project.phase !== "inicio_obra" && showsWorksRegistration(project) && (
                        <WorksRegistrationCard
                          projectId={project.id}
                          phase={project.phase}
                          audience="propietario"
                        />
                      )}
                      {/* Sin visor (trámites sin espacios), sus documentos siguen en la lista. */}
                      {!usesSlots(project.project_type) && (
                        <OwnerDocuments projectId={project.id} />
                      )}
                      {canWithdraw(project.phase) && (
                        <WithdrawProjectCard projectId={project.id} code={project.project_code} />
                      )}
                      <OwnerTimeline projectId={project.id} />
                    </>
                  ),
                },
              ]}
            />
          </>
        );
      }}
    </ProjectDetailFrame>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-2 text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}

/** «Repositorio documental / Documentos del proyecto»: solo lectura para el propietario. */
function OwnerDocuments({ projectId }: { projectId: string }) {
  return <DocumentCenter projectId={projectId} title="Documentos del proyecto" />;
}
