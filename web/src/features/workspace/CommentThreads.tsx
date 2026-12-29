import type { AnnotationThreadView } from "@cde/shared";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { errorMessage } from "../../lib/api";
import { useSession } from "../../lib/session";
import { Button, cn, Icon, Input, StatusBadge, useToast } from "../../ui";
import { useReplyAnnotation, useUpdateAnnotation } from "../documents/api";
import { ANNOTATION_TYPES } from "../documents/labels";
import { shortDate } from "./costasur";
import { useWorkspaceMode } from "./mode";

/** Hilos que se ven debajo del documento y cuál está elegido (el mismo que en la lámina). */
interface CommentThreadsProps {
  documentId: string;
  threads: AnnotationThreadView[];
  /** Versión que se está viendo. */
  versionNumber: number;
  selectedId: string | null;
  /** Número de cada marca de la versión que se ve (el mismo que en la lámina). */
  numbers: Map<string, number>;
  onSelect: (thread: AnnotationThreadView) => void;
  /** Captura de la zona marcada (marcas de la versión que se ve). */
  capture?: (thread: AnnotationThreadView) => Promise<string | null>;
}

/** Atributo para que el redactor de la derecha abra y muestre esta lista. */
export const COMMENTS_ANCHOR = "data-comments-for";

/**
 * Trae un elemento a la vista desplazando solo la lámina del visor (no la página entera, que
 * movería el visor fuera de su sitio).
 */
export function revealInViewer(element: HTMLElement, align: "start" | "nearest") {
  const scroller = element.closest<HTMLElement>("[data-viewer-scroll]");
  if (!scroller) return;
  const box = scroller.getBoundingClientRect();
  const target = element.getBoundingClientRect();
  const margin = 12;
  let delta = 0;
  if (align === "start" || target.top < box.top) delta = target.top - box.top - margin;
  else if (target.bottom > box.bottom) delta = target.bottom - box.bottom + margin;
  if (delta !== 0) scroller.scrollBy?.({ top: delta, behavior: "smooth" });
}

/**
 * Comentarios del documento, plegados debajo de él (0091): primero los de la versión que se ve y
 * luego los de otras versiones, cada uno con sus respuestas. Costasur los escribe desde la columna
 * derecha; el arquitecto y el contratista los responden aquí; el propietario solo los lee.
 */
