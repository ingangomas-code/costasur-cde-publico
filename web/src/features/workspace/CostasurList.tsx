import type { CorrespondenceResponse, CostasurDocument } from "@cde/shared";
import type { ReactNode } from "react";
import { cn, Icon } from "../../ui";
import { versionDownloadUrl } from "../documents/api";
import {
  documentIcon,
  messageText,
  messageView,
  shortDate,
  upcoming,
  type CostasurPick,
} from "./costasur";

/**
 * Columna izquierda de Documentación: las cartas y documentos que emitió Costasur, los
 * formularios del expediente, los demás documentos que cada uno ve fuera de los espacios
 * (ADR 0021), los avisos de Costasur y lo que se emitirá más adelante.
 */
export function CostasurList({
  data,
  projectType,
  picked,
  onPick,
}: {
  data: CorrespondenceResponse;
  projectType: string;
  picked: CostasurPick | null;
  onPick: (pick: CostasurPick) => void;
}) {
  const next = upcoming(data, projectType);
  const forms = data.forms ?? [];
  const others = data.others ?? [];
  const total = data.documents.length + forms.length + others.length + data.messages.length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3">
        <p className="truncate text-heading text-ink">Documentación del expediente</p>
        <span className="text-caption text-muted tabular-nums">{total}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        <Group title="Cartas y aprobaciones" count={data.documents.length}>
          {data.documents.length === 0 && <Empty>Costasur todavía no ha emitido documentos.</Empty>}
          {data.documents.map((document) => (
            <Row
              key={document.id}
              icon={documentIcon(document)}
              title={document.title}
              meta={documentMeta(document)}
              selected={picked?.kind === "document" && picked.id === document.id}
              onClick={() => onPick({ kind: "document", id: document.id })}
              downloadVersionId={document.current_version?.id}
            />
          ))}
        </Group>
        {forms.length > 0 && (
          <Group title="Formularios" count={forms.length}>
            {forms.map((document) => (
              <Row
                key={document.id}
                icon="assignment"
                title={document.title}
                meta={documentMeta(document)}
                selected={picked?.kind === "document" && picked.id === document.id}
                onClick={() => onPick({ kind: "document", id: document.id })}
                downloadVersionId={document.current_version?.id}
              />
            ))}
          </Group>
        )}
        {others.length > 0 && (
          <Group title="Otros documentos" count={others.length}>
            {others.map((document) => (
              <Row
                key={document.id}
                icon={documentIcon(document)}
                title={document.title}
                meta={documentMeta(document)}
                selected={picked?.kind === "document" && picked.id === document.id}
                onClick={() => onPick({ kind: "document", id: document.id })}
                downloadVersionId={document.current_version?.id}
              />
            ))}
          </Group>
        )}
        <Group title="Comunicaciones" count={data.messages.length}>
          {data.messages.length === 0 && <Empty>Sin avisos de Costasur en este expediente.</Empty>}
          {data.messages.map((message) => (
            <Row
              key={message.id}
              icon={messageView(message).icon}
              title={messageText(message)}
              meta={`${messageView(message).label} · ${shortDate(message.created_at)}`}
              unread={!message.read_at}
              selected={picked?.kind === "message" && picked.id === message.id}
              onClick={() => onPick({ kind: "message", id: message.id })}
            />
          ))}
        </Group>
        {next.length > 0 && (
          <Group title="Se emitirán más adelante" count={next.length} open={false}>
            {next.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2.5 rounded-control border border-dashed border-line-strong px-2 py-1.5"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center text-subtle">
                  <Icon name="schedule" size={16} />
                </span>
                <span className="min-w-0">
                  <span className="block text-label text-ink">{item.title}</span>
                  <span className="block truncate text-caption text-muted">{item.hint}</span>
                </span>
              </div>
            ))}
          </Group>
        )}
      </div>
    </div>
  );
}

/** Quién lo emitió o presentó, cuándo y, si tiene varias, la versión vigente. */
function documentMeta(document: CostasurDocument): string {
  const version = document.current_version?.version_number ?? 1;
  return `${document.issuer} · ${shortDate(document.created_at)}${version > 1 ? ` · v${version}` : ""}`;
}

function Group({
  title,
  count,
  open = true,
  children,
}: {
  title: string;
  count: number;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open} className="group">
      <summary className="grid cursor-pointer list-none grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 rounded-control px-2 py-1.5 transition-colors hover:bg-canvas-sunken">
        <Icon
          name="chevron_right"
          size={16}
          className="text-subtle transition-transform group-open:rotate-90"
        />
        <span className="text-label font-semibold text-ink">{title}</span>
        <span className="text-caption text-muted tabular-nums">{count}</span>
      </summary>
      <div className="mt-1 mb-2 ml-3.5 space-y-0.5 border-l border-line pl-2.5">{children}</div>
    </details>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="px-2 py-1 text-caption text-muted">{children}</p>;
}

function Row({
  icon,
  title,
  meta,
  selected,
  unread = false,
  onClick,
  downloadVersionId,
}: {
  icon: string;
  title: string;
  meta: string;
  selected: boolean;
  unread?: boolean;
  onClick: () => void;
  downloadVersionId?: string;
}) {
  return (
    <div
      className={cn(
        "group relative flex items-center gap-1.5 rounded-control px-2 py-1.5 transition-[background-color,box-shadow]",
        selected
          ? "bg-surface shadow-e1 before:absolute before:top-2 before:bottom-2 before:-left-2.5 before:w-0.5 before:rounded-full before:bg-accent"
          : "hover:bg-canvas-sunken",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <span
          aria-hidden
          className={cn(
            "grid h-7 w-7 shrink-0 place-items-center rounded-control",
            selected ? "bg-accent-soft text-accent-strong" : "bg-canvas-sunken text-muted",
          )}
        >
          <Icon name={icon} size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="line-clamp-2 text-label leading-snug break-words text-ink">
              {title}
            </span>
            {unread && (
              <span aria-label="Sin leer" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            )}
          </span>
          <span className="block truncate text-caption text-muted">{meta}</span>
        </span>
      </button>
      {downloadVersionId && (
        <a
          href={versionDownloadUrl(downloadVersionId)}
          download
          aria-label={`Descargar ${title}`}
          data-tip="Descargar"
          className={cn(
            "grid h-7 w-7 shrink-0 place-items-center rounded-control text-muted transition-[opacity,color] hover:bg-canvas-sunken hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100",
            selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
          )}
        >
          <Icon name="download" size={16} />
        </a>
      )}
    </div>
  );
}
