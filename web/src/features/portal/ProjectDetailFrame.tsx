import type { ReactNode } from "react";
import { useProject, type ProjectDetail } from "../projects/api";
import { Card, ErrorState, Skeleton, SkeletonText } from "../../ui";
import { ExpedienteHeader } from "./ExpedienteHeader";
import { BackLink, PageContainer } from "./PageLayout";

interface ProjectDetailFrameProps {
  projectId: string | undefined;
  backTo: string;
  backLabel: string;
  /** Mensaje del MVP para la carga («Cargando expediente operativo…»). */
  loadingLabel: string;
  children: (detail: ProjectDetail) => ReactNode;
}

/**
 * Carga GET /api/projects/:id y resuelve los estados cargando / error de las fichas del MVP,
 * con el enlace de vuelta siempre visible.
 */
export function ProjectDetailFrame({
  projectId,
  backTo,
  backLabel,
  loadingLabel,
  children,
}: ProjectDetailFrameProps) {
  const detail = useProject(projectId);

  if (detail.isLoading) {
    return (
      <PageContainer>
        <div role="status" aria-label={loadingLabel}>
          <Skeleton className="mb-4 h-4 w-40" />
          <Skeleton className="mb-8 h-10 w-2/3" />
          <Card>
            <SkeletonText lines={4} />
          </Card>
        </div>
      </PageContainer>
    );
  }
  if (detail.error || !detail.data) {
    return (
      <PageContainer>
        <div>
          <BackLink to={backTo}>{backLabel}</BackLink>
          <div className="rounded-panel border border-line bg-surface">
            <ErrorState
              error={detail.error}
              title="Expediente no disponible."
              onRetry={() => void detail.refetch()}
            />
          </div>
        </div>
      </PageContainer>
    );
  }
  return <>{children(detail.data)}</>;
}

/** Cabecera de ficha: vuelta, título y código · propiedad (y, si se da, en qué punto está). */
export function ProjectDetailHeader({
  backTo,
  onBack,
  backLabel,
  eyebrow,
  detail,
  status,
}: {
  backTo?: string;
  onBack?: () => void;
  backLabel: string;
  eyebrow: string;
  detail: ProjectDetail;
  status?: string;
}) {
  return (
    <ExpedienteHeader
      backTo={backTo}
      onBack={onBack}
      backLabel={backLabel}
      eyebrow={eyebrow}
      title={detail.project.title}
      description={[
        `${detail.project.project_code} · ${detail.property?.name ?? "Propiedad CDE"}`,
        status,
      ]
        .filter(Boolean)
        .join(" · ")}
    />
  );
}
