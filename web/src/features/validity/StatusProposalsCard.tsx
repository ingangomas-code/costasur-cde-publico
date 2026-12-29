import type { StatusProposal } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  SkeletonText,
  StatusBadge,
  useToast,
} from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useDecideProposal, useStatusProposals } from "./api";
import { TRIGGER_LABELS } from "./labels";

const PAGE = 8;

/**
 * Propuestas de cambio de estatus solar → villa (I8). El CDE las detecta (12 meses de obra sin
 * prórroga, o 5 años desde la compra); Control de Obras acepta o descarta. Sin datos del
 * propietario.
 */
export function StatusProposalsCard() {
  const query = useStatusProposals();
  const [shown, setShown] = useState(PAGE);
  const items = query.data?.proposals ?? [];
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Propuestas de estatus"
    >
      <SectionTitle
        eyebrow="El CDE propone · Control de Obras decide"
        title="Cambio de estatus solar → villa"
        aside={
          items.length > 0 && (
            <StatusBadge size="sm" tone="warning" label={`${items.length} por decidir`} />
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState compact icon="task_alt" title="Sin propuestas por decidir" />
        ) : (
          <>
            <ul className="divide-y divide-line" aria-label="Propuestas por decidir">
              {items.slice(0, shown).map((item) => (
                <ProposalRow key={item.id} item={item} />
              ))}
            </ul>
            {items.length > shown && (
              <Button
                className="mt-3"
                variant="ghost"
                size="sm"
                onClick={() => setShown((n) => n + PAGE)}
              >
                Ver más ({items.length - shown})
              </Button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function ProposalRow({ item }: { item: StatusProposal }) {
  const toast = useToast();
  const decide = useDecideProposal();
  const [note, setNote] = useState("");
  const act = (accept: boolean) =>
    void decide.mutateAsync({ id: item.id, accept, note: note || undefined }).then(
      () =>
        toast.show({
          tone: "success",
          title: accept ? `${item.property_code} pasa a villa` : "Propuesta descartada",
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible decidir",
          description: errorMessage(error),
        }),
    );
  return (
    <li className="py-3">
      <p className="font-semibold text-ink">
        {item.property_code}
        {item.sector && ` · ${item.sector}`}
      </p>
      <p className="text-caption text-muted">
        {TRIGGER_LABELS[item.trigger_kind]} · {item.detail}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          aria-label={`Motivo: ${item.property_code}`}
          placeholder="Motivo (obligatorio para descartar)"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button size="sm" onClick={() => act(true)} disabled={decide.isPending}>
          Pasar a villa
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => act(false)}
          disabled={!note.trim() || decide.isPending}
        >
          Descartar
        </Button>
      </div>
    </li>
  );
}
