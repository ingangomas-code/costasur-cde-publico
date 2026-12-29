import { Link } from "react-router-dom";
import { EmptyState, ErrorState, SkeletonText } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useAnnexInbox } from "./api";
import { formatMoment } from "./labels";

/** Bandeja del Directorio de Planificación (Administración General, D1): áreas anexas. */
export function AnnexInboxCard({ projectHref }: { projectHref: (id: string) => string }) {
  const query = useAnnexInbox();
  const items = query.data?.annexes ?? [];
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Áreas anexas por decidir"
    >
      <SectionTitle eyebrow="Directorio de Planificación" title="Áreas anexas por decidir" />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={2} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState compact icon="fence" title="Sin áreas anexas pendientes" />
        ) : (
          <ul className="divide-y divide-line" aria-label="Áreas anexas pendientes">
            {items.map((item) => (
              <li key={item.id} className="py-3">
                <Link
                  to={projectHref(item.project_id)}
                  className="font-semibold text-ink hover:text-accent-strong"
                >
                  {item.project_code}
                </Link>
                <p className="text-caption text-muted">
                  {item.proposal_description ?? "Intervención fuera del límite"} · Arquitectura,{" "}
                  {formatMoment(item.evaluated_at)}: {item.evaluation_note}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
