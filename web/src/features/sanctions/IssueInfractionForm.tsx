import type { EnforcementAction, Infraction } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Select, Textarea, useToast } from "../../ui";
import { useIssueInfraction } from "./api";
import { formatUsd, previewAmount, quantityLabel, unitLabel } from "./labels";

export interface Recipient {
  user_id: string;
  label: string;
}

/** Registrar una sanción eligiendo la infracción del catálogo (Manual 2026 §9). */
export function IssueInfractionForm({
  projectId,
  catalog,
  factor,
  recipients,
  existing,
  onDone,
}: {
  projectId: string;
  catalog: Infraction[];
  factor: number;
  recipients: Recipient[];
  existing: EnforcementAction[];
  onDone: () => void;
}) {
  const toast = useToast();
  const issue = useIssueInfraction(projectId);
  const [code, setCode] = useState("");
  const [recipient, setRecipient] = useState(recipients[0]?.user_id ?? "");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const infraction = catalog.find((i) => i.code === code) ?? null;
  const qtyLabel = infraction ? quantityLabel(infraction.unit) : null;
  const qty = Number(quantity);
  const qtyOk =
    !qtyLabel || (qty > 0 && (infraction?.unit !== "por_semana" || Number.isInteger(qty)));
  const repeated = existing.some((a) => a.infraction_code === code && a.status !== "cancelled");

  return (
    <form
      aria-label="Registrar infracción"
      className="space-y-3 rounded-panel bg-canvas-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void issue
          .mutateAsync({
            code,
            recipientId: recipient,
            quantity: qtyLabel ? qty : undefined,
            note: note || undefined,
          })
          .then(
            ({ action }) => {
              toast.show({
                tone: "success",
                title: "Sanción registrada",
                description: `${formatUsd(action.reference_amount_usd)} de referencia${(action.occurrence ?? 1) > 1 ? " (reincidencia)" : ""}.`,
              });
              onDone();
            },
            (error: unknown) =>
              toast.show({
                tone: "error",
                title: "No fue posible registrar la sanción",
                description: errorMessage(error),
              }),
          );
      }}
    >
      <FormField label="Infracción (Manual 2026 §9)" required>
        <Select
          value={code}
          placeholder="Elija la infracción"
          onChange={(e) => setCode(e.target.value)}
          options={catalog.map((i) => ({
            value: i.code,
            label: `§${i.section} · ${i.description}`,
          }))}
        />
      </FormField>
      {infraction && (
        <div className="rounded-xl bg-surface px-3 py-2 text-caption text-muted" role="note">
          <p>
            {infraction.code} · {formatUsd(infraction.reference_amount_usd)}{" "}
            {unitLabel(infraction.unit)} · gravedad {infraction.severity}
            {infraction.detail && ` · además: ${infraction.detail}`}
          </p>
          {infraction.cde_note && <p className="mt-1 text-ink">{infraction.cde_note}</p>}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Destinatario" required>
          <Select
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            options={recipients.map((r) => ({ value: r.user_id, label: r.label }))}
          />
        </FormField>
        {qtyLabel && (
          <FormField label={qtyLabel} required>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step={infraction?.unit === "por_semana" ? 1 : 0.5}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </FormField>
        )}
      </div>
      <FormField label="Observación (opcional)">
        <Textarea
          rows={2}
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </FormField>
      {infraction && qtyOk && (
        <p className="text-sm text-ink" role="status">
          Monto de referencia:{" "}
          <strong>{formatUsd(previewAmount(infraction, qty, repeated, factor))}</strong>
          {repeated && ` (reincidencia ×${factor})`}. El CDE no cobra: el pago se hace a Costasur y
          aquí solo se registra.
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={!infraction || !recipient || !qtyOk || issue.isPending}
        >
          Registrar sanción
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
