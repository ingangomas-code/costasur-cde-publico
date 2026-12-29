import type { DocumentSlot, ProjectSlots, SlotStageInfo } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, cn, Icon, Input, Modal, ProgressRing, useToast } from "../../ui";
import { useAddLevel, useRemoveLevel, useRevokeWaiver, useWaiveSlot } from "./api";
import {
  chooseStage,
  groupsOf,
  isModifyingPhase,
  STAGE_LABELS,
  type SlotGroupView,
  type SlotSheet,
} from "./logic";
import { SlotCard } from "./SlotCard";

interface SlotSidebarProps {
  projectId: string;
  data: ProjectSlots;
  selectedDocumentId: string | null;
  onSelect: (slot: DocumentSlot, documentId: string | null) => void;
}

type Dialog =
  | { kind: "waive"; sheet: SlotSheet }
  | { kind: "revoke"; sheet: SlotSheet }
  | { kind: "level"; stage: SlotStageInfo }
  | null;

/**
 * Columna izquierda del visor: los espacios de la etapa en curso agrupados en acordeones
 * (Documentos principales, Planos arquitectónicos, Planos de ingenierías, Archivos adicionales),
 * qué falta para aprobar y, plegada al final, la etapa anterior en solo lectura.
 */
export function SlotSidebar({ projectId, data, selectedDocumentId, onSelect }: SlotSidebarProps) {
  const { current, previous } = chooseStage(data.stages);
  const [dialog, setDialog] = useState<Dialog>(null);
  if (!current) return null;
  const groups = groupsOf(data.slots, current.stage);
  const need = groups.reduce((sum, group) => sum + group.need, 0);
  const done = groups.reduce((sum, group) => sum + group.done, 0);
  // Con la obra autorizada, una etapa de planos en curso es una modificación abierta: los
  // planos aprobados admiten versión nueva (la base de datos la vincula a la modificación).
  const modifying = isModifyingPhase(data.phase);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 px-5 pt-4 pb-3">
        {need > 0 && (
          <ProgressRing
            value={(done / need) * 100}
            label={`${STAGE_LABELS[current.stage]}: ${done} de ${need}`}
          />
        )}
        <div className="min-w-0">
          <p className="truncate text-heading text-ink">
            {STAGE_LABELS[current.stage]}
            {current.state === "cerrada" && " · cerrada"}
            {current.state === "futura" && " · todavía no empieza"}
          </p>
          {need > 0 && (
            <p className="text-caption text-muted tabular-nums">
              {done} de {need}
            </p>
          )}
        </div>
      </div>
      {current.state === "actual" && <MissingBox missing={data.missing} />}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 pb-6">
        {groups.map((group) => (
          <GroupAccordion
            key={group.group}
            projectId={projectId}
            group={group}
            stage={current}
            defaultOpen={group.group !== "adicionales"}
            modifying={modifying}
            selectedDocumentId={selectedDocumentId}
            onSelect={onSelect}
            onDialog={setDialog}
          />
        ))}
        {previous.map((stage) => (
          <PreviousStage
            key={stage.stage}
            projectId={projectId}
            data={data}
            stage={stage}
            selectedDocumentId={selectedDocumentId}
            onSelect={onSelect}
          />
        ))}
        {data.unassigned.length > 0 && (
          <p className="px-2 pt-1 text-caption text-muted">
            {data.unassigned.length === 1
              ? "Hay 1 documento"
              : `Hay ${data.unassigned.length} documentos`}{" "}
            cargado{data.unassigned.length === 1 ? "" : "s"} antes sin espacio (por ejemplo, el
            anteproyecto completo); siguen en el historial del expediente.
          </p>
        )}
      </div>
      <SheetDialogs projectId={projectId} dialog={dialog} onClose={() => setDialog(null)} />
    </div>
  );
}

