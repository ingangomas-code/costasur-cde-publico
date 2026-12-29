import type { EnforcementAction } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  ConfirmButton,
  EmptyState,
  ErrorState,
  Input,
  SkeletonText,
  StatusBadge,
  useToast,
} from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useEnforcementActions, useInfractionCatalog, useSettleInfraction } from "./api";
import { IssueInfractionForm, type Recipient } from "./IssueInfractionForm";
import { formatUsd, SETTLEMENT } from "./labels";

const DAY = new Intl.DateTimeFormat("es-DO", { dateStyle: "medium", timeZone: "UTC" });
const formatDay = (value: string) => DAY.format(new Date(`${value}T00:00:00Z`));

/**
 * Sanciones con el catálogo de las 38 infracciones (R3.5, U5). Monto de referencia, reincidencia
 * ×2, plazo de 5 días hábiles y estado de pago los calcula la BD. Sin cobros (G8, ADR 0011).
 */
export function SanctionsCard({
  projectId,
  recipients,
  canIssue,
}: {
  projectId: string;
  recipients: Recipient[];
  canIssue: boolean;
}) {
  const actions = useEnforcementActions(projectId);
  const catalog = useInfractionCatalog();
  const [issuing, setIssuing] = useState(false);
  const sanctions = (actions.data ?? []).filter((a) => a.infraction_code);
  const open = sanctions.filter(
    (a) => a.settlement && a.settlement !== "saldada" && a.status !== "cancelled",
  );
  const factor = catalog.data?.rules.reincidencia_factor ?? 2;
  // Quien recibe sanciones (contratista, arquitecto) solo ve la tarjeta si tiene alguna.
  if (!canIssue && actions.isSuccess && sanctions.length === 0) return null;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Sanciones del expediente"
    >
      <SectionTitle
        eyebrow="Manual 2026 §9 · montos de referencia"
        title="Sanciones"
        aside={
          open.length > 0 && (
            <StatusBadge size="sm" tone="warning" label={`${open.length} por saldar`} />
          )
        }
      />
      <div className="mt-4 space-y-4">
        {actions.isLoading || catalog.isLoading ? (
          <SkeletonText lines={3} />
        ) : actions.error || catalog.error ? (
          <ErrorState
            error={actions.error ?? catalog.error}
            compact
            onRetry={() => void Promise.all([actions.refetch(), catalog.refetch()])}
          />
        ) : (
          <>
            {sanctions.length === 0 ? (
              <EmptyState compact icon="gavel" title="Sin sanciones registradas" />
            ) : (
              <ul className="divide-y divide-line" aria-label="Sanciones registradas">
                {sanctions.map((action) => (
                  <SanctionRow
                    key={action.id}
                    projectId={projectId}
                    action={action}
                    canSettle={canIssue}
                  />
                ))}
              </ul>
            )}
            {canIssue &&
              (issuing ? (
                <IssueInfractionForm
                  projectId={projectId}
                  catalog={catalog.data?.infractions ?? []}
                  factor={factor}
                  recipients={recipients}
                  existing={actions.data ?? []}
                  onDone={() => setIssuing(false)}
                />
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={recipients.length === 0}
                  onClick={() => setIssuing(true)}
                >
                  Registrar infracción
                </Button>
              ))}
          </>
        )}
      </div>
    </section>
  );
}

function SanctionRow({
  projectId,
  action,
  canSettle,
}: {
  projectId: string;
  action: EnforcementAction;
  canSettle: boolean;
}) {
  const toast = useToast();
  const settle = useSettleInfraction(projectId);
  const [receipt, setReceipt] = useState("");
  const state = action.settlement ? SETTLEMENT[action.settlement] : null;
  const pending = action.settlement !== "saldada" && action.status !== "cancelled";
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-ink">
            {action.title}{" "}
            <span className="font-normal text-muted">· {action.infraction_code}</span>
          </p>
          <p className="text-caption text-muted">
            {formatUsd(action.reference_amount_usd)} de referencia
            {(action.occurrence ?? 1) > 1 && ` · reincidencia (${action.occurrence}.ª vez)`}
            {action.recipient_name && ` · ${action.recipient_name}`}
            {action.payment_due && ` · plazo ${formatDay(action.payment_due)}`}
          </p>
          {action.response && (
            <p className="mt-1 text-caption text-muted">Respuesta: {action.response}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {state && <StatusBadge size="sm" tone={state.tone} label={state.label} />}
          {canSettle && pending && action.settlement && (
            <ConfirmButton
              ariaLabel={`Registrar pago: ${action.title}`}
              title="¿Registrar el pago?"
              description={`${action.title} (${action.infraction_code}) por ${formatUsd(action.reference_amount_usd)} de referencia quedará saldada. Hágalo solo con el comprobante a mano.`}
              confirmLabel="Registrar pago"
              pending={settle.isPending}
              body={
                <Input
                  aria-label="Recibo o referencia del pago (opcional)"
                  placeholder="Recibo o referencia (opcional)"
                  value={receipt}
                  maxLength={500}
                  onChange={(e) => setReceipt(e.target.value)}
                />
              }
              onConfirm={() =>
                settle.mutateAsync({ id: action.id, note: receipt.trim() || undefined }).then(
                  () => toast.show({ tone: "success", title: "Pago registrado" }),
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
              Registrar pago
            </ConfirmButton>
          )}
        </div>
      </div>
    </li>
  );
}
