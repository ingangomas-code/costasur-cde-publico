import { useState } from "react";
import { PendingAssignmentsCard } from "../../features/assignment/PendingAssignmentsCard";
import { ContractorNewProjectModal } from "../../features/contractor/ContractorNewProjectModal";
import { ProjectRequestsList } from "../../features/contractor/ProjectRequestsList";
import { useSelectedProject } from "../../features/portal/useSelectedProject";
import { ArchitectWorkspace } from "../../features/architect/ArchitectWorkspace";
import { normalizeDetail } from "../../features/owner/projectDetail";
import { ProjectDetailFrame, ProjectDetailHeader } from "../../features/portal/ProjectDetailFrame";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { PageContainer, PageIntro, SectionTitle } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";
import type { ProjectRow } from "../../features/projects/ProjectsTable";
import { Button, Select } from "../../ui";

/** En qué punto está cada expediente, dicho como lo ve el arquitecto. */
const PHASE_LABELS: Record<string, string> = {
  autorizacion_inicial: "Esperando la autorización",
  anteproyecto: "Anteproyecto por someter",
  revision_tecnica: "En el Comité de Diseño",
  directorio: "En el Directorio",
  planos_tecnicos: "Planos técnicos en revisión",
  inicio_obra: "Planos aprobados · esperando inicio de obra",
  obra_activa: "Obra activa",
  cierre: "Cierre de obra",
  archivo: "Archivado",
};
const phaseLabel = (project: ProjectRow) =>
  PHASE_LABELS[project.phase] ?? project.phase.replaceAll("_", " ");
const ACTIVATION = [
  "autorizacion_inicial",
  "anteproyecto",
  "revision_tecnica",
  "directorio",
  "planos_tecnicos",
];
const ACTIVE = ["inicio_obra", "obra_activa", "cierre", "archivo"];

/** ArchitectPortal del MVP: «Mis Proyectos» y, al entrar, el expediente arquitectónico. */
export default function ArchitectPortal() {
  const projects = useProjects();
  const [projectId, setProjectId] = useSelectedProject();
  const [requesting, setRequesting] = useState(false);

  if (projectId) {
    return (
      <ProjectDetailFrame
        projectId={projectId}
        backTo="/arquitecto/mis-proyectos"
        backLabel="Volver a Mis Proyectos"
        loadingLabel="Cargando expediente arquitectónico…"
      >
        {(raw) => {
          const detail = normalizeDetail(raw);
          return (
            <>
              <ProjectDetailHeader
                onBack={() => setProjectId(null)}
                backLabel="Volver a Mis Proyectos"
                eyebrow="Expediente arquitectónico persistente"
                detail={detail}
                status={phaseLabel(detail.project)}
              />
              <ArchitectWorkspace
                detail={detail}
                aside={
                  (projects.data?.length ?? 0) > 1 && (
                    <div className="w-full sm:w-56">
                      <Select
                        aria-label="Cambiar de expediente"
                        value={projectId}
                        onChange={(event) => event.target.value && setProjectId(event.target.value)}
                        options={(projects.data ?? []).map((project) => ({
                          value: project.id,
                          label: `${project.project_code} · ${project.title}`,
                        }))}
                        className="h-9"
                      />
                    </div>
                  )
                }
              />
            </>
          );
        }}
      </ProjectDetailFrame>
    );
  }

  const all = projects.data ?? [];
  // Cada tarjeta es un expediente (un trámite); una misma propiedad puede tener varios.
  const sections = [
    {
      eyebrow: "Antes de la obra",
      title: "Expedientes en trámite",
      rows: all.filter((p) => ACTIVATION.includes(p.phase)),
    },
    {
      eyebrow: "Con planos aprobados",
      title: "Expedientes en obra o cerrados",
      rows: all.filter((p) => ACTIVE.includes(p.phase)),
    },
  ];
  const ready = !projects.isLoading && !projects.error && all.length > 0;

  return (
    <PageContainer width="md">
      <PageIntro
        eyebrow="Portal arquitectónico"
        title="Mis Proyectos"
        description="Selecciona un expediente para entrar a su visor y continuar el proceso."
        aside={
          <Button variant="secondary" icon="add" onClick={() => setRequesting(true)}>
            Solicitar apertura
          </Button>
        }
      />
      <PendingAssignmentsCard />
      {!ready && (
        <ProjectsGrid
          projects={all}
          loading={projects.isLoading}
          error={projects.error}
          onRetry={() => void projects.refetch()}
          statusLabel={phaseLabel}
          empty={{
            icon: "folder_off",
            title: "No hay proyectos asignados",
            text: "El propietario o el Administrador General debe crear y asignar un proyecto antes de iniciar el sometimiento.",
          }}
        />
      )}
      {ready &&
        sections
          .filter((section) => section.rows.length)
          .map((section) => (
            <section key={section.title} className="space-y-4">
              <SectionTitle eyebrow={section.eyebrow} title={section.title} />
              <ProjectsGrid
                projects={section.rows}
                loading={false}
                error={null}
                statusLabel={phaseLabel}
                onOpen={(project) => setProjectId(project.id)}
                contextLabel={() => "Proyecto asignado a Arquitectura"}
                empty={{ title: "No hay proyectos que coincidan con la búsqueda." }}
              />
            </section>
          ))}
      <ProjectRequestsList />
      {requesting && (
        <ContractorNewProjectModal audience="arquitecto" onClose={() => setRequesting(false)} />
      )}
    </PageContainer>
  );
}