function MissingBox({ missing }: { missing: string[] }) {
  if (missing.length === 0) {
    return (
      <div className="mx-3 mb-3 flex items-center gap-2.5 rounded-panel bg-accent-soft px-3.5 py-2.5 text-label text-accent-strong">
        <Icon name="task_alt" size={18} />
        Todo cargado: queda la revisión
      </div>
    );
  }
  return (
    <details className="mx-3 mb-3 rounded-panel bg-warning-soft px-3.5 py-2.5 text-caption text-warning">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-label">
        <Icon name="info" size={18} />
        Para aprobar faltan {missing.length}
        <Icon name="expand_more" size={16} className="ml-auto" />
      </summary>
      <ul className="mt-2 list-disc space-y-0.5 pl-5">
        {missing.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="mt-2">Puedes cargar en cualquier orden.</p>
    </details>
  );
}

function GroupAccordion({
  projectId,
  group,
  stage,
  defaultOpen,
  modifying,
  selectedDocumentId,
  onSelect,
  onDialog,
}: {
  projectId: string;
  group: SlotGroupView;
  stage: SlotStageInfo;
  defaultOpen: boolean;
  modifying: boolean;
  selectedDocumentId: string | null;
  onSelect: SlotSidebarProps["onSelect"];
  onDialog: (dialog: Dialog) => void;
}) {
  const full = group.need > 0 && group.done === group.need;
  return (
    <details open={defaultOpen} className="group">
      <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_18px] items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-canvas-sunken">
        <span className="min-w-0">
          <span className="block text-label text-ink">{group.label}</span>
          <span className="block truncate text-caption text-muted">{group.subtitle}</span>
        </span>
        <span
          className={cn(
            "text-caption font-medium tabular-nums",
            full ? "text-accent-strong" : "text-muted",
          )}
        >
          {group.need > 0 ? `${group.done}/${group.need}` : "Opcional"}
        </span>
        <Icon
          name="expand_more"
          size={18}
          className="text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="mt-1 mb-3 space-y-3">
        {group.sheets.map((sheet) => (
          <SheetBlock
            key={sheet.id}
            projectId={projectId}
            sheet={sheet}
            stage={stage}
            modifying={modifying}
            selectedDocumentId={selectedDocumentId}
            onSelect={onSelect}
            onDialog={onDialog}
          />
        ))}
        {group.group === "arquitectonicos" && stage.can_add_level && (
          <button
            type="button"
            onClick={() => onDialog({ kind: "level", stage })}
            className="flex h-9 w-full items-center gap-2 rounded-full px-2.5 text-label font-normal text-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
          >
            <Icon name="add" size={18} />
            Añadir otro nivel
          </button>
        )}
      </div>
    </details>
  );
}

