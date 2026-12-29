import { COMMITTEE_RECOMMENDATION_LABELS } from "@cde/shared";
import { Link } from "react-router-dom";
import { cn, ErrorState, SkeletonText } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useBoardAgenda } from "./api";
import { formatSession, WaitingBadge } from "./BoardCard";

/**
 * Agenda de las sesiones (U4/U5): expedientes en el Comité de Diseño y en el Directorio de
 * Planificación, por fecha de sesión, con el aviso de más de 3 semanas. Sin datos personales.
 */
export function BoardAgendaCard({
  projectHref,
  bare,
}: {
  projectHref: (id: string) => string;
  /** Sin caja ni relleno, para ir al lado del mapa. */
  bare?: boolean;
}) {
  const agenda = useBoardAgenda();
  const items = agenda.data?.items ?? [];
  return (
    <section className={bare ? undefined : "rounded-panel border border-line bg-surface p-6"}>
      <SectionTitle
        eyebrow="Sesiones"
        title="Comité de Diseño y Directorio"
        aside={
          <span className="shrink-0 text-caption whitespace-nowrap text-muted">
            {items.length} expedientes
          </span>
        }
      />
      <div className="mt-2">
        {agenda.isLoading ? (
          <SkeletonText lines={3} />
        ) : agenda.error ? (
          <ErrorState error={agenda.error} compact onRetry={() => void agenda.refetch()} />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">No hay expedientes esperando sesión.</p>
        ) : (
          <ul className="divide-y divide-line" aria-label="Agenda del Comité y el Directorio">
            {items.map((item) => (
              <li
                key={item.project_id}
                className={cn(
                  "py-3",
                  bare ? "space-y-1" : "flex flex-wrap items-center gap-x-6 gap-y-1",
                )}
              >
                <div className={cn("min-w-0", !bare && "flex-1 basis-64")}>
                  <Link
                    to={projectHref(item.project_id)}
                    className="text-label text-accent-strong hover:underline"
                  >
                    {item.project_code}
                  </Link>
                  <p className="truncate text-sm text-ink">{item.title}</p>
                  <p className="text-caption text-muted">
                    {item.phase === "revision_tecnica" ? "Comité de Diseño" : "Directorio"} ·{" "}
                    <span className="first-letter:uppercase">{formatSession(item.session_at)}</span>
                    {item.recommendation &&
                      ` · Comité: ${COMMITTEE_RECOMMENDATION_LABELS[item.recommendation].toLowerCase()}`}
                  </p>
                </div>
                <WaitingBadge days={item.waiting_days} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
