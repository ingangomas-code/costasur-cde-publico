import type { Review } from "@cde/shared";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { formatDate } from "../../../features/projects/labels";
import { useStageReviews } from "../../../features/review/api";
import { STAGE_LABELS } from "../../../features/review/stages";
import { EmptyState, ErrorState, SkeletonText, StatusBadge, type StatusTone } from "../../../ui";

const DECISION: Record<Review["decision"], { label: string; tone: StatusTone }> = {
  aprobado: { label: "Aprobado", tone: "success" },
  comentado: { label: "Comentado", tone: "info" },
  devuelto: { label: "Devuelto", tone: "warning" },
  rechazado: { label: "Rechazado", tone: "danger" },
  pendiente: { label: "Pendiente", tone: "neutral" },
};

interface ReviewHistoryProps {
  projectId: string;
  /** Si se indica, solo los dictámenes de ese departamento (slug). */
  departmentSlug?: string;
}

/** Dictámenes registrados en el expediente (GET /api/projects/:id/reviews). */
export function ReviewHistory({ projectId, departmentSlug }: ReviewHistoryProps) {
  const reviews = useStageReviews(projectId);
  const rows = (reviews.data ?? []).filter(
    (review) => !departmentSlug || review.department_slug === departmentSlug,
  );

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Trazabilidad"
        title="Dictámenes registrados"
        aside={
          reviews.data && (
            <StatusBadge size="sm" tone="neutral" label={`${rows.length} dictámenes`} />
          )
        }
      />
      <div className="mt-5">
        {reviews.isLoading && <SkeletonText lines={3} />}
        {reviews.error ? (
          <ErrorState compact error={reviews.error} onRetry={() => void reviews.refetch()} />
        ) : null}
        {reviews.data && rows.length === 0 && (
          <EmptyState compact icon="rate_review" title="Todavía no hay dictámenes registrados." />
        )}
        <ul className="divide-y divide-line">
          {rows.map((review) => (
            <li key={review.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {review.document_title ?? "Documento"}
                  {review.version_number !== null && (
                    <span className="font-normal text-muted"> · v{review.version_number}</span>
                  )}
                </p>
                <p className="mt-1 text-caption text-muted">
                  {STAGE_LABELS[review.workflow_stage]} · {review.department_name ?? "Departamento"}{" "}
                  · {review.reviewer_name ?? "Revisor"} · {formatDate(review.created_at)}
                </p>
                {review.comment && <p className="mt-2 text-sm text-ink-soft">{review.comment}</p>}
              </div>
              <StatusBadge
                size="sm"
                tone={DECISION[review.decision].tone}
                label={DECISION[review.decision].label}
                className="self-start"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
