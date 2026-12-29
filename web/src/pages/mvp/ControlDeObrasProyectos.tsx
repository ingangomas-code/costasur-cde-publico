import { useState } from "react";
import { FilterChips } from "../../features/portal/FilterChips";
import { statusLabel } from "../../features/portal/labels";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";

const FILTERS = ["Todas", "Obra activa", "Pendiente de inspección", "En revisión", "Finalizada"];

/** ControlDeObrasProyectos del MVP: proyectos de obra de la bandeja de Control. */
export default function ControlDeObrasProyectos() {
  const projects = useProjects();
  const [filter, setFilter] = useState("Todas");
  const filtered = projects.data?.filter(
    (project) => filter === "Todas" || statusLabel(project.operational_status) === filter,
  );

  return (
    <PageContainer>
      <PageIntro
        eyebrow="Control operativo"
        title="Proyectos de Obra"
        description="Solicitudes de inicio, inspecciones, incidencias y documentos desde expedientes persistentes."
      />
      <FilterChips options={FILTERS} value={filter} onChange={setFilter} />
      <ProjectsGrid
        projects={filtered}
        loading={projects.isLoading}
        error={projects.error}
        onRetry={() => void projects.refetch()}
        statusLabel={(project) => statusLabel(project.operational_status)}
        href={(project) => `/control-obras/proyectos/${project.id}`}
        contextLabel={() => "Bandeja de Control de Obras"}
        empty={{ title: "No hay expedientes asignados para este filtro." }}
      />
    </PageContainer>
  );
}
