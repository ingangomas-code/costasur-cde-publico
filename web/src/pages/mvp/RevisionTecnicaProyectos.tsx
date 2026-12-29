import { BoardAgendaCard } from "../../features/board/BoardAgendaCard";
import { useState } from "react";
import { FilterChips } from "../../features/portal/FilterChips";
import { ProjectsGrid } from "../../features/portal/ProjectsGrid";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProjects } from "../../features/projects/api";
import {
  matchesReviewFilter,
  REVIEW_FILTERS,
  reviewPhaseLabel,
  type ReviewFilter,
} from "../../features/review/stages";

/** RevisionTecnicaProyectos del MVP: bandeja de proyectos de Arquitectura. */
export default function RevisionTecnicaProyectos() {
  const projects = useProjects();
  const [filter, setFilter] = useState<ReviewFilter>("Todos");
  const filtered = projects.data?.filter((project) => matchesReviewFilter(project, filter));

  return (
    <PageContainer>
      <PageIntro
        eyebrow="Bandeja persistente"
        title="Proyectos de Arquitectura"
        description="Revise cartas, anteproyectos y planos técnicos desde los expedientes reales."
      />
      <BoardAgendaCard projectHref={(id) => `/revision-tecnica/proyectos/${id}`} />
      <FilterChips
        options={[...REVIEW_FILTERS]}
        value={filter}
        onChange={(value) => setFilter(value as ReviewFilter)}
      />
      <ProjectsGrid
        projects={filtered}
        loading={projects.isLoading}
        error={projects.error}
        onRetry={() => void projects.refetch()}
        statusLabel={(project) => reviewPhaseLabel(project.phase)}
        href={(project) => `/revision-tecnica/proyectos/${project.id}`}
        contextLabel={() => "Bandeja de Revisión Técnica"}
        empty={{ title: "No hay expedientes asignados para esta bandeja." }}
      />
    </PageContainer>
  );
}