function SheetBlock({
  projectId,
  sheet,
  stage,
  modifying,
  selectedDocumentId,
  onSelect,
  onDialog,
}: {
  projectId: string;
  sheet: SlotSheet;
  stage: SlotStageInfo;
  modifying: boolean;
  selectedDocumentId: string | null;
  onSelect: SlotSidebarProps["onSelect"];
  onDialog: (dialog: Dialog) => void;
}) {
  const removeLevel = useRemoveLevel(projectId);
  const toast = useToast();
  const empty = sheet.slots.every((slot) => slot.documents.length === 0);
  return (
    <div>
      <div className="mb-0.5 flex items-center justify-between gap-2 px-2.5">
        <span className="min-w-0 truncate text-caption text-muted">{sheet.label}</span>
        <span className="flex shrink-0 items-center gap-2">
          {sheet.waiver ? (
            <>
              <span className="text-caption text-muted">No aplica</span>
              {stage.can_revoke_waiver && (
                <SheetAction
                  icon="undo"
                  label="Deshacer «no aplica»"
                  onClick={() => onDialog({ kind: "revoke", sheet })}
                />
              )}
            </>
          ) : sheet.rule === "obligatorio" ? (
            <span className={cn("text-caption", empty ? "text-danger" : "text-muted")}>
              Obligatorio
            </span>
          ) : sheet.rule === "condicional" ? (
            stage.can_waive && empty ? (
              <>
                <span className="text-caption text-warning">Si aplica</span>
                <SheetAction
                  icon="block"
                  label="Marcar «no aplica»"
                  onClick={() => onDialog({ kind: "waive", sheet })}
                />
              </>
            ) : (
              <span className="text-caption text-warning">Si aplica</span>
            )
          ) : (
            <span className="text-caption text-muted">Opcional</span>
          )}
          {sheet.repeatable && sheet.instanceId && empty && stage.can_add_level && (
            <SheetAction
              icon="close"
              label={`Quitar ${sheet.label}`}
              onClick={() =>
                removeLevel.mutateAsync(sheet.instanceId!).catch((error: unknown) =>
                  toast.show({
                    tone: "error",
                    title: "No se pudo quitar",
                    description: errorMessage(error),
                  }),
                )
              }
            />
          )}
        </span>
      </div>
      <div className="space-y-0.5">
        {sheet.slots.map((slot) => (
          <SlotCard
            key={`${slot.key}|${slot.instance_id ?? ""}`}
            projectId={projectId}
            slot={slot}
            sheetLabel={sheet.label}
            modifying={modifying}
            selectedDocumentId={selectedDocumentId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  );
}

function PreviousStage({
  projectId,
  data,
  stage,
  selectedDocumentId,
  onSelect,
}: {
  projectId: string;
  data: ProjectSlots;
  stage: SlotStageInfo;
  selectedDocumentId: string | null;
  onSelect: SlotSidebarProps["onSelect"];
}) {
  const sheets = groupsOf(data.slots, stage.stage)
    .flatMap((group) => group.sheets)
    .filter((sheet) => sheet.slots.some((slot) => slot.documents.length > 0));
  return (
    <details className="group">
      <summary className="grid cursor-pointer list-none grid-cols-[18px_minmax(0,1fr)] items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-canvas-sunken">
        <Icon name="lock" size={18} className="text-subtle" />
        <span className="min-w-0">
          <span className="block text-label text-ink">{STAGE_LABELS[stage.stage]} cerrado</span>
          <span className="block truncate text-caption text-muted">Solo lectura</span>
        </span>
      </summary>
      <div className="mt-1 mb-3 space-y-2">
        {sheets.length === 0 && (
          <p className="px-2 text-caption text-muted">Sin documentos en espacios de esta etapa.</p>
        )}
        {sheets.map((sheet) => (
          <div key={sheet.id} className="space-y-0.5">
            {sheet.slots
              .filter((slot) => slot.documents.length > 0)
              .map((slot) => (
                <SlotCard
                  key={`${slot.key}|${slot.instance_id ?? ""}`}
                  projectId={projectId}
                  slot={slot}
                  sheetLabel={sheet.label}
                  selectedDocumentId={selectedDocumentId}
                  onSelect={onSelect}
                />
              ))}
          </div>
        ))}
      </div>
    </details>
  );
}

/** Acción de la hoja, solo con icono: el nombre aparece al pasar el puntero. */
function SheetAction({
  icon,
  label,
  onClick,
}: {
  icon: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-tip={label}
      className="-my-1 grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-canvas-sunken hover:text-ink pointer-coarse:h-8 pointer-coarse:w-8"
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

/** Diálogos cortos: «no aplica» con motivo, deshacerlo y nombre del nivel añadido. */
function SheetDialogs({
  projectId,
  dialog,
  onClose,
}: {
  projectId: string;
  dialog: Dialog;
  onClose: () => void;
}) {
  const toast = useToast();
  const waive = useWaiveSlot(projectId);
  const revoke = useRevokeWaiver(projectId);
  const addLevel = useAddLevel(projectId);
  const [value, setValue] = useState("");
  const busy = waive.isPending || revoke.isPending || addLevel.isPending;

  const text =
    dialog?.kind === "waive"
      ? {
          title: `«${dialog.sheet.label}» no aplica`,
          description:
            "Queda registrado quién lo marcó y cuándo. Arquitectura puede deshacerlo en la revisión.",
          label: "Motivo",
          placeholder: "Por ejemplo: la villa no tiene sótano",
          action: "Marcar «no aplica»",
        }
      : dialog?.kind === "revoke"
        ? {
            title: `«${dialog.sheet.label}» sí aplica`,
            description: "El espacio vuelve a pedirse para aprobar.",
            label: "Motivo (Arquitectura debe indicarlo)",
            placeholder: "Por qué sí aplica",
            action: "Deshacer «no aplica»",
          }
        : {
            title: "Añadir otro nivel",
            description: "Se crea el espacio con su PDF y su DWG, obligatorios para aprobar.",
            label: "Nombre del nivel",
            placeholder: "Por ejemplo: 3er nivel, Azotea, Mezzanine",
            action: "Añadir nivel",
          };

  function close() {
    setValue("");
    onClose();
  }

  async function submit() {
    if (!dialog) return;
    try {
      if (dialog.kind === "waive") {
        await waive.mutateAsync({
          stage: dialog.sheet.stage,
          sheet: dialog.sheet.sheetKey,
          reason: value,
        });
      } else if (dialog.kind === "revoke") {
        await revoke.mutateAsync({
          stage: dialog.sheet.stage,
          sheet: dialog.sheet.sheetKey,
          reason: value,
        });
      } else {
        await addLevel.mutateAsync({ stage: dialog.stage.stage, label: value });
      }
      close();
    } catch (error) {
      toast.show({ tone: "error", title: "No fue posible", description: errorMessage(error) });
    }
  }

  return (
    <Modal
      open={dialog !== null}
      onClose={close}
      title={text.title}
      description={text.description}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button
            onClick={() => void submit()}
            disabled={busy || (dialog?.kind !== "revoke" && value.trim().length < 1)}
          >
            {text.action}
          </Button>
        </div>
      }
    >
      <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-soft">
        {text.label}
        <Input
          value={value}
          maxLength={dialog?.kind === "level" ? 60 : 500}
          placeholder={text.placeholder}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit();
          }}
        />
      </label>
    </Modal>
  );
}
