import type { DocumentSlot, SlotDocument } from "@cde/shared";
import { useRef, useState, type DragEvent } from "react";
import { errorMessage } from "../../lib/api";
import { cn, formatOf, Icon, StatusBadge, FormatIcon as UiFormatIcon, useToast } from "../../ui";
import { versionDownloadUrl } from "../documents/api";
import { useUploadToSlot } from "./api";
import { acceptOf, emptyHint, FORMAT_ICON, FORMAT_LABEL, STATUS_VIEW } from "./logic";

interface SlotCardProps {
  projectId: string;
  slot: DocumentSlot;
  /** Nombre de la hoja («Estructural», «Planta 1er nivel»…). */
  sheetLabel: string;
  selectedDocumentId: string | null;
  /** Hay una modificación abierta: un plano aprobado admite versión nueva. */
  modifying?: boolean;
  /** Abre en el visor un documento, o el espacio vacío (documentId = null). */
  onSelect: (slot: DocumentSlot, documentId: string | null) => void;
}

/**
 * Un espacio de la columna izquierda: lleno (abre el plano en el visor), vacío (tarjeta punteada
 * con su botón de carga; admite arrastrar el archivo) o «no aplica».
 */
export function SlotCard({
  projectId,
  slot,
  sheetLabel,
  selectedDocumentId,
  modifying = false,
  onSelect,
}: SlotCardProps) {
  const name = `${FORMAT_LABEL[slot.format]} ${sheetLabel}`;

  if (slot.status === "no_aplica") {
    return (
      <div className="flex items-center gap-2 rounded-lg px-1.5 py-1.5">
        <FormatIcon slot={slot} muted />
        <span className="min-w-0">
          <span className="block text-label leading-snug break-words text-muted line-clamp-2 line-through decoration-line-strong">
            {name}
          </span>
          <span className="block truncate text-caption text-muted">
            No aplica: {slot.waiver?.reason}
          </span>
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-0.5">
      {slot.documents.map((document) => (
        <FilledRow
          key={document.id}
          projectId={projectId}
          slot={slot}
          name={slot.multiple ? document.filename : name}
          document={document}
          modifying={modifying}
          selected={selectedDocumentId === document.id}
          onSelect={() => onSelect(slot, document.id)}
        />
      ))}
      {(slot.documents.length === 0 || slot.multiple) && (
        <EmptyRow
          projectId={projectId}
          slot={slot}
          name={slot.multiple && slot.documents.length > 0 ? "Cargar otro" : name}
          onSelect={() => onSelect(slot, null)}
          onUploaded={(id) => onSelect(slot, id)}
        />
      )}
    </div>
  );
}

/** Icono de línea del formato (PDF, DWG, imagen, IFC); decorativo: el nombre ya lo dice. */
function FormatIcon({ slot, muted = false }: { slot: DocumentSlot; muted?: boolean }) {
  const format = formatOf(slot.format);
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-7 w-7 shrink-0 place-items-center",
        muted ? "text-subtle" : "text-muted",
      )}
    >
      {format ? (
        <UiFormatIcon format={format} showLabel={false} size={20} />
      ) : (
        <Icon name={FORMAT_ICON[slot.format]} size={20} />
      )}
    </span>
  );
}

