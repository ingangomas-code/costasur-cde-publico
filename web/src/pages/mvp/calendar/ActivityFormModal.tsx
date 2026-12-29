import {
  CALENDAR_ACTIVITY_TYPES,
  type CalendarActivity,
  type CalendarActivityType,
  type CalendarVisibility,
} from "@cde/shared";
import { useMemo, useState, type FormEvent } from "react";
import {
  useAddParticipant,
  useCalendarSupervisors,
  useCreateActivity,
  useProjectMembers,
  type SlotQuery,
} from "../../../features/calendar/api";
import { dateKey, localTime, zonedIso, type DayKey } from "../../../features/calendar/grid";
import {
  ACTIVITY_TYPE_LABELS,
  DURATION_OPTIONS,
  VISIBILITY_LABELS,
} from "../../../features/calendar/labels";
import { departmentLabel } from "../../../features/governance/departments";
import { MEMBERSHIP_ROLE_LABELS, roleLabel } from "../../../features/governance/labels";
import { useProjects } from "../../../features/projects/api";
import { ApiError, errorMessage } from "../../../lib/api";
import { useSession } from "../../../lib/session";
import { Button, FormField, Icon, Input, Modal, Select, Textarea, useToast } from "../../../ui";
import { SlotSuggestions } from "./SlotSuggestions";

export interface FormSeed {
  date: DayKey;
  time?: string;
}

interface ActivityFormModalProps {
  seed: FormSeed | null;
  onClose: () => void;
  onCreated: (activity: CalendarActivity) => void;
}

/** Nueva actividad (ActivityForm del MVP) con huecos libres y control de solapes en la BD. */
export function ActivityFormModal({ seed, onClose, onCreated }: ActivityFormModalProps) {
  return (
    <Modal
      open={Boolean(seed)}
      onClose={onClose}
      size="lg"
      title="Nueva actividad"
      description="El CDE evita solapamientos del supervisor y del expediente."
    >
      {seed && (
        <ActivityForm
          key={`${seed.date}-${seed.time ?? ""}`}
          seed={seed}
          onClose={onClose}
          onCreated={onCreated}
        />
      )}
    </Modal>
  );
}

interface FormState {
  activityType: CalendarActivityType;
  title: string;
  projectId: string;
  departmentId: string;
  supervisorId: string;
  date: DayKey;
  time: string;
  durationMinutes: number;
  location: string;
  description: string;
  visibility: CalendarVisibility;
  participantIds: string[];
}

