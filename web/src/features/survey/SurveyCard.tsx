import type { SurveyPoint } from "@cde/shared";
import type { ReactNode } from "react";
import { ErrorState, SkeletonText, StatusBadge } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useSurvey } from "./api";
import { type SurveyAudience } from "./labels";
import { SurveyPointRow } from "./SurveyPointRow";

/**
 * Puntos de control de Mensura (R3.2): la lista unida I9 y, aparte, el acceso vehicular. Cada
 * actor ve su acción: el contratista solicita o escala, Mensura programa y registra el
 * resultado, Control de Obras autoriza a proceder.
 */
export function SurveyCard({
  projectId,
  audience,
}: {
  projectId: string;
  audience: SurveyAudience;
}) {
  const query = useSurvey(projectId);
  const status = query.data;
  // Trámites sin puntos de control (mantenimiento, paneles…): no hay tarjeta.
  if (status && status.points.length === 0) return null;

  const sequence: SurveyPoint[] = status?.points.filter((p) => !p.separate) ?? [];
  const separate: SurveyPoint[] = status?.points.filter((p) => p.separate) ?? [];
  const done = sequence.filter((p) => p.state === "verificada" || p.state === "autorizada").length;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Puntos de control de Mensura"
    >
      <SectionTitle
        eyebrow={`Inspecciones topográficas · ${status?.notice_days ?? 10} días hábiles de antelación`}
        title="Puntos de control de Mensura"
        aside={
          status && (
            <StatusBadge
              size="sm"
              tone={done === sequence.length ? "success" : "neutral"}
              label={`${done} de ${sequence.length}`}
            />
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={6} />
        ) : query.error || !status ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <Collapsible
            collapsed={audience === "lectura"}
            summary={`${done} de ${sequence.length} verificados · ver el detalle`}
          >
            <>
              <ol className="divide-y divide-line" aria-label="Puntos de control en orden de obra">
                {sequence.map((point) => (
                  <SurveyPointRow
                    key={point.checkpoint_key}
                    projectId={projectId}
                    point={point}
                    audience={audience}
                    earliest={status.earliest_date}
                  />
                ))}
              </ol>
              {separate.length > 0 && (
                <>
                  <p className="mt-5 text-caption text-muted">Aparte, antes de construirlo</p>
                  <ul className="divide-y divide-line" aria-label="Validaciones aparte">
                    {separate.map((point) => (
                      <SurveyPointRow
                        key={point.checkpoint_key}
                        projectId={projectId}
                        point={point}
                        audience={audience}
                        earliest={status.earliest_date}
                      />
                    ))}
                  </ul>
                </>
              )}
            </>
          </Collapsible>
        )}
      </div>
    </section>
  );
}

/**
 * Al propietario (solo consulta) la lista llega plegada: el resumen basta y la página es más
 * corta en el teléfono. Quien actúa sobre los puntos la ve abierta.
 */
function Collapsible({
  collapsed,
  summary,
  children,
}: {
  collapsed: boolean;
  summary: string;
  children: ReactNode;
}) {
  if (!collapsed) return <>{children}</>;
  return (
    <details className="group">
      <summary className="cursor-pointer list-none text-sm font-semibold text-accent-strong hover:underline">
        {summary}
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
