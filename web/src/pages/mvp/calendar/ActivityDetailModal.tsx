import type { CalendarActivity, CalendarParticipant } from "@cde/shared";
import { useState } from "react";
import {
  useAddParticipant,
  useCalendarActivity,
  useProjectMembers,
  useRescheduleActivity,
  useRespondActivity,
  useSetActivityStatus,
  type SlotQuery,
} from "../../../features/calendar/api";
import {
  dateKey,
  durationMinutes,
  formatRange,
  localTime,
  zonedIso,
} from "../../../features/calendar/grid";
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE_LABELS,
  canSeeEnforcement,
  DURATION_OPTIONS,
  PARTICIPANT_ROLE_LABELS,
  RESPONSE_STATUS,
  VISIBILITY_LABELS,
} from "../../../features/calendar/labels";
import { ApiError, errorMessage } from "../../../lib/api";
import { useSession } from "../../../lib/session";
import {
  Button,
  ErrorState,
  FormField,
  Icon,
  Input,
  Modal,
  Select,
  SkeletonText,
  StatusBadge,
  useToast,
} from "../../../ui";
import { EnforcementPanel } from "./EnforcementPanel";
import { SlotSuggestions } from "./SlotSuggestions";

interface ActivityDetailModalProps {
  activity: CalendarActivity | null;
  /** Puede programar (personal de departamentos o Administración). */
  canManage: boolean;
  onClose: () => void;
}

type Status = "scheduled" | "in_progress" | "completed" | "cancelled";

/** Detalle de una actividad (ActivityDetail del MVP) con todas sus acciones reales. */
export function ActivityDetailModal({ activity, canManage, onClose }: ActivityDetailModalProps) {
  return (
    <Modal
      open={Boolean(activity)}
      onClose={onClose}
      size="lg"
      title={activity?.title ?? ""}
      description={activity ? ACTIVITY_TYPE_LABELS[activity.activity_type] : undefined}
    >
      {activity && <DetailBody key={activity.id} base={activity} canManage={canManage} />}
    </Modal>
  );
}

function DetailBody({ base, canManage }: { base: CalendarActivity; canManage: boolean }) {
  const { profile, roleKeys } = useSession();
  const toast = useToast();
  const detail = useCalendarActivity(base.id);
  const activity = detail.data?.activity ?? base;
  const participants = detail.data?.participants ?? [];
  const setStatus = useSetActivityStatus();
  const [rescheduling, setRescheduling] = useState(false);

  const closed = activity.status === "completed" || activity.status === "cancelled";
  const mine = participants.find((participant) => participant.user_id === profile?.id);
  const status = ACTIVITY_STATUS[activity.status];

  const change = (next: Status, label: string) =>
    setStatus.mutate(
      { id: activity.id, status: next },
      {
        onSuccess: () => toast.show({ tone: "success", title: label }),
        onError: (reason) =>
          toast.show({
            tone: "error",
            title: "No se pudo cambiar el estado",
            description: errorMessage(reason),
          }),
      },
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={status.tone} label={status.label} />
        <span className="text-sm text-muted">{VISIBILITY_LABELS[activity.visibility]}</span>
      </div>

      <dl className="grid gap-4 sm:grid-cols-2">
        <Row
          icon="schedule"
          label="Horario"
          value={formatRange(activity.starts_at, activity.ends_at)}
        />
        <Row
          icon="folder_open"
          label="Expediente"
          value={
            activity.project_code
              ? `${activity.project_code} · ${activity.project_title ?? ""}`
              : "Actividad interna sin expediente"
          }
        />
        <Row
          icon="engineering"
          label="Responsable"
          value={activity.supervisor_name ?? "Sin responsable asignado"}
        />
        <Row icon="person" label="Organiza" value={activity.organizer_name ?? "—"} />
        <Row icon="corporate_fare" label="Departamento" value={activity.department_name ?? "—"} />
        <Row icon="location_on" label="Ubicación" value={activity.location ?? "—"} />
      </dl>
      {activity.description && <p className="text-sm text-ink-soft">{activity.description}</p>}

      {canManage && !closed && (
        <div className="flex flex-wrap gap-2">
          {activity.status !== "in_progress" && (
            <Button
              size="sm"
              variant="secondary"
              icon="play_arrow"
              loading={setStatus.isPending}
              onClick={() => change("in_progress", "Actividad iniciada")}
            >
              Iniciar
            </Button>
          )}
          <Button
            size="sm"
            icon="check"
            loading={setStatus.isPending}
            onClick={() => change("completed", "Actividad completada")}
          >
            Completar
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon="event_repeat"
            onClick={() => setRescheduling((value) => !value)}
          >
            Reprogramar
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="close"
            loading={setStatus.isPending}
            onClick={() => change("cancelled", "Actividad cancelada")}
          >
            Cancelar actividad
          </Button>
        </div>
      )}

      {rescheduling && <RescheduleForm activity={activity} onDone={() => setRescheduling(false)} />}

      <section>
        <h3 className="text-sm font-semibold text-ink">Participantes</h3>
        {detail.isLoading && <SkeletonText className="mt-2" />}
        {detail.error ? <ErrorState error={detail.error} compact /> : null}
        {detail.data && !participants.length && (
          <p className="mt-2 text-sm text-muted">Sin participantes.</p>
        )}
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line empty:hidden">
          {participants.map((participant) => (
            <ParticipantRow key={participant.id} participant={participant} />
          ))}
        </ul>
        {mine && !closed && <MyResponse activityId={activity.id} current={mine.response_status} />}
        {canManage && !closed && activity.project_id && (
          <AddParticipant
            activityId={activity.id}
            projectId={activity.project_id}
            existing={participants.map((participant) => participant.user_id)}
          />
        )}
      </section>

      {activity.project_id && canSeeEnforcement(roleKeys) && (
        <EnforcementPanel projectId={activity.project_id} activityId={activity.id} />
      )}
    </div>
  );
}

