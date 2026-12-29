import {
  BOARD_DECISION_LABELS,
  BOARD_WAITING_ALERT_DAYS,
  COMMITTEE_RECOMMENDATION_LABELS,
  type BoardDecision,
  type BoardReview,
  type CommitteeRecommendation,
} from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  cn,
  ErrorState,
  FormField,
  Icon,
  SkeletonText,
  Textarea,
  useToast,
} from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useBoardStatus, useRecordBoardDecision, useRecordRecommendation } from "./api";

const sessionFormat = new Intl.DateTimeFormat("es-DO", {
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Santo_Domingo",
});
const dayFormat = new Intl.DateTimeFormat("es-DO", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "America/Santo_Domingo",
});

export const formatSession = (value: string) => sessionFormat.format(new Date(value));

const STAGE = { comite: "Comité de Diseño", directorio: "Directorio de Planificación" } as const;

function decisionLabel(review: BoardReview) {
  if (!review.decision) return "Pendiente";
  return review.stage === "comite"
    ? COMMITTEE_RECOMMENDATION_LABELS[review.decision as CommitteeRecommendation]
    : BOARD_DECISION_LABELS[review.decision as BoardDecision];
}

/** Aviso de espera: más de 3 semanas desde la entrada al Comité sin decisión del Directorio. */
export function WaitingBadge({ days }: { days: number }) {
  const late = days > BOARD_WAITING_ALERT_DAYS;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-caption",
        late ? "font-medium text-danger" : "text-muted",
      )}
    >
      <Icon name={late ? "warning" : "schedule"} size={14} />
      {days === 1 ? "1 día" : `${days} días`} esperando
      {late && " · más de 3 semanas"}
    </span>
  );
}

/**
 * Comité de Diseño y Directorio de Planificación (R2.3): sesión, recomendación, decisión y su
 * historial. Revisión Técnica recomienda en el Comité; el Directorio (Administración General,
 * D1) decide. El resto (propietario, arquitecto) lo ve en modo lectura.
 */
export function BoardCard({
  projectId,
  action,
}: {
  projectId: string;
  /** Qué puede hacer quien mira: recomendar (Comité), decidir (Directorio) o solo ver. */
  action?: "recomendar" | "decidir";
}) {
  const status = useBoardStatus(projectId);
  const data = status.data;
  if (status.isLoading) {
    return (
      <Shell>
        <SkeletonText lines={3} />
      </Shell>
    );
  }
  if (status.error || !data) {
    return (
      <Shell>
        <ErrorState error={status.error} compact onRetry={() => void status.refetch()} />
      </Shell>
    );
  }
  // Nada que mostrar si el expediente nunca pasó por las sesiones.
  if (
    data.reviews.length === 0 &&
    data.phase !== "revision_tecnica" &&
    data.phase !== "directorio"
  ) {
    return null;
  }
  const open = data.open;
  const history = data.reviews.filter((r) => r.decided_at !== null);
  const canRecommend = action === "recomendar" && data.phase === "revision_tecnica";
  const canDecide = action === "decidir" && data.phase === "directorio";

  return (
    <Shell aside={data.waitingDays !== null && <WaitingBadge days={data.waitingDays} />}>
      {open && (
        <div className="rounded-panel bg-accent-soft px-4 py-3 text-sm">
          <p className="font-semibold text-accent-strong">{STAGE[open.stage]}</p>
          <p className="mt-0.5 text-ink">
            Sesión: <span className="first-letter:uppercase">{formatSession(open.session_at)}</span>
          </p>
          <p className="mt-1 text-caption text-muted">
            Calendario de sesiones provisional: Comité los martes, Directorio el tercer jueves.
          </p>
        </div>
      )}
      {canRecommend && <RecommendationForm projectId={projectId} />}
      {canDecide && <DecisionForm projectId={projectId} />}
      {history.length > 0 && (
        <ol className="mt-5 space-y-3" aria-label="Historial del Comité y el Directorio">
          {history.map((review) => (
            <li key={review.id} className="border-l-2 border-line pl-4 text-sm">
              <p className="font-semibold text-ink">
                {STAGE[review.stage]} · {decisionLabel(review)}
              </p>
              <p className="text-caption text-muted">
                {review.decided_at && dayFormat.format(new Date(review.decided_at))}
                {review.decided_by_name && ` · ${review.decided_by_name}`}
              </p>
              {review.comment && <p className="mt-1 text-muted">{review.comment}</p>}
            </li>
          ))}
        </ol>
      )}
    </Shell>
  );
}

