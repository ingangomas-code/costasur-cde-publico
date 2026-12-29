import type { AiCitation, AiReviewItem, AiReviewSeverity } from "@cde/shared";
import { errorMessage } from "../../lib/api";
import {
  Button,
  ErrorState,
  Icon,
  SkeletonText,
  StatusBadge,
  useToast,
  type StatusTone,
} from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useRequestTakeoffReview, useTakeoffReview } from "./api";

const SEVERITY: Record<AiReviewSeverity, { label: string; tone: StatusTone }> = {
  aviso: { label: "Aviso", tone: "warning" },
  falta_dato: { label: "Falta dato", tone: "neutral" },
  coherencia: { label: "Coherencia", tone: "info" },
};

const MOMENT = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Santo_Domingo",
});

/**
 * R5.1 · Revisión asistida del takeoff (ADR 0013): la IA lee el Formulario de Entrega y el
 * takeoff y explica cada aviso con cita verificada de la normativa. Es apoyo para Arquitectura:
 * no decide, y el propietario no la ve.
 */
export function TakeoffAiReviewCard({ projectId }: { projectId: string }) {
  const toast = useToast();
  const query = useTakeoffReview(projectId);
  const request = useRequestTakeoffReview(projectId);
  const state = query.data;
  if (state && !state.can_request && !state.latest) return null;
  const latest = state?.latest ?? null;

  const ask = () =>
    void request.mutateAsync().then(
      () => toast.show({ tone: "success", title: "Revisión asistida lista" }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible la revisión asistida",
          description: errorMessage(error),
        }),
    );

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Revisión asistida del takeoff"
    >
      <SectionTitle
        eyebrow="IA · apoyo a la revisión, no decide"
        title="Revisión asistida del takeoff"
        aside={
          state?.can_request && (
            <Button
              size="sm"
              variant="secondary"
              icon="auto_awesome"
              disabled={!state.enabled || request.isPending}
              onClick={ask}
            >
              {request.isPending
                ? "Leyendo…"
                : latest
                  ? "Volver a pedir"
                  : "Pedir revisión asistida"}
            </Button>
          )
        }
      />
      <div className="mt-4 space-y-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !state ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <>
            {state.simulated && (
              <p className="rounded-panel bg-warning-soft px-4 py-3 text-sm text-ink">
                Modo simulado de desarrollo: las respuestas no vienen de una IA real.
              </p>
            )}
            {!state.enabled && (
              <p className="rounded-panel bg-canvas-sunken px-4 py-3 text-sm text-muted">
                La IA no está activada en este servidor. Cuando lo esté, aquí se podrá pedir una
                lectura del Formulario de Entrega con las citas de la normativa.
              </p>
            )}
            {latest ? (
              <>
                <p className="text-sm text-ink">{latest.summary}</p>
                <ul
                  className="divide-y divide-line"
                  aria-label="Observaciones de la revisión asistida"
                >
                  {latest.items.map((item, index) => (
                    <ReviewItem key={`${item.rule}-${index}`} item={item} />
                  ))}
                </ul>
                <p className="text-caption text-muted">
                  {MOMENT.format(new Date(latest.created_at))} · {latest.model}. Las citas son
                  fragmentos reales de la normativa del CDE; la decisión es de Arquitectura.
                </p>
              </>
            ) : (
              state.enabled && (
                <p className="text-sm text-muted">
                  Aún no hay revisión asistida de este expediente.
                </p>
              )
            )}
          </>
        )}
      </div>
    </section>
  );
}

function ReviewItem({ item }: { item: AiReviewItem }) {
  const severity = SEVERITY[item.severity];
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-ink">{item.observation}</p>
        <StatusBadge size="sm" tone={severity.tone} label={severity.label} />
      </div>
      <p className="text-sm text-ink-soft">{item.explanation}</p>
      {item.citations.length > 0 ? (
        <ul className="space-y-0.5 text-caption text-muted" aria-label={`Citas: ${item.rule}`}>
          {item.citations.map((c) => (
            <li key={c.id} className="flex items-center gap-1">
              <Icon name="menu_book" size={14} />
              {citation(c)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-caption text-muted">Sin cita de la normativa cargada.</p>
      )}
    </li>
  );
}

function citation(c: AiCitation): string {
  return `${c.document_code} §${c.section}${c.page ? `, p. ${c.page}` : ""} · ${c.title}`;
}