function Row({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex gap-3">
      <Icon name={icon} size={20} className="mt-0.5 text-accent" />
      <div className="min-w-0">
        <dt className="text-caption text-muted">{label}</dt>
        <dd className="mt-0.5 text-sm font-medium text-ink first-letter:uppercase">{value}</dd>
      </div>
    </div>
  );
}

function ParticipantRow({ participant }: { participant: CalendarParticipant }) {
  const response = RESPONSE_STATUS[participant.response_status];
  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-ink">
          {participant.display_name ?? "Participante"}
        </span>
        <span className="text-caption text-muted">
          {PARTICIPANT_ROLE_LABELS[participant.participant_role]}
        </span>
      </span>
      <StatusBadge size="sm" tone={response.tone} label={response.label} />
    </li>
  );
}

function MyResponse({ activityId, current }: { activityId: string; current: string }) {
  const respond = useRespondActivity();
  const toast = useToast();
  const answer = (response: "accepted" | "declined" | "tentative") =>
    respond.mutate(
      { activityId, response },
      {
        onSuccess: () =>
          toast.show({ tone: "success", title: `Respuesta: ${RESPONSE_STATUS[response].label}` }),
        onError: (reason) =>
          toast.show({
            tone: "error",
            title: "No se guardó la respuesta",
            description: errorMessage(reason),
          }),
      },
    );
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-canvas-sunken p-3">
      <span className="mr-auto text-sm text-ink-soft">Tu respuesta</span>
      {(["accepted", "tentative", "declined"] as const).map((response) => (
        <Button
          key={response}
          size="sm"
          variant={current === response ? "primary" : "secondary"}
          disabled={respond.isPending}
          onClick={() => answer(response)}
        >
          {RESPONSE_STATUS[response].label}
        </Button>
      ))}
    </div>
  );
}

function AddParticipant({
  activityId,
  projectId,
  existing,
}: {
  activityId: string;
  projectId: string;
  existing: string[];
}) {
  const members = useProjectMembers(projectId);
  const add = useAddParticipant();
  const toast = useToast();
  const [userId, setUserId] = useState("");
  const options = (members.data ?? [])
    .filter((member) => member.status === "active" && !existing.includes(member.user_id))
    .map((member) => ({
      value: member.user_id,
      label: member.display_name ?? member.email ?? "Miembro",
    }));
  if (!options.length) return null;

  return (
    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
      <FormField label="Invitar a un miembro del expediente" className="flex-1">
        <Select
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
          placeholder="Seleccionar"
          options={options}
        />
      </FormField>
      <Button
        icon="person_add"
        disabled={!userId}
        loading={add.isPending}
        onClick={() =>
          add.mutate(
            { activityId, userId },
            {
              onSuccess: () => {
                setUserId("");
                toast.show({ tone: "success", title: "Participante invitado" });
              },
              onError: (reason) =>
                toast.show({
                  tone: "error",
                  title: "No se pudo invitar",
                  description: errorMessage(reason),
                }),
            },
          )
        }
      >
        Invitar
      </Button>
    </div>
  );
}

function RescheduleForm({ activity, onDone }: { activity: CalendarActivity; onDone: () => void }) {
  const reschedule = useRescheduleActivity();
  const toast = useToast();
  const initial = durationMinutes(activity.starts_at, activity.ends_at);
  const [date, setDate] = useState(dateKey(activity.starts_at));
  const [time, setTime] = useState(localTime(activity.starts_at));
  const [minutes, setMinutes] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [slotQuery, setSlotQuery] = useState<SlotQuery | null>(null);
  const durations = DURATION_OPTIONS.some((option) => Number(option.value) === initial)
    ? DURATION_OPTIONS
    : [{ value: String(initial), label: `${initial} minutos` }, ...DURATION_OPTIONS];

  const recommend = () =>
    setSlotQuery({
      durationMinutes: Math.min(Math.max(minutes, 15), 600),
      startDate: date,
      projectId: activity.project_id ?? undefined,
      supervisorId: activity.supervisor_id ?? undefined,
      limit: 6,
    });

  const save = () => {
    setError(null);
    const startsAt = zonedIso(date, time);
    const endsAt = new Date(Date.parse(startsAt) + minutes * 60_000).toISOString();
    reschedule.mutate(
      { id: activity.id, startsAt, endsAt },
      {
        onSuccess: () => {
          toast.show({ tone: "success", title: "Actividad reprogramada" });
          onDone();
        },
        onError: (reason) => {
          setError(errorMessage(reason));
          if (reason instanceof ApiError && reason.status === 409) recommend();
        },
      },
    );
  };

  return (
    <div className="space-y-3 rounded-panel bg-canvas-sunken p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField label="Fecha">
          <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </FormField>
        <FormField label="Hora de inicio">
          <Input
            type="time"
            step={900}
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
        </FormField>
        <FormField label="Duración">
          <Select
            value={String(minutes)}
            onChange={(event) => setMinutes(Number(event.target.value))}
            options={durations}
          />
        </FormField>
      </div>
      <SlotSuggestions
        query={slotQuery}
        onPick={(startsAt) => {
          setDate(dateKey(startsAt));
          setTime(localTime(startsAt));
          setError(null);
        }}
      />
      {error && (
        <p role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" icon="schedule" onClick={recommend}>
          Huecos libres
        </Button>
        <Button size="sm" variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button size="sm" loading={reschedule.isPending} onClick={save}>
          Guardar nuevo horario
        </Button>
      </div>
    </div>
  );
}
