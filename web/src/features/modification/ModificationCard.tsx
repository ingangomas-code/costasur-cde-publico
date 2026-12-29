import type {
  ModificationState,
  ModificationStatus,
  OpenModification as OpenItem,
} from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  ConfirmButton,
  ErrorState,
  FormField,
  Input,
  SkeletonText,
  StatusBadge,
  Textarea,
  useToast,
  type StatusTone,
} from "../../ui";
import { CDE_STATE } from "../documents/labels";
import { SectionTitle } from "../portal/PageLayout";
import {
  useModifications,
  useOpenModification,
  useRejectModification,
  useWithdrawModification,
} from "./api";
import { EscalateForm } from "./EscalateForm";
import { ScopeAlertForm } from "./ScopeAlertForm";

export type ModificationAudience = "tramita" | "revision" | "control" | "lectura";

const STATUS: Record<ModificationStatus, { label: string; tone: StatusTone }> = {
  abierta: { label: "En revisión", tone: "info" },
  aprobada: { label: "Aprobada", tone: "success" },
  rechazada: { label: "Rechazada", tone: "danger" },
  retirada: { label: "Retirada", tone: "neutral" },
};

const DAY = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeZone: "America/Santo_Domingo",
});

/** Modificaciones abiertas (0084: pueden ir varias en paralelo; datos viejos traen solo «open»). */
const openList = (state: ModificationState): OpenItem[] =>
  state.open_list ?? (state.open ? [state.open] : []);

/**
 * Modificaciones con los planos aprobados (R3.4, 0084): un botón y un motivo abren la revisión de
 * Planificación sin detener la obra; pueden ir varias en paralelo y también las pide el
 * contratista. En un mantenimiento, el cambio a trámite mayor.
 */
export function ModificationCard({
  projectId,
  audience,
}: {
  projectId: string;
  audience: ModificationAudience;
}) {
  const query = useModifications(projectId);
  const state = query.data;
  if (
    state &&
    openList(state).length === 0 &&
    state.history.length === 0 &&
    !state.scope_alert &&
    !(audience === "tramita" && (state.can_modify || state.can_escalate)) &&
    !(audience === "control" && state.can_escalate)
  ) {
    return null;
  }
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Modificaciones del proyecto"
    >
      <SectionTitle
        eyebrow="Planos aprobados"
        title={state?.can_escalate ? "Ampliar el alcance" : "Modificaciones del proyecto"}
        aside={
          state &&
          openList(state).length > 0 && (
            <StatusBadge
              size="sm"
              tone="info"
              label={
                openList(state).length === 1
                  ? "Modificación en revisión"
                  : `${openList(state).length} modificaciones en revisión`
              }
            />
          )
        }
      />
      <div className="mt-4 space-y-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !state ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <Body projectId={projectId} state={state} audience={audience} />
        )}
      </div>
    </section>
  );
}