function FilledRow({
  projectId,
  slot,
  name,
  document,
  modifying,
  selected,
  onSelect,
}: {
  projectId: string;
  slot: DocumentSlot;
  name: string;
  document: SlotDocument;
  modifying: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const status = STATUS_VIEW[slot.status];
  const upload = useSlotUpload(projectId, slot, () => onSelect());
  const canVersion = slot.can_upload && !slot.multiple && (slot.status !== "aprobado" || modifying);
  return (
    <div
      className={cn(
        "group relative flex items-center gap-1 rounded-lg px-1.5 py-1.5 transition-colors",
        selected ? "bg-accent-soft" : "hover:bg-canvas-sunken",
        upload.over && "bg-accent-soft",
      )}
      {...upload.dropProps}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <FormatIcon slot={slot} />
        <span className="min-w-0 flex-1">
          <span className="block text-label leading-snug break-words text-ink line-clamp-2">
            {name}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3">
            <StatusBadge size="sm" tone={status.tone} label={status.label} />
            <span className="text-caption text-muted tabular-nums">v{document.version_number}</span>
            {document.open_annotations > 0 && (
              <span className="inline-flex items-center gap-1 text-caption text-muted">
                <Icon name="chat_bubble" size={13} />
                {document.open_annotations}
              </span>
            )}
          </span>
          {upload.progress !== null && <UploadBar fraction={upload.progress} />}
        </span>
      </button>
      {/* Descarga sobre la propia fila: aparece al pasar el puntero (o elegida). */}
      <a
        href={versionDownloadUrl(document.version_id)}
        download
        aria-label={`Descargar ${name}`}
        data-tip="Descargar"
        className={cn(
          "grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-[opacity,color,background-color] hover:bg-surface hover:text-ink focus-visible:opacity-100 pointer-coarse:opacity-100",
          selected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        )}
      >
        <Icon name="download" size={18} />
      </a>
      {canVersion && (
        <button
          type="button"
          onClick={upload.pick}
          disabled={upload.busy}
          aria-label={`Cargar una versión nueva de ${name}`}
          data-tip="Cargar una versión nueva"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-40"
        >
          <Icon name="upload" size={18} />
        </button>
      )}
      {upload.input}
    </div>
  );
}

function EmptyRow({
  projectId,
  slot,
  name,
  onSelect,
  onUploaded,
}: {
  projectId: string;
  slot: DocumentSlot;
  name: string;
  onSelect: () => void;
  onUploaded: (documentId: string) => void;
}) {
  const upload = useSlotUpload(projectId, slot, onUploaded);
  const required = slot.rule === "obligatorio" && slot.status === "falta";
  const hint = slot.can_upload ? emptyHint(slot) : STATUS_VIEW[slot.status].label;
  return (
    <div {...(slot.can_upload ? upload.dropProps : {})}>
      <button
        type="button"
        onClick={slot.can_upload ? upload.pick : onSelect}
        disabled={upload.busy}
        aria-label={slot.can_upload ? `Cargar ${name}` : name}
        className={cn(
          "group flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left outline-offset-[-1px] transition-colors",
          upload.over
            ? "bg-accent-soft outline-1 outline-accent"
            : slot.can_upload
              ? "outline-1 outline-line-strong outline-dashed hover:bg-accent-soft hover:outline-accent"
              : "cursor-default",
          required && slot.can_upload && !upload.over && "outline-danger-mid/50",
        )}
      >
        <FormatIcon slot={slot} muted />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "line-clamp-2 block text-label leading-snug break-words",
              slot.can_upload ? "text-ink" : "font-normal text-muted",
            )}
          >
            {name}
          </span>
          <span className="block truncate text-caption text-muted">
            {upload.progress !== null ? `Subiendo… ${Math.round(upload.progress * 100)} %` : hint}
          </span>
          {upload.progress !== null && <UploadBar fraction={upload.progress} />}
        </span>
        {slot.can_upload && (
          <Icon
            name="upload"
            size={18}
            className="text-subtle transition-colors group-hover:text-accent"
          />
        )}
      </button>
      {upload.input}
    </div>
  );
}

function UploadBar({ fraction }: { fraction: number }) {
  return (
    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-line">
      <span
        className="block h-full bg-accent-mid transition-[width]"
        style={{ width: `${fraction * 100}%` }}
      />
    </span>
  );
}

/** Selector de archivo, arrastre y progreso de la carga en un espacio (también la tira de versiones). */
export function useSlotUpload(
  projectId: string,
  slot: DocumentSlot,
  onUploaded: (documentId: string) => void,
) {
  const toast = useToast();
  const mutation = useUploadToSlot(projectId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [over, setOver] = useState(false);

  function send(file: File | undefined) {
    if (!file) return;
    setProgress(0);
    mutation
      .mutateAsync({
        slotKey: slot.key,
        instanceId: slot.instance_id,
        file,
        onProgress: (p) => setProgress(p.fraction),
      })
      .then(
        (result) => {
          toast.show({ tone: "success", title: "Archivo cargado", description: file.name });
          onUploaded(result.document.id);
        },
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No se pudo cargar",
            description: errorMessage(error),
          }),
      )
      .finally(() => setProgress(null));
  }

  const stop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  return {
    busy: mutation.isPending,
    progress,
    over,
    pick: () => inputRef.current?.click(),
    dropProps: {
      onDragEnter: (event: DragEvent) => {
        stop(event);
        setOver(true);
      },
      onDragOver: stop,
      onDragLeave: (event: DragEvent) => {
        stop(event);
        setOver(false);
      },
      onDrop: (event: DragEvent) => {
        stop(event);
        setOver(false);
        if (slot.can_upload) send(event.dataTransfer.files[0]);
      },
    },
    input: (
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={acceptOf(slot)}
        onChange={(event) => {
          send(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    ),
  };
}
