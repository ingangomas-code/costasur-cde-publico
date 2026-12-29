import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSelectedProject } from "../../features/portal/useSelectedProject";
import { useStartPendingProjects } from "../../features/contractor/api";
import { PendingAssignmentsCard } from "../../features/assignment/PendingAssignmentsCard";
import { ContractorNewProjectModal } from "../../features/contractor/ContractorNewProjectModal";
import { ContractorWorkflows } from "../../features/contractor/ContractorWorkflows";
import { WorkLogPanel } from "../../features/contractor/WorkLogPanel";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import { SanctionsCard } from "../../features/sanctions/SanctionsCard";
import { ClosureCard } from "../../features/closure/ClosureCard";
import { ModificationCard } from "../../features/modification/ModificationCard";
import { SolicitudesCard } from "../../features/solicitudes/SolicitudesCard";
import { showsSurvey } from "../../features/survey/labels";
import { showsValidity } from "../../features/validity/labels";
import { LicenseValidityCard } from "../../features/validity/LicenseValidityCard";
import { SurveyCard } from "../../features/survey/SurveyCard";
import { showsWorksRegistration } from "../../features/works-registration/labels";
import { WorksRegistrationCard } from "../../features/works-registration/WorksRegistrationCard";
import { ProjectRequestsList } from "../../features/contractor/ProjectRequestsList";
import { contractorCardStatus } from "../../features/contractor/workflow";
import { FilterChips } from "../../features/portal/FilterChips";
import { statusLabel } from "../../features/portal/labels";
import { ExpedienteHeader } from "../../features/portal/ExpedienteHeader";
import { ProjectDetailFrame } from "../../features/portal/ProjectDetailFrame";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { Chip, PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";
import { PhaseRoute } from "../../features/projects/PhaseRoute";
import type { ProjectRow } from "../../features/projects/ProjectsTable";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { usesSlots } from "../../features/workspace/mode";

const BASE = "/contratista/obras-activas";
const FILTERS = ["Todas", "En revisión", "Obra activa", "Finalizada"];
const PRIORITY: Record<string, number> = { "En revisión": 0, "Obra activa": 1, Finalizada: 2 };

/** ContractorPortal del MVP: «Mis Proyectos» del contratista y sus operaciones por expediente. */
export default function ContractorPortal() {
  const projects = useProjects();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState("Todas");
  const [selectedId, setSelectedId] = useSelectedProject();
  const newProjectOpen = params.get("nuevo") === "1";
  const startPending = useStartPendingProjects(projects.data);
  const cardStatus = (project: ProjectRow) =>
    contractorCardStatus(project.operational_status, startPending.has(project.id), statusLabel);
  const all = [...(projects.data ?? [])].sort(
    (a, b) =>
      (PRIORITY[cardStatus(a)] ?? 3) - (PRIORITY[cardStatus(b)] ?? 3) ||
      a.title.localeCompare(b.title, "es"),
  );
  const filtered = all.filter((project) => filter === "Todas" || cardStatus(project) === filter);

  return (
    <>
      {selectedId ? (
        <ProjectDetailFrame
          projectId={selectedId}
          backTo={BASE}
          backLabel="Volver a Mis Proyectos"
          loadingLabel="Cargando proyecto…"
        >
          {({ project }) => (
            <>
              <ExpedienteHeader
                onBack={() => setSelectedId(null)}
                backLabel="Volver a Mis Proyectos"
                eyebrow="Portal del contratista"
                title={project.title}
                description={`${project.project_code} · ${cardStatus(project)}`}
              />
              {/* [ADR 0019, 0021] El visor de planos arriba; lo demás, en sus pestañas. */}
              <ExpedienteTabs
                aside={<PhaseRoute phase={project.phase} track={project.procedure_track} />}
                viewer={
                  usesSlots(project.project_type) ? (
                    <ExpedienteWorkspace projectId={project.id} audience="contratista" />
                  ) : null
                }
                sections={[
                  {
                    id: "tramite",
                    content: (
                      <>
                        {/* En inicio de obra el registro es la tarea; después, de consulta. */}
                        {project.phase === "inicio_obra" && (
                          <WorksRegistrationCard
                            projectId={project.id}
                            phase={project.phase}
                            audience="contratista"
                          />
                        )}
                        <ClosureCard projectId={project.id} audience="contratista" />
                        <ModificationCard projectId={project.id} audience="tramita" />
                        <SolicitudesCard
                          projectId={project.id}
                          projectCode={project.project_code}
                        />
                        <BoundaryCard projectId={project.id} />
                        <SanctionsCard projectId={project.id} canIssue={false} recipients={[]} />
                        {project.phase !== "inicio_obra" && showsWorksRegistration(project) && (
                          <WorksRegistrationCard
                            projectId={project.id}
                            phase={project.phase}
                            audience="contratista"
                          />
                        )}
                      </>
                    ),
                  },
                  {
                    id: "agenda",
                    content: (
                      <>
                        <ContractorWorkflows
                          project={project}
                          withLog={false}
                          withDocuments={!usesSlots(project.project_type)}
                        />
                        {showsValidity(project) && (
                          <LicenseValidityCard projectId={project.id} audience="contratista" />
                        )}
                        {showsSurvey(project) && (
                          <SurveyCard projectId={project.id} audience="contratista" />
                        )}
                      </>
                    ),
                  },
                  { id: "historial", content: <WorkLogPanel projectId={project.id} /> },
                ]}
              />
            </>
          )}
        </ProjectDetailFrame>
      ) : (
        <PageContainer width="xl">
          <PageIntro
            eyebrow="Portal del contratista"
            title="Mis Proyectos"
            description="Solicitudes, inspecciones y bitácora física sobre tus expedientes asignados."
            aside={<Chip>{all.length} proyectos</Chip>}
          />
          <PendingAssignmentsCard />
          {all.length > 0 && <FilterChips options={FILTERS} value={filter} onChange={setFilter} />}
          <ProjectsGrid
            projects={filtered}
            loading={projects.isLoading}
            error={projects.error}
            onRetry={() => void projects.refetch()}
            statusLabel={cardStatus}
            onOpen={(project) => setSelectedId(project.id)}
            contextLabel={() => "Expediente asignado al contratista"}
            empty={
              all.length
                ? { title: "No hay proyectos con el filtro actual." }
                : {
                    icon: "assignment_late",
                    title: "No tienes proyectos asignados",
                    text: "El propietario debe autorizarte después de la aprobación de los planos técnicos.",
                  }
            }
          />
          <ProjectRequestsList />
        </PageContainer>
      )}
      {newProjectOpen && <ContractorNewProjectModal onClose={() => navigate(BASE)} />}
    </>
  );
}