function Body({
  projectId,
  state,
  audience,
}: {
  projectId: string;
  state: ModificationState;
  audience: ModificationAudience;
}) {
  return (
    <>
      {openList(state).map((open) => (
        <OpenModification key={open.id} projectId={projectId} open={open} audience={audience} />
      ))}
      {audience === "tramita" && state.can_modify && (
        <OpenForm projectId={projectId} another={openList(state).length > 0} />
      )}
      {state.scope_alert && (
        <p role="alert" className="rounded-panel bg-danger-soft px-4 py-3 text-sm text-danger">
          Control de Obras paralizó la obra: el alcance excede el mantenimiento (
          {state.scope_alert.note}). Hay que cambiar el trámite a mayor.
        </p>
      )}
      {audience === "tramita" && state.can_escalate && (
        <EscalateForm projectId={projectId} halted={Boolean(state.scope_alert)} />
      )}
      {audience === "control" && state.can_escalate && !state.scope_alert && (
        <ScopeAlertForm projectId={projectId} />
      )}
      {state.history.length > 0 && (
        <ul className="divide-y divide-line" aria-label="Modificaciones anteriores">
          {state.history.map((item) => (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 text-sm">
                <p className="font-semibold text-ink">{item.reason}</p>
                <p className="text-caption text-muted">
                  {DAY.format(new Date(item.opened_at))}
                  {item.decision_note && ` · ${item.decision_note}`}
                </p>
              </div>
              <StatusBadge
                size="sm"
                tone={STATUS[item.status].tone}
                label={STATUS[item.status].label}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function OpenForm({ projectId, another }: { projectId: string; another: boolean }) {
  const toast = useToast();
  const open = useOpenModification(projectId);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  if (!asking) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {another
            ? "¿Otro cambio? Puede pedir otra modificación en paralelo."
            : "¿Cambia algo del proyecto aprobado? Pida una modificación: Arquitectura revisa los planos nuevos y la obra sigue mientras tanto."}
        </p>
        <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
          {another ? "Solicitar otra modificación" : "Solicitar modificación"}
        </Button>
      </div>
    );
  }
  return (
    <form
      aria-label="Solicitar modificación"
      className="space-y-3 rounded-panel bg-canvas-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void open.mutateAsync(reason).then(
          () =>
            toast.show({
              tone: "success",
              title: "Modificación abierta",
              description: "Cargue las nuevas versiones de los planos en el juego de planos.",
            }),
          (error: unknown) =>
            toast.show({
              tone: "error",
              title: "No fue posible abrir la modificación",
              description: errorMessage(error),
            }),
        );
      }}
    >
      <FormField label="Motivo" required>
        <Textarea
          rows={2}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={reason.trim().length < 5 || open.isPending}>
          Solicitar modificación
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function OpenModification({
  projectId,
  open,
  audience,
}: {
  projectId: string;
  open: OpenItem;
  audience: ModificationAudience;
}) {
  const toast = useToast();
  const withdraw = useWithdrawModification(projectId);
  const reject = useRejectModification(projectId);
  const [note, setNote] = useState("");
  const run = (promise: Promise<unknown>, success: string) =>
    void promise.then(
      () => toast.show({ tone: "success", title: success }),
      (error: unknown) =>
        toast.show({ tone: "error", title: "No fue posible", description: errorMessage(error) }),
    );

  return (
    <div className="space-y-3">
      <div className="rounded-panel bg-canvas-sunken px-4 py-3 text-sm">
        <p className="font-semibold text-ink">{open.reason}</p>
        <p className="text-caption text-muted">
          Abierta el {DAY.format(new Date(open.opened_at))}. La obra sigue; en obra vale lo aprobado
          hasta que Arquitectura apruebe las nuevas versiones.
        </p>
      </div>
      {open.documents.length === 0 ? (
        <p className="text-sm text-muted">
          {audience === "tramita"
            ? "Cargue las nuevas versiones de los planos en el juego de planos."
            : "Todavía no hay planos nuevos cargados."}
        </p>
      ) : (
        <ul className="divide-y divide-line" aria-label="Planos de la modificación">
          {open.documents.map((doc) => (
            <li
              key={doc.document_id}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span className="min-w-0 text-ink">
                {doc.title} · v{doc.version_number}
              </span>
              <StatusBadge
                size="sm"
                tone={CDE_STATE[doc.cde_state].tone}
                icon={CDE_STATE[doc.cde_state].icon}
                label={CDE_STATE[doc.cde_state].label}
              />
            </li>
          ))}
        </ul>
      )}
      {audience === "tramita" && open.requested_by_me && open.documents.length === 0 && (
        <ConfirmButton
          title="¿Retirar la modificación?"
          description="La modificación se cierra sin cambios: en obra sigue valiendo lo aprobado. Queda en el historial del expediente."
          confirmLabel="Retirar"
          confirmVariant="danger"
          pending={withdraw.isPending}
          onConfirm={() =>
            withdraw.mutateAsync(open.id).then(
              () => toast.show({ tone: "success", title: "Modificación retirada" }),
              (error: unknown) => {
                toast.show({
                  tone: "error",
                  title: "No fue posible",
                  description: errorMessage(error),
                });
                throw error;
              },
            )
          }
        >
          Retirar la modificación
        </ConfirmButton>
      )}
      {audience === "revision" && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Motivo del rechazo de la modificación"
            placeholder="Motivo del rechazo"
            value={note}
            maxLength={1000}
            onChange={(e) => setNote(e.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={!note.trim() || reject.isPending}
            onClick={() => run(reject.mutateAsync({ id: open.id, note }), "Modificación rechazada")}
          >
            Rechazar la modificación
          </Button>
        </div>
      )}
    </div>
  );
}