function ActivityForm({
  seed,
  onClose,
  onCreated,
}: Required<ActivityFormModalProps> & { seed: FormSeed }) {
  const { profile, roles, hasRole } = useSession();
  const toast = useToast();
  const projects = useProjects();
  const supervisors = useCalendarSupervisors();
  const create = useCreateActivity();
  const addParticipant = useAddParticipant();
  const ownDepartment = roles.find((role) => role.is_active && role.department_id)?.department_id;

  const [form, setForm] = useState<FormState>({
    activityType: "visita",
    title: "",
    projectId: "",
    departmentId: ownDepartment ?? "",
    supervisorId: profile?.id ?? "",
    date: seed.date,
    time: seed.time ?? "09:00",
    durationMinutes: 60,
    location: "",
    description: "",
    visibility: "project_members",
    participantIds: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [slotQuery, setSlotQuery] = useState<SlotQuery | null>(null);
  const members = useProjectMembers(form.projectId || null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  // Departamentos: los propios (la BD solo deja programar en ellos); el Administrador, todos.
  const isAdmin = hasRole("admin_general");
  const departments = useMemo(() => {
    const found = new Map<string, string>();
    for (const role of roles) {
      if (role.is_active && role.department_id) {
        found.set(role.department_id, departmentLabel(role.department_slug));
      }
    }
    if (isAdmin) {
      for (const supervisor of supervisors.data ?? []) {
        if (supervisor.department_id && supervisor.department_name) {
          found.set(supervisor.department_id, supervisor.department_name);
        }
      }
    }
    return [...found.entries()].map(([value, label]) => ({ value, label }));
  }, [roles, supervisors.data, isAdmin]);

  // Responsable: personal del departamento elegido (o el Administrador General).
  const supervisorOptions = (supervisors.data ?? []).filter(
    (supervisor) =>
      !form.departmentId ||
      supervisor.role_key === "admin_general" ||
      supervisor.department_id === form.departmentId,
  );

  const recommend = () =>
    setSlotQuery({
      durationMinutes: form.durationMinutes,
      startDate: form.date,
      projectId: form.projectId || undefined,
      supervisorId: form.supervisorId || undefined,
      limit: 6,
    });

  const pickSlot = (startsAt: string) => {
    setForm((current) => ({ ...current, date: dateKey(startsAt), time: localTime(startsAt) }));
    setError(null);
  };

  const toggleParticipant = (userId: string) =>
    set(
      "participantIds",
      form.participantIds.includes(userId)
        ? form.participantIds.filter((id) => id !== userId)
        : [...form.participantIds, userId],
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (form.title.trim().length < 3) {
      setError("El título debe tener al menos 3 caracteres.");
      return;
    }
    const startsAt = zonedIso(form.date, form.time);
    const endsAt = new Date(Date.parse(startsAt) + form.durationMinutes * 60_000).toISOString();
    create.mutate(
      {
        activityType: form.activityType,
        title: form.title.trim(),
        startsAt,
        endsAt,
        projectId: form.projectId || null,
        departmentId: form.departmentId || null,
        supervisorId: form.supervisorId || null,
        location: form.location.trim() || null,
        description: form.description.trim() || null,
        visibility: form.projectId ? form.visibility : "participants",
      },
      {
        onSuccess: async ({ activity }) => {
          const failed: string[] = [];
          for (const userId of form.participantIds) {
            try {
              await addParticipant.mutateAsync({ activityId: activity.id, userId });
            } catch (reason) {
              failed.push(errorMessage(reason));
            }
          }
          toast.show({
            tone: failed.length ? "warning" : "success",
            title: "Actividad programada",
            description: failed.length
              ? `Algunos participantes no se añadieron: ${failed[0]}`
              : "Quedó en el calendario del CDE y se avisó a los participantes.",
          });
          onCreated(activity);
        },
        onError: (reason) => {
          setError(errorMessage(reason, "No fue posible guardar la actividad."));
          // Solape (409): se recomiendan los próximos huecos libres.
          if (reason instanceof ApiError && reason.status === 409) recommend();
        },
      },
    );
  };

  const projectMembers = (members.data ?? []).filter(
    (member) => member.status === "active" && member.user_id !== profile?.id,
  );

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="grid gap-4 md:grid-cols-2">
        <FormField label="Tipo de actividad" required>
          <Select
            value={form.activityType}
            onChange={(event) => set("activityType", event.target.value as CalendarActivityType)}
            options={CALENDAR_ACTIVITY_TYPES.map((type) => ({
              value: type,
              label: ACTIVITY_TYPE_LABELS[type],
            }))}
          />
        </FormField>
        <FormField label="Título" required>
          <Input
            value={form.title}
            onChange={(event) => set("title", event.target.value)}
            placeholder="Visita de verificación de niveles"
            maxLength={160}
          />
        </FormField>
        <FormField label="Expediente">
          <Select
            value={form.projectId}
            onChange={(event) => {
              set("projectId", event.target.value);
              set("participantIds", []);
            }}
            placeholder="Actividad interna sin expediente"
            options={(projects.data ?? [])
              .filter((project) => project.phase !== "archivo")
              .map((project) => ({
                value: project.id,
                label: `${project.project_code} · ${project.title}`,
              }))}
          />
        </FormField>
        <FormField label="Departamento">
          <Select
            value={form.departmentId}
            onChange={(event) => set("departmentId", event.target.value)}
            placeholder="Sin departamento"
            options={departments}
          />
        </FormField>
        <FormField label="Responsable / supervisor" hint="Su agenda se usa para evitar solapes.">
          <Select
            value={form.supervisorId}
            onChange={(event) => set("supervisorId", event.target.value)}
            placeholder="Sin responsable asignado"
            options={supervisorOptions.map((supervisor) => ({
              value: supervisor.id,
              label: `${supervisor.display_name} · ${supervisor.department_name ?? roleLabel(supervisor.role_key)}`,
            }))}
          />
        </FormField>
        <FormField label="Ubicación">
          <Input
            value={form.location}
            onChange={(event) => set("location", event.target.value)}
            placeholder="Obra, oficina o enlace"
          />
        </FormField>
        <FormField label="Fecha" required>
          <Input
            type="date"
            value={form.date}
            onChange={(event) => set("date", event.target.value)}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Hora de inicio" required>
            <Input
              type="time"
              step={900}
              value={form.time}
              onChange={(event) => set("time", event.target.value)}
            />
          </FormField>
          <FormField label="Duración">
            <Select
              value={String(form.durationMinutes)}
              onChange={(event) => set("durationMinutes", Number(event.target.value))}
              options={DURATION_OPTIONS}
            />
          </FormField>
        </div>
        {form.projectId && (
          <FormField label="Visibilidad">
            <Select
              value={form.visibility}
              onChange={(event) => set("visibility", event.target.value as CalendarVisibility)}
              options={(Object.keys(VISIBILITY_LABELS) as CalendarVisibility[]).map((key) => ({
                value: key,
                label: VISIBILITY_LABELS[key],
              }))}
            />
          </FormField>
        )}
        <FormField label="Descripción" className="md:col-span-2">
          <Textarea
            rows={2}
            value={form.description}
            onChange={(event) => set("description", event.target.value)}
          />
        </FormField>
      </div>

      {form.projectId && (
        <fieldset>
          <legend className="text-sm font-medium text-ink-soft">
            Participantes del expediente
          </legend>
          {members.isLoading && <p className="mt-2 text-sm text-muted">Cargando miembros…</p>}
          {members.data && !projectMembers.length && (
            <p className="mt-2 text-sm text-muted">No hay otros miembros activos.</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {projectMembers.map((member) => {
              const checked = form.participantIds.includes(member.user_id);
              return (
                <label
                  key={member.id}
                  className="flex cursor-pointer items-center gap-2 rounded-full border border-line bg-canvas-sunken px-3 py-1.5 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
                >
                  <input
                    type="checkbox"
                    className="accent-brand"
                    checked={checked}
                    onChange={() => toggleParticipant(member.user_id)}
                  />
                  {member.display_name ?? member.email ?? "Miembro"}
                  <span className="text-caption text-muted">
                    {MEMBERSHIP_ROLE_LABELS[member.membership_role]}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <SlotSuggestions query={slotQuery} onPick={pickSlot} />

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm text-danger"
        >
          <Icon name="error" size={18} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-4">
        <Button variant="secondary" icon="schedule" onClick={recommend}>
          Recomendar horario
        </Button>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>
            Cancelar
          </Button>
          <Button type="submit" icon="event" loading={create.isPending || addParticipant.isPending}>
            Programar actividad
          </Button>
        </div>
      </div>
    </form>
  );
}
