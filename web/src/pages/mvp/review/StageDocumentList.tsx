import { ReviewIndicators } from "../../../features/architect/ReviewIndicators";
import type { ReviewRow } from "../../../features/architect/reviewStatus";
import type { DocumentWithCurrent } from "../../../features/documents";
import { categoryInfo, groupByCategory } from "../../../features/review/categories";
import { cn, Icon } from "../../../ui";

interface StageDocumentListProps {
  documents: DocumentWithCurrent[];
  reviews: ReviewRow[] | undefined;
  selectedId: string | null;
  onSelect: (documentId: string) => void;
  emptyText: string;
}

/** Columna «Planos y vistas»: documentos versionados de la etapa, agrupados por categoría. */
export function StageDocumentList({
  documents,
  reviews,
  selectedId,
  onSelect,
  emptyText,
}: StageDocumentListProps) {
  return (
    <aside className="border-b border-line bg-canvas-sunken @3xl:border-r @3xl:border-b-0">
      <div className="border-b border-line px-4 py-4">
        <p className="text-caption text-muted">Planos y vistas</p>
        <p className="mt-1 text-caption text-muted">{documents.length} documentos versionados</p>
      </div>
      <div className="max-h-[640px] overflow-y-auto p-3">
        {documents.length === 0 && (
          <p className="rounded-panel bg-warning-soft p-3 text-caption text-warning">{emptyText}</p>
        )}
        {groupByCategory(documents).map(([category, items]) => {
          const info = categoryInfo(category);
          return (
            <div key={category} className="mb-4">
              <p className="flex items-center gap-2 px-2 pb-2 text-caption text-muted">
                <Icon name={info.icon} size={16} />
                {info.label}
              </p>
              {items.map((document) => (
                <DocumentButton
                  key={document.id}
                  document={document}
                  reviews={reviews}
                  icon={info.icon}
                  selected={document.id === selectedId}
                  onSelect={onSelect}
                />
              ))}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

function DocumentButton({
  document,
  reviews,
  icon,
  selected,
  onSelect,
}: {
  document: DocumentWithCurrent;
  reviews: ReviewRow[] | undefined;
  icon: string;
  selected: boolean;
  onSelect: (documentId: string) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(document.id)}
      className={cn(
        "mb-0.5 flex w-full items-center gap-2.5 rounded-control p-2 text-left transition-[background-color,box-shadow]",
        selected ? "bg-surface shadow-e1" : "hover:bg-surface",
      )}
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-control bg-canvas-sunken text-muted">
        <Icon name={icon} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 block text-label break-words text-ink" title={document.title}>
          {document.title}
        </span>
        <span className="mt-0.5 block text-caption text-muted">
          V{document.current_version?.version_number ?? "—"}
        </span>
        <ReviewIndicators className="mt-1" document={document} reviews={reviews} />
      </span>
    </button>
  );
}
