import { useState } from "react";
import { FilterChips } from "../../features/portal/FilterChips";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { Chip, PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";
import { formatDate } from "../../features/projects/labels";

const FILTERS = ["Todos", "En revisión", "Obra activa", "Pendiente inspección", "Finalizada"];
const LABELS: Record<string, string> = {
  en_revision: "En revisión",
  obra_activa: "Obra activa",
  pendiente_inspeccion: "Pendiente inspección",
  finalizada: "Finalizada",
  aprobado: "Aprobada",
  paralizada: "Paralizada",
  critica: "Crítica",
};
const label = (status: string) => LABELS[status] ?? status.replaceAll("_", " ");

/** AdminProyectos del MVP: todos los expedientes visibles para el Administrador General. */
export default function AdminProyectos() {
  const projects = useProjects();
  const [filter, setFilter] = useState("Todos");
  const filtered = projects.data?.filter(
    (project) => filter === "Todos" || label(project.operational_status) === filter,
  );

  return (
    <PageContainer>
      <PageIntro
        eyebrow="Administración general"
        title="Control de Obras"
        description="Expedientes, estados operativos y trazabilidad de todos los proyectos autorizados."
        aside={<Chip>{projects.data?.length ?? 0} proyectos registrados</Chip>}
      />
      <FilterChips options={FILTERS} value={filter} onChange={setFilter} />
      <ProjectsGrid
        projects={filtered}
        loading={projects.isLoading}
        error={projects.error}
        onRetry={() => void projects.refetch()}
        statusLabel={(project) => label(project.operational_status)}
        href={(project) => `/admin/proyectos/${project.id}`}
        contextLabel={(project) => `Entrega: ${formatDate(project.target_end_date)}`}
        empty={{ title: "No hay proyectos que coincidan con el filtro actual." }}
      />
    </PageContainer>
  );
}
