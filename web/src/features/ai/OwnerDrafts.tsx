import type { OwnerDraft } from "@cde/shared";
import { Link } from "react-router-dom";
import { Button, Icon } from "../../ui";
import { PROJECT_TYPE_LABELS } from "../projects/labels";
import { useDiscardDraft, useOwnerDrafts } from "./api";

/** Borradores privados que el asistente preparó al propietario (Costasur no los ve). */
export function OwnerDrafts() {
  const drafts = useOwnerDrafts();
  const list = drafts.data?.drafts ?? [];
  if (!list.length) return null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold text-ink">Sus borradores (solo usted los ve)</h3>
      <ul className="mt-2 space-y-2" aria-label="Borradores del asistente">
        {list.map((d) => (
          <DraftItem key={d.id} draft={d} />
        ))}
      </ul>
    </div>
  );
}

function DraftItem({ draft }: { draft: OwnerDraft }) {
  const discard = useDiscardDraft();
  const type = draft.project_type
    ? (PROJECT_TYPE_LABELS as Record<string, string>)[draft.project_type]
    : "";
  return (
    <li className="cde-glass-pill rounded-panel px-4 py-3 text-sm">
      <p className="font-semibold text-ink">
        {draft.title}
        <span className="font-normal text-muted">
          {" "}
          · {type}
          {draft.property_code ? ` · ${draft.property_code}` : ""}
        </span>
      </p>
      {draft.notes && <p className="mt-1 text-muted">{draft.notes}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Link
          to="/propietario/mis-propiedades?nuevo=1"
          className="inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline"
        >
          <Icon name="add_circle" size={16} />
          Abrir el trámite yo mismo
        </Link>
        <Button
          size="sm"
          variant="ghost"
          disabled={discard.isPending}
          onClick={() => discard.mutate(draft.id)}
        >
          Descartar
        </Button>
      </div>
    </li>
  );
}
