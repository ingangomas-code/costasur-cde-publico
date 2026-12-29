import type { EnforcementAction, EnforcementType } from "@cde/shared";
import { useState } from "react";
import {
  useCreateEnforcement,
  useEnforcementActions,
  useProjectMembers,
  useSetEnforcementStatus,
} from "../../../features/calendar/api";
import {
  canManageEnforcement,
  ENFORCEMENT_STATUS,
  ENFORCEMENT_TYPE_LABELS,
} from "../../../features/calendar/labels";
import { formatDateTime } from "../../../features/governance/labels";
import { errorMessage } from "../../../lib/api";
import { useSession } from "../../../lib/session";
import {
  Button,
  ErrorState,
  FormField,
  Input,
  Select,
  SkeletonText,
  StatusBadge,
  Textarea,
  useToast,
} from "../../../ui";

interface EnforcementPanelProps {
  projectId: string;
  /** Actividad a la que se vincula una amonestación nueva (visita, inspección…). */
  activityId?: string;
}

/**
 * Amonestaciones del expediente (sin importes: nada financiero). Las emite y resuelve Control de
 * Obras; Gobernanza y Administración las consultan; responde el destinatario.
 */
export function EnforcementPanel({ projectId, activityId }: EnforcementPanelProps) {
  const { roleKeys, profile } = useSession();
  const manage = canManageEnforcement(roleKeys);
  const actions = useEnforcementActions(projectId);
  const [creating, setCreating] = useState(false);
  const list = actions.data ?? [];

  return (
    <section className="rounded-panel border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Amonestaciones del expediente</h3>
        {manage && !creating && (
          <Button size="sm" variant="secondary" icon="gavel" onClick={() => setCreating(true)}>
            Nueva amonestación
          </Button>
        )}
      </div>
      {creating && (
        <EnforcementForm
          projectId={projectId}
          activityId={activityId}
          onDone={() => setCreating(false)}
        />
      )}
      {actions.isLoading && <SkeletonText className="mt-3" />}
      {actions.error ? <ErrorState error={actions.error} compact /> : null}
      {actions.isSuccess && !list.length && (
        <p className="mt-2 text-sm text-muted">Sin amonestaciones registradas.</p>
      )}
      <ul className="mt-3 space-y-2">
        {list.map((action) => (
          <EnforcementItem
            key={action.id}
            action={action}
            projectId={projectId}
            manage={manage}
            isRecipient={action.recipient_id === profile?.id}
          />
        ))}
      </ul>
    </section>
  );
}