export function CommentThreads({
  documentId,
  threads,
  versionNumber,
  selectedId,
  numbers,
  onSelect,
  capture,
}: CommentThreadsProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);

  // Al elegir una marca en la lámina, su comentario se abre (al renderizar) y queda a la vista.
  const [seenSelected, setSeenSelected] = useState(selectedId);
  if (selectedId !== seenSelected) {
    setSeenSelected(selectedId);
    if (selectedId && threads.some((thread) => thread.id === selectedId)) setOpen(true);
  }
  useEffect(() => {
    if (!selectedId || !threads.some((thread) => thread.id === selectedId)) return;
    const frame = requestAnimationFrame(() => {
      const item = root.current?.querySelector<HTMLElement>(`[data-thread="${selectedId}"]`);
      if (item) revealInViewer(item, "nearest");
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, threads]);

  if (threads.length === 0) return null;
  const here = threads.filter((thread) => thread.version_number === versionNumber);
  const rest = threads.filter((thread) => thread.version_number !== versionNumber);
  const pending = threads.filter((thread) => thread.status === "open").length;

  return (
    <details
      ref={root}
      {...{ [COMMENTS_ANCHOR]: documentId }}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group w-full rounded-panel border border-line bg-surface"
    >
      <summary className="grid cursor-pointer list-none grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 rounded-panel px-3 py-2.5 transition-colors hover:bg-canvas-sunken">
        <Icon
          name="chevron_right"
          size={16}
          className="text-subtle transition-transform group-open:rotate-90"
        />
        <span className="min-w-0">
          <span className="block text-label font-semibold text-ink">Comentarios</span>
          <span className="block truncate text-caption text-muted">
            {threads.length} en total · {here.length} en la v{versionNumber}
          </span>
        </span>
        {pending > 0 ? (
          <StatusBadge
            size="sm"
            tone="warning"
            label={`${pending} ${pending === 1 ? "abierto" : "abiertos"}`}
          />
        ) : (
          <StatusBadge size="sm" tone="success" label="Todo resuelto" />
        )}
      </summary>
      <div className="space-y-2 px-3 pb-3">
        {here.length > 0 && (
          <Section title={`En la v${versionNumber}`}>
            {here.map((thread) => (
              <Thread
                key={thread.id}
                documentId={documentId}
                thread={thread}
                number={numbers.get(thread.id)}
                selected={thread.id === selectedId}
                onSelect={() => onSelect(thread)}
                capture={
                  open && capture && numbers.has(thread.id) ? () => capture(thread) : undefined
                }
              />
            ))}
          </Section>
        )}
        {rest.length > 0 && (
          <Section title="De otras versiones" spaced={here.length > 0}>
            {rest.map((thread) => (
              <Thread
                key={thread.id}
                documentId={documentId}
                thread={thread}
                selected={thread.id === selectedId}
                onSelect={() => onSelect(thread)}
              />
            ))}
          </Section>
        )}
      </div>
    </details>
  );
}

function Section({
  title,
  spaced = false,
  children,
}: {
  title: string;
  spaced?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <p className={cn("px-1 text-caption font-medium text-muted", spaced && "pt-1")}>{title}</p>
      <ul className="flex flex-col gap-2">{children}</ul>
    </>
  );
}

function Thread({
  documentId,
  thread,
  number,
  selected,
  onSelect,
  capture,
}: {
  documentId: string;
  thread: AnnotationThreadView;
  number?: number | undefined;
  selected: boolean;
  onSelect: () => void;
  capture?: (() => Promise<string | null>) | undefined;
}) {
  const mode = useWorkspaceMode();
  const { profile, hasRole } = useSession();
  const toast = useToast();
  const update = useUpdateAnnotation(thread.document_version_id, documentId);
  const type = ANNOTATION_TYPES[thread.annotation_type];
  const open = thread.status === "open";
  // La base deja cambiar el estado solo a su autor (o a Administración).
  const canResolve =
    open && mode.canAnnotate && (thread.author_id === profile?.id || hasRole("admin_general"));

  function resolve() {
    update.mutate(
      { id: thread.id, status: "resolved" },
      {
        onError: (error) =>
          toast.show({
            tone: "error",
            title: "No se pudo resolver",
            description: errorMessage(error),
          }),
      },
    );
  }

  return (
    <li
      data-thread={thread.id}
      className={cn(
        "rounded-panel border bg-surface p-3 text-body transition-colors",
        selected ? "border-accent ring-3 ring-accent-line" : "border-line hover:border-line-strong",
      )}
    >
      <button type="button" onClick={onSelect} className="flex w-full items-start gap-2 text-left">
        <Icon name={type.icon} size={16} className="mt-0.5 shrink-0 text-subtle" />
        <span className="min-w-0 flex-1">
          <span className="block text-caption text-muted">
            {type.label}
            {number !== undefined && ` #${number}`} · v{thread.version_number} ·{" "}
            {thread.author_label} · {shortDate(thread.created_at)}
          </span>
          <span className="mt-0.5 block break-words text-ink-soft">
            {thread.content || <em className="text-muted">Sin texto</em>}
          </span>
        </span>
      </button>
      {capture && <Capture load={capture} label={`${type.label} #${number ?? ""}`} />}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-6">
        {open ? (
          <StatusBadge size="sm" tone="warning" label="Abierto" />
        ) : (
          <StatusBadge size="sm" tone="success" label="Resuelto" />
        )}
        {canResolve && (
          <Button
            size="sm"
            variant="ghost"
            icon="task_alt"
            loading={update.isPending}
            onClick={resolve}
          >
            Resolver
          </Button>
        )}
      </div>
      {thread.replies.length > 0 && (
        <div className="mt-2 ml-6 space-y-2 border-l border-line pl-2.5">
          {thread.replies.map((reply) => (
            <div key={reply.id}>
              <p className="text-caption text-muted">
                {reply.author_label} · {shortDate(reply.created_at)}
              </p>
              <p className="mt-0.5 text-label font-normal break-words text-ink-soft">
                {reply.content}
              </p>
            </div>
          ))}
        </div>
      )}
      {open && mode.canReply && <ReplyField documentId={documentId} annotationId={thread.id} />}
    </li>
  );
}

/** Captura de la zona marcada, ligada al comentario (se pinta de la propia versión). */
function Capture({ load, label }: { load: () => Promise<string | null>; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const loader = useRef(load);
  useEffect(() => {
    let cancelled = false;
    void loader.current().then((image) => {
      if (!cancelled) setSrc(image);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  if (!src) return null;
  return (
    <div className="mt-2 flex items-center gap-2 pl-6">
      <span className="h-16 w-24 shrink-0 overflow-hidden rounded-control border border-line bg-surface">
        <img src={src} alt={`Captura: ${label}`} className="h-full w-full object-cover" />
      </span>
      <span className="text-caption text-muted">Captura de la marca</span>
    </div>
  );
}

/** Respuesta en una línea: Enter la envía. */
function ReplyField({ documentId, annotationId }: { documentId: string; annotationId: string }) {
  const reply = useReplyAnnotation(documentId);
  const toast = useToast();
  const [text, setText] = useState("");

  function send(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const content = text.trim();
    if (!content || reply.isPending) return;
    reply.mutate(
      { annotationId, content },
      {
        onSuccess: () => setText(""),
        onError: (error) =>
          toast.show({
            tone: "error",
            title: "No se pudo enviar la respuesta",
            description: errorMessage(error),
          }),
      },
    );
  }

  return (
    <div className="mt-2 pl-6">
      <Input
        aria-label="Responder"
        placeholder="Responder… (Enter para enviar)"
        maxLength={5000}
        value={text}
        disabled={reply.isPending}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={send}
      />
    </div>
  );
}
