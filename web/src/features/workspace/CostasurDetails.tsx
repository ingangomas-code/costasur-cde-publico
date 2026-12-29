import type { CostasurDocument, CostasurMessage } from "@cde/shared";
import { useState, type ReactNode } from "react";
import { cn, Icon } from "../../ui";
import { formatDateTime, versionLabel } from "../documents/logic";
import { documentKind, isForm, messageView } from "./costasur";
import { useWorkspaceMode } from "./mode";

type Tab = "comentar" | "detalles";

/**
 * Columna derecha en Documentación: quién lo emitió o presentó, cuándo y qué es. Costasur además
 * comenta las cartas y los formularios desde «Comentar» (0091); el visor PDF dibuja ahí el
 * redactor y los comentarios quedan debajo del documento.
 */
export function CostasurDetails({
  document,
  message,
  onComposerTarget,
  composeSignal = 0,
}: {
  document: CostasurDocument | null;
  message: CostasurMessage | null;
  onComposerTarget?: (element: HTMLDivElement | null) => void;
  /** Cambia cada vez que se coloca una marca: se abre «Comentar». */
  composeSignal?: number;
}) {
  const mode = useWorkspaceMode();
  const comments = mode.canAnnotate && Boolean(document?.current_version);
  const [chosen, setTab] = useState<Tab>("comentar");
  const tab: Tab = comments ? chosen : "detalles";

  // Al colocar una marca en el documento, se escribe aquí (se ajusta al renderizar, sin efecto).
  const [seenSignal, setSeenSignal] = useState(composeSignal);
  if (composeSignal !== seenSignal) {
    setSeenSignal(composeSignal);
    setTab("comentar");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pt-4 pb-2">
        <p className="text-heading text-ink">{comments ? "Revisión del documento" : "Detalles"}</p>
      </div>
      {comments && (
        <div
          role="tablist"
          aria-label="Revisión del documento"
          className="cde-seg mx-3 mb-2 flex gap-0.5 rounded-panel bg-canvas-sunken p-1"
        >
          {(
            [
              { id: "comentar", label: "Comentar", icon: "edit_note" },
              { id: "detalles", label: "Detalles", icon: "info" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={cn(
                "inline-flex h-7 flex-auto items-center justify-center gap-1 rounded-control px-1.5 text-caption font-medium whitespace-nowrap transition-colors pointer-coarse:h-9",
                tab === item.id
                  ? "bg-surface text-ink shadow-e1"
                  : "font-normal text-muted hover:text-ink-soft",
              )}
            >
              <Icon name={item.icon} size={14} />
              {item.label}
            </button>
          ))}
        </div>
      )}
      {/* Montado siempre para quien comenta: el visor PDF dibuja ahí el redactor. */}
      {comments && (
        <div className={cn("min-h-0 flex-1 overflow-y-auto p-3", tab !== "comentar" && "hidden")}>
          <div ref={onComposerTarget} />
        </div>
      )}
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-6",
          tab !== "detalles" && "hidden",
        )}
      >
        {document ? (
          <Fields>
            <Field label={isForm(document) ? "Presentado por" : "Emitido por"}>
              {document.issuer}
            </Field>
            <Field label="Tipo">{documentKind(document)}</Field>
            <Field label="Fecha">{formatDateTime(document.created_at)}</Field>
            {document.current_version && (
              <>
                <Field label="Archivo">{document.current_version.original_filename}</Field>
                <Field label="Versión">{versionLabel(document.current_version)}</Field>
              </>
            )}
            {document.description && <Field label="Nota">{document.description}</Field>}
          </Fields>
        ) : message ? (
          <Fields>
            <Field label="De">Costasur</Field>
            <Field label="Tipo">{messageView(message).label}</Field>
            <Field label="Fecha">{formatDateTime(message.created_at)}</Field>
            <Field label="Estado">{message.read_at ? "Leído" : "Sin leer"}</Field>
          </Fields>
        ) : (
          <p className="text-body text-muted">Elige un documento.</p>
        )}
        {document?.current_version && !mode.canAnnotate && mode.seesComments && (
          <p className="mt-4 flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
            <Icon name="south" size={16} className="mt-0.5 shrink-0 text-subtle" />
            {mode.canReply
              ? "Los comentarios, si los hay, están debajo del documento; respóndelos ahí."
              : "Los comentarios, si los hay, están debajo del documento."}
          </p>
        )}
      </div>
    </div>
  );
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">{children}</dl>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="text-label font-normal break-words text-ink">{children}</dd>
    </>
  );
}
