import type { CostasurDocument, CostasurMessage } from "@cde/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EmptyState, Icon } from "../../ui";
import { useMarkNotificationRead } from "../notifications/api";
import { correspondenceKey } from "./api";
import { messageText, messageView, shortDate } from "./costasur";
import { DocumentCanvas, useOpenVersion } from "./DocumentCanvas";
import { useWorkspaceMode } from "./mode";
import { BarDocument } from "./ViewerBar";

/**
 * Centro del visor en Documentación: la carta, el formulario o el documento, con sus versiones y
 * sus comentarios debajo (0091), o el aviso de Costasur.
 */
export function CostasurViewer({
  projectId,
  document,
  message,
  barTarget,
  asideTarget = null,
  onCompose,
}: {
  projectId: string;
  document: CostasurDocument | null;
  message: CostasurMessage | null;
  barTarget: HTMLElement | null;
  /** Columna derecha donde Costasur escribe y marca. */
  asideTarget?: HTMLElement | null;
  onCompose?: () => void;
}) {
  if (document) {
    return document.current_version ? (
      <IssuedDocument
        key={document.id}
        document={document}
        barTarget={barTarget}
        asideTarget={asideTarget}
        onCompose={onCompose}
      />
    ) : (
      <Centered title={document.title} description="Este documento todavía no tiene archivo." />
    );
  }
  if (message) return <Message projectId={projectId} message={message} barTarget={barTarget} />;
  return (
    <Centered
      title="Elige un documento"
      description="A la izquierda están las cartas, los documentos y los avisos de Costasur."
    />
  );
}

function Centered({ title, description }: { title: string; description: string }) {
  return (
    <div className="grid h-full place-items-center p-6">
      <EmptyState compact icon="mail" title={title} description={description} />
    </div>
  );
}

function IssuedDocument({
  document,
  barTarget,
  asideTarget,
  onCompose,
}: {
  document: CostasurDocument;
  barTarget: HTMLElement | null;
  asideTarget: HTMLElement | null;
  onCompose?: (() => void) | undefined;
}) {
  const mode = useWorkspaceMode();
  const [versionId, setVersionId] = useState<string | null>(null);
  const open = useOpenVersion(document.id, versionId);
  if (open.state !== "ready") return open.view;
  return (
    <>
      {barTarget &&
        createPortal(
          <BarDocument
            title={document.title}
            versionId={open.version.id}
            versionNumber={open.version.version_number}
            olderVersion={!open.isCurrent}
          />,
          barTarget,
        )}
      <DocumentCanvas
        document={open.document}
        version={open.version}
        versions={open.versions}
        canAnnotate={open.isCurrent && mode.canAnnotate}
        asideTarget={asideTarget}
        onVersion={setVersionId}
        onCompose={onCompose}
        kind="documento"
      />
    </>
  );
}

/** Aviso de Costasur como carta corta; al abrirlo queda leído. */
function Message({
  projectId,
  message,
  barTarget,
}: {
  projectId: string;
  message: CostasurMessage;
  barTarget: HTMLElement | null;
}) {
  const markRead = useMarkNotificationRead();
  const queryClient = useQueryClient();
  const tried = useRef<string | null>(null);
  const view = messageView(message);

  useEffect(() => {
    if (message.read_at || tried.current === message.id) return;
    tried.current = message.id;
    markRead.mutate(message.id, {
      onSuccess: () =>
        void queryClient.invalidateQueries({ queryKey: correspondenceKey(projectId) }),
    });
  }, [markRead, message.id, message.read_at, projectId, queryClient]);

  return (
    <div className="h-full overflow-y-auto px-4 pt-6 pb-10">
      {barTarget && createPortal(<BarDocument title={view.label} />, barTarget)}
      <article className="mx-auto max-w-xl rounded-panel bg-surface p-5 shadow-e2">
        <header className="mb-4 flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong">
            <Icon name={view.icon} size={18} />
          </span>
          <div className="min-w-0">
            <p className="text-label text-ink">{message.title}</p>
            <p className="text-caption text-muted">
              Costasur · {view.label} · {shortDate(message.created_at)}
            </p>
          </div>
        </header>
        <p className="text-body whitespace-pre-line text-ink-soft">{messageText(message)}</p>
      </article>
    </div>
  );
}