function Shell({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Aprobación del anteproyecto"
        title="Comité y Directorio"
        aside={aside}
      />
      <div className="mt-4">{children}</div>
    </section>
  );
}

function RecommendationForm({ projectId }: { projectId: string }) {
  const toast = useToast();
  const record = useRecordRecommendation(projectId);
  const [value, setValue] = useState<CommitteeRecommendation>("favorable");
  const [comment, setComment] = useState("");
  const needsComment = value !== "favorable";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void record.mutateAsync({ recommendation: value, comment: comment.trim() || undefined }).then(
      () =>
        toast.show({
          tone: "success",
          title: "Recomendación del Comité registrada",
          description: "El expediente pasa al Directorio de Planificación.",
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible registrar la recomendación",
          description: errorMessage(error),
        }),
    );
  };

  return (
    <form onSubmit={submit} aria-label="Recomendación del Comité" className="mt-5 space-y-4">
      <fieldset>
        <legend className="text-sm font-semibold text-ink">
          Recomendación del Comité de Diseño
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(COMMITTEE_RECOMMENDATION_LABELS) as CommitteeRecommendation[]).map(
            (key) => (
              <label
                key={key}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                  value === key ? "border-accent bg-accent-soft text-accent-strong" : "border-line",
                )}
              >
                <input
                  type="radio"
                  name="recommendation"
                  className="h-4 w-4 accent-[var(--color-brand)]"
                  checked={value === key}
                  onChange={() => setValue(key)}
                />
                {COMMITTEE_RECOMMENDATION_LABELS[key]}
              </label>
            ),
          )}
        </div>
      </fieldset>
      <FormField
        label={needsComment ? "Condiciones o motivo" : "Comentario (opcional)"}
        required={needsComment}
      >
        <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      </FormField>
      <p className="text-caption text-muted">
        Es una recomendación: el expediente pasa siempre al Directorio, que decide.
      </p>
      <Button type="submit" disabled={record.isPending || (needsComment && !comment.trim())}>
        {record.isPending ? "Registrando…" : "Registrar recomendación"}
      </Button>
    </form>
  );
}

function DecisionForm({ projectId }: { projectId: string }) {
  const toast = useToast();
  const record = useRecordBoardDecision(projectId);
  const [value, setValue] = useState<BoardDecision>("aprobado");
  const [comment, setComment] = useState("");
  const needsComment = value === "devuelto";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void record.mutateAsync({ decision: value, comment: comment.trim() || undefined }).then(
      () =>
        toast.show({
          tone: "success",
          title:
            value === "aprobado"
              ? "Anteproyecto aprobado por el Directorio"
              : "Devuelto a anteproyecto",
          description:
            value === "aprobado"
              ? "La Carta de aprobación quedó publicada en el expediente; se abren los planos técnicos."
              : "El arquitecto ve el motivo y vuelve a someter.",
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible registrar la decisión",
          description: errorMessage(error),
        }),
    );
  };

  return (
    <form onSubmit={submit} aria-label="Decisión del Directorio" className="mt-5 space-y-4">
      <fieldset>
        <legend className="text-sm font-semibold text-ink">
          Decisión del Directorio de Planificación
        </legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(Object.keys(BOARD_DECISION_LABELS) as BoardDecision[]).map((key) => (
            <label
              key={key}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                value === key ? "border-accent bg-accent-soft text-accent-strong" : "border-line",
              )}
            >
              <input
                type="radio"
                name="decision"
                className="h-4 w-4 accent-[var(--color-brand)]"
                checked={value === key}
                onChange={() => setValue(key)}
              />
              {BOARD_DECISION_LABELS[key]}
            </label>
          ))}
        </div>
      </fieldset>
      <FormField
        label={needsComment ? "Motivo" : "Observaciones (opcional)"}
        required={needsComment}
      >
        <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
      </FormField>
      {value === "aprobado" && (
        <p className="text-caption text-muted">
          Aprobar genera la Carta de aprobación (marcada como simulación hasta que Costasur autorice
          el sello digital) y la publica para el propietario.
        </p>
      )}
      <Button type="submit" disabled={record.isPending || (needsComment && !comment.trim())}>
        {record.isPending ? "Registrando…" : "Registrar decisión"}
      </Button>
    </form>
  );
}
