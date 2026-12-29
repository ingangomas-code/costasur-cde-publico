import type { AnnotationStatus, AnnotationVisibility } from "@cde/shared";
import { useState } from "react";
import { cn, Icon, StatusBadge } from "../../../ui";
import { useUpdateAnnotation, type Annotation } from "../api";
import { visibleAnnotations } from "../annotations";
import { ANNOTATION_STATUS, ANNOTATION_TYPES, ANNOTATION_VISIBILITY } from "../labels";
import { formatDateTime, permissionAwareMessage } from "../logic";

interface AnnotationListProps {
  versionId: string;
  annotations: Annotation[];
  page: number;
  selectedId: string | null;
  /** Controles de estado y visibilidad: la BD solo deja al autor o a Administración. */
  canEdit: (annotation: Annotation) => boolean;
  onSelect: (annotation: Annotation) => void;
}

/** Lista lateral de anotaciones: de la página actual o de todo el documento. */
export function AnnotationList({
  versionId,
  annotations,
  page,
  selectedId,
  canEdit,
  onSelect,
}: AnnotationListProps) {
  const [scope, setScope] = useState<"page" | "all">("page");
  const [showArchived, setShowArchived] = useState(false);
  const items = visibleAnnotations(annotations, {
    page: scope === "page" ? page : undefined,
    showArchived,
  }).sort((a, b) => a.page_number - b.page_number || a.created_at.localeCompare(b.created_at));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-heading text-ink">Anotaciones</p>
        <div
          className="flex rounded-control bg-canvas-sunken p-0.5 text-caption"
          role="group"
          aria-label="Alcance"
        >
          {(["page", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={scope === value}
              onClick={() => setScope(value)}
              className={cn(
                "rounded-control px-2 py-1 font-medium transition-colors",
                scope === value
                  ? "bg-surface text-ink shadow-e1"
                  : "text-muted hover:text-ink-soft",
              )}
            >
              {value === "page" ? `Página ${page}` : `Todas (${annotations.length})`}
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="rounded-panel bg-canvas-sunken px-3 py-4 text-center text-label font-normal text-muted">
          {scope === "page" ? "Sin anotaciones en esta página." : "Sin anotaciones visibles."}
        </p>
      ) : (
        <ul className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto pr-1">
          {items.map((annotation) => (
            <AnnotationItem
              key={annotation.id}
              versionId={versionId}
              annotation={annotation}
              selected={annotation.id === selectedId}
              canEdit={canEdit(annotation)}
              onSelect={() => onSelect(annotation)}
            />
          ))}
        </ul>
      )}

      <label className="flex cursor-pointer items-center gap-2 text-caption text-muted">
        <input
          type="checkbox"
          className="size-3.5 accent-[var(--color-accent)]"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)}
        />
        Mostrar archivadas
      </label>
    </div>
  );
}

function AnnotationItem({
  versionId,
  annotation,
  selected,
  canEdit,
  onSelect,
}: {
  versionId: string;
  annotation: Annotation;
  selected: boolean;
  canEdit: boolean;
  onSelect: () => void;
}) {
  const update = useUpdateAnnotation(versionId);
  const [error, setError] = useState<string | null>(null);
  const type = ANNOTATION_TYPES[annotation.annotation_type];
  const visibility = ANNOTATION_VISIBILITY[annotation.visibility];
  const status = ANNOTATION_STATUS[annotation.status];

  async function change(patch: { status?: AnnotationStatus; visibility?: AnnotationVisibility }) {
    setError(null);
    try {
      await update.mutateAsync({ id: annotation.id, ...patch });
    } catch (reason) {
      setError(permissionAwareMessage(reason, "No fue posible actualizar la anotación."));
    }
  }

  return (
    <li
      className={cn(
        "rounded-panel border bg-surface p-3 text-body transition-colors",
        selected ? "border-accent ring-3 ring-accent-line" : "border-line hover:border-line-strong",
      )}
    >
      <button type="button" onClick={onSelect} className="flex w-full items-start gap-2 text-left">
        <Icon name={type.icon} size={16} className="mt-0.5 shrink-0 text-subtle" />
        <span className="min-w-0 flex-1">
          <span className="block text-caption text-muted">
            {type.label} · pág. {annotation.page_number} · {annotation.author_name ?? "Autor"} ·{" "}
            {formatDateTime(annotation.created_at)}
          </span>
          <span className="mt-0.5 block break-words text-ink-soft">
            {annotation.content || <em className="text-muted">Sin texto</em>}
          </span>
        </span>
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <StatusBadge
          size="sm"
          tone={visibility.tone}
          icon={visibility.icon}
          label={visibility.label}
        />
        <StatusBadge size="sm" tone={status.tone} icon={status.icon} label={status.label} />
      </div>
      {canEdit && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <select
            aria-label="Estado de la anotación"
            className="h-8 rounded-control border border-line-strong bg-surface px-2 text-caption"
            value={annotation.status}
            disabled={update.isPending}
            onChange={(event) => change({ status: event.target.value as AnnotationStatus })}
          >
            {(Object.keys(ANNOTATION_STATUS) as AnnotationStatus[]).map((value) => (
              <option key={value} value={value}>
                {ANNOTATION_STATUS[value].label}
              </option>
            ))}
          </select>
          <select
            aria-label="Visibilidad de la anotación"
            className="h-8 rounded-control border border-line-strong bg-surface px-2 text-caption"
            value={annotation.visibility}
            disabled={update.isPending}
            onChange={(event) => change({ visibility: event.target.value as AnnotationVisibility })}
          >
            {(Object.keys(ANNOTATION_VISIBILITY) as AnnotationVisibility[]).map((value) => (
              <option key={value} value={value}>
                {ANNOTATION_VISIBILITY[value].label}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-caption text-danger">
          {error}
        </p>
      )}
    </li>
  );
}
