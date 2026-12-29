import type { PageProps } from "../../app/pages";
import { statusLabel } from "../../features/portal/labels";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";

/** DepartmentProyectos del MVP: expedientes asignados a un departamento. */
export default function DepartmentProyectos({ department = "", deptKey = "" }: PageProps) {
  const projects = useProjects();
  return (
    <PageContainer>
      <PageIntro
        eyebrow="Expedientes persistentes"
        title={`Proyectos — ${department}`}
        description={`Expedientes asignados al departamento ${department.toLowerCase()} mediante membresías activas.`}
      />
      <ProjectsGrid
        projects={projects.data}
        loading={projects.isLoading}
        error={projects.error}
        onRetry={() => void projects.refetch()}
        statusLabel={(project) => statusLabel(project.operational_status)}
        href={(project) => `/${deptKey}/proyectos/${project.id}`}
        contextLabel={() => `Bandeja de ${department}`}
        empty={{
          icon: "inbox",
          title: "No hay expedientes asignados",
          text: "Este departamento no tiene todavía una membresía activa para mostrar.",
        }}
      />
    </PageContainer>
  );
}
