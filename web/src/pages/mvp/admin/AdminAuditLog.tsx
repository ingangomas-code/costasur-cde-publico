import { useState } from "react";
import { useAudit, type AuditEvent } from "../../../features/governance/api";
import {
  auditActionLabel,
  ENTITY_LABELS,
  entityLabel,
  formatDateTime,
} from "../../../features/governance/labels";
import { SectionTitle } from "../../../features/portal/PageLayout";
import { Button, DataTable, FormField, Select, type Column } from "../../../ui";

const ENTITY_OPTIONS = [
  "profiles",
  "user_roles",
  "project_members",
  "governance_requests",
  "properties",
  "projects",
].map((value) => ({ value, label: ENTITY_LABELS[value] ?? value }));

/** Campos que cambiaron en un evento de auditoría (metadata.old → metadata.new). */
function changedFields(event: AuditEvent): string {
  const meta = event.metadata as {
    old?: Record<string, unknown> | null;
    new?: Record<string, unknown> | null;
  };
  if (!meta.old || !meta.new) return "";
  const ignored = new Set(["updated_at", "created_at"]);
  return Object.keys(meta.new)
    .filter(
      (key) =>
        !ignored.has(key) && JSON.stringify(meta.old?.[key]) !== JSON.stringify(meta.new?.[key]),
    )
    .map((key) => `${key}: ${String(meta.old?.[key] ?? "—")} → ${String(meta.new?.[key] ?? "—")}`)
    .join(" · ");
}

const columns: Column<AuditEvent>[] = [
  {
    key: "when",
    header: "Fecha",
    className: "whitespace-nowrap text-caption text-muted",
    cell: (event) => formatDateTime(event.created_at),
  },
  {
    key: "actor",
    header: "Actor",
    cell: (event) => event.actor_name ?? (event.actor_id ? "Usuario" : "Sistema"),
  },
  {
    key: "action",
    header: "Acción",
    cell: (event) => (
      <span className="font-medium text-ink">
        {auditActionLabel(event.action)} · {entityLabel(event.entity_type)}
      </span>
    ),
  },
  {
    key: "detail",
    header: "Detalle",
    hideOnMobile: true,
    className: "max-w-md text-caption text-muted",
    cell: (event) => changedFields(event) || "—",
  },
];

/** Auditoría append-only (la escriben los triggers), paginada por cursor. */
export function AdminAuditLog() {
  const [entityType, setEntityType] = useState("");
  const audit = useAudit(entityType ? { entityType } : {});
  const events = audit.data?.events;

  return (
    <section className="space-y-5 rounded-panel border border-line bg-surface p-6">
      <SectionTitle
        eyebrow="Trazabilidad"
        title="Auditoría de cambios"
        aside={
          <FormField label="Entidad" className="w-48">
            <Select
              value={entityType}
              onChange={(event) => setEntityType(event.target.value)}
              placeholder="Todas"
              options={ENTITY_OPTIONS}
            />
          </FormField>
        }
      />
      <DataTable
        caption="Eventos de auditoría"
        columns={columns}
        rows={events}
        rowKey={(event) => event.id}
        loading={audit.isLoading}
        error={audit.error}
        onRetry={() => void audit.refetch()}
        emptyTitle="Sin eventos de auditoría con este filtro."
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-caption text-muted">
          {events ? `${events.length} eventos mostrados` : ""}
        </p>
        {audit.hasNextPage && (
          <Button
            variant="secondary"
            size="sm"
            loading={audit.isFetchingNextPage}
            onClick={() => void audit.fetchNextPage()}
          >
            Cargar más
          </Button>
        )}
      </div>
    </section>
  );
}
