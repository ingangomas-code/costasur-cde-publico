import type { PendingExtension } from "@cde/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../../lib/api";
import { Button, EmptyState, ErrorState, Input, SkeletonText, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useDecideExtension, useExtensionsInbox } from "./api";
import { formatDay } from "./labels";

const ROLE_LABEL: Record<string, string> = {
  contratista: "contratista",
  arquitecto: "arquitecto",
  propietario: "propietario",
};

/** Bandeja del Directorio de Planificación (Administración General, D1): prórrogas pendientes. */
export function ExtensionsInboxCard({ projectHref }: { projectHref: (id: string) => string }) {
  const query = useExtensionsInbox();
  const items = query.data?.extensions ?? [];
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Prórrogas de licencia"
    >
      <SectionTitle eyebrow="Directorio de Planificación" title="Prórrogas de licencia" />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState compact icon="event_available" title="Sin prórrogas pendientes" />
        ) : (
          <ul className="divide-y divide-line" aria-label="Prórrogas pendientes">
            {items.map((item) => (
              <ExtensionRow key={item.id} item={item} href={projectHref(item.project_id)} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ExtensionRow({ item, href }: { item: PendingExtension; href: string }) {
  const toast = useToast();
  const decide = useDecideExtension();
  const [note, setNote] = useState("");
  const act = (approve: boolean) =>
    void decide
      .mutateAsync({ id: item.id, projectId: item.project_id, approve, note: note || undefined })
      .then(
        () =>
          toast.show({
            tone: "success",
            title: approve ? "Prórroga aprobada" : "Prórroga rechazada",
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
      <Link to={href} className="font-semibold text-ink hover:text-accent-strong">
        {item.project_code} · {item.license_number}
      </Link>
      <p className="text-caption text-muted">
        De {formatDay(item.previous_until)} a {formatDay(item.requested_until)} · {item.reason}
      </p>
      <p className="mt-1 text-caption text-muted">
        Pedida por{" "}
        {item.requested_by_role
          ? `el ${ROLE_LABEL[item.requested_by_role] ?? item.requested_by_role}`
          : "Control de Obras"}
        {item.schedule_title && (
          <>
            {" · Cronograma: "}
            <Link
              to={`${href}/documentos`}
              className="font-semibold text-accent-strong hover:underline"
            >
              «{item.schedule_title}»
            </Link>
          </>
        )}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          aria-label={`Nota del Directorio: ${item.project_code}`}
          placeholder="Nota (obligatoria si se rechaza)"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button size="sm" variant="confirm" onClick={() => act(true)} disabled={decide.isPending}>
          Aprobar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => act(false)}
          disabled={!note.trim() || decide.isPending}
        >
          Rechazar
        </Button>
      </div>
    </li>
  );
}