function EnforcementItem({
  action,
  projectId,
  manage,
  isRecipient,
}: {
  action: EnforcementAction;
  projectId: string;
  manage: boolean;
  isRecipient: boolean;
}) {
  const setStatus = useSetEnforcementStatus(projectId);
  const toast = useToast();
  const [note, setNote] = useState("");
  const status = ENFORCEMENT_STATUS[action.status];
  const open = action.status === "issued" || action.status === "responded";

  const go = (next: "issued" | "responded" | "resolved" | "cancelled", title: string) =>
    setStatus.mutate(
      { id: action.id, status: next, note },
      {
        onSuccess: () => {
          setNote("");
          toast.show({ tone: "success", title });
        },
        onError: (reason) =>
          toast.show({
            tone: "error",
            title: "La base de datos rechazó el cambio",
            description: errorMessage(reason),
          }),
      },
    );

  const needsNote = (manage && open) || (isRecipient && action.status === "issued");

  return (
    <li className="rounded-xl bg-canvas-sunken p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-caption text-muted">
            {ENFORCEMENT_TYPE_LABELS[action.action_type]} ·{" "}
            {action.recipient_name ?? "Destinatario"}
          </p>
          <p className="mt-0.5 font-medium text-ink">{action.title}</p>
          <p className="mt-1 text-sm text-ink-soft">{action.description}</p>
          {action.response && (
            <p className="mt-1 text-sm text-muted">Respuesta: {action.response}</p>
          )}
          {action.resolution && (
            <p className="mt-1 text-sm text-muted">Resolución: {action.resolution}</p>
          )}
          <p className="mt-1 text-caption text-muted">
            Creada {formatDateTime(action.created_at)}
            {action.due_at ? ` · Plazo ${formatDateTime(action.due_at)}` : ""}
          </p>
        </div>
        <StatusBadge size="sm" tone={status.tone} label={status.label} />
      </div>
      {needsNote && (
        <FormField
          label={isRecipient && !manage ? "Tu respuesta" : "Nota o resolución"}
          className="mt-3"
        >
          <Textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} />
        </FormField>
      )}
      <div className="mt-2 flex flex-wrap justify-end gap-2 empty:hidden">
        {manage && action.status === "draft" && (
          <Button size="sm" onClick={() => go("issued", "Amonestación emitida")}>
            Emitir
          </Button>
        )}
        {isRecipient && action.status === "issued" && (
          <Button
            size="sm"
            disabled={!note.trim()}
            onClick={() => go("responded", "Respuesta enviada")}
          >
            Responder
          </Button>
        )}
        {manage && open && (
          <Button
            size="sm"
            disabled={!note.trim()}
            onClick={() => go("resolved", "Amonestación resuelta")}
          >
            Resolver
          </Button>
        )}
        {manage && (action.status === "draft" || open) && (
          <Button size="sm" variant="ghost" onClick={() => go("cancelled", "Amonestación anulada")}>
            Anular
          </Button>
        )}
      </div>
    </li>
  );
}

function EnforcementForm({
  projectId,
  activityId,
  onDone,
}: {
  projectId: string;
  activityId?: string;
  onDone: () => void;
}) {
  const members = useProjectMembers(projectId);
  const create = useCreateEnforcement(projectId);
  const toast = useToast();
  const [type, setType] = useState<EnforcementType>("amonestacion");
  const [recipientId, setRecipientId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  // La BD solo admite como destinatario al arquitecto o al contratista activo del expediente.
  const recipients = (members.data ?? []).filter(
    (member) =>
      member.status === "active" &&
      (member.membership_role === "arquitecto" || member.membership_role === "contratista"),
  );

  const submit = () => {
    setError(null);
    create.mutate(
      {
        actionType: type,
        recipientId,
        title: title.trim(),
        description: description.trim(),
        activityId: activityId ?? null,
      },
      {
        onSuccess: () => {
          toast.show({
            tone: "success",
            title: "Amonestación creada en borrador",
            description: "Emítela para notificar al destinatario.",
          });
          onDone();
        },
        onError: (reason) => setError(errorMessage(reason)),
      },
    );
  };

  return (
    <div className="mt-3 grid gap-3 rounded-xl bg-canvas-sunken p-3 sm:grid-cols-2">
      <FormField label="Tipo">
        <Select
          value={type}
          onChange={(event) => setType(event.target.value as EnforcementType)}
          options={(Object.keys(ENFORCEMENT_TYPE_LABELS) as EnforcementType[]).map((key) => ({
            value: key,
            label: ENFORCEMENT_TYPE_LABELS[key],
          }))}
        />
      </FormField>
      <FormField label="Destinatario" required hint="Arquitecto o contratista del expediente.">
        <Select
          value={recipientId}
          onChange={(event) => setRecipientId(event.target.value)}
          placeholder={recipients.length ? "Seleccionar" : "Sin destinatarios posibles"}
          options={recipients.map((member) => ({
            value: member.user_id,
            label: member.display_name ?? member.email ?? "Miembro",
          }))}
        />
      </FormField>
      <FormField label="Título" required className="sm:col-span-2">
        <Input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
      </FormField>
      <FormField label="Descripción" required className="sm:col-span-2">
        <Textarea
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </FormField>
      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <Button
          size="sm"
          loading={create.isPending}
          disabled={!recipientId || title.trim().length < 3 || !description.trim()}
          onClick={submit}
        >
          Guardar borrador
        </Button>
      </div>
    </div>
  );
}
