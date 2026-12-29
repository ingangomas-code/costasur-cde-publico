import type { CalendarActivity } from "@cde/shared";
import { useMemo, useState } from "react";
import { useCalendarActivities, useCalendarSupervisors } from "../../features/calendar/api";
import {
  dateKey,
  formatDayLong,
  formatTime,
  periodTitle,
  shiftAnchor,
  viewRange,
  type CalendarView,
  type DayKey,
} from "../../features/calendar/grid";
import { ACTIVITY_TYPE_LABELS, isCalendarStaff } from "../../features/calendar/labels";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useSession } from "../../lib/session";
import {
  Button,
  cn,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  IconButton,
  Select,
  Skeleton,
} from "../../ui";
import { ActivityDetailModal } from "./calendar/ActivityDetailModal";
import { ActivityFormModal, type FormSeed } from "./calendar/ActivityFormModal";
import { AgendaList } from "./calendar/AgendaList";
import { MonthView } from "./calendar/MonthView";
import { ProjectSupervisorPanel } from "./calendar/ProjectSupervisorPanel";
import { WeekView } from "./calendar/WeekView";

const VIEWS: Array<{ id: CalendarView; label: string }> = [
  { id: "month", label: "Mes" },
  { id: "week", label: "Semana" },
  { id: "agenda", label: "Agenda" },
];

/**
 * CalendarPage del MVP: agenda nativa del CDE (las 9 rutas «…/calendario»). Vista mensual,
 * semanal y agenda; crear con huecos libres; la BD impide los solapes.
 */
export default function CalendarPage() {
  const { profile, roleKeys, hasRole } = useSession();
  const staff = isCalendarStaff(roleKeys);
  const isAdmin = hasRole("admin_general");
  const [view, setView] = useState<CalendarView>("month");
  const [anchor, setAnchor] = useState<DayKey>(() => dateKey(new Date()));
  const [scope, setScope] = useState<"mine" | "all">("all");
  const [departmentId, setDepartmentId] = useState("");
  const [selected, setSelected] = useState<CalendarActivity | null>(null);
  const [seed, setSeed] = useState<FormSeed | null>(null);

  const range = viewRange(view, anchor);
  const activities = useCalendarActivities({
    ...range,
    departmentId: isAdmin && departmentId ? departmentId : undefined,
  });
  const supervisors = useCalendarSupervisors(isAdmin);
  const departments = useMemo(() => {
    const found = new Map<string, string>();
    for (const supervisor of supervisors.data ?? []) {
      if (supervisor.department_id && supervisor.department_name) {
        found.set(supervisor.department_id, supervisor.department_name);
      }
    }
    return [...found.entries()].map(([value, label]) => ({ value, label }));
  }, [supervisors.data]);

  const visible = (activities.data ?? []).filter(
    (activity) =>
      scope === "all" ||
      activity.organizer_id === profile?.id ||
      activity.supervisor_id === profile?.id,
  );
  const [now] = useState(() => Date.now());
  const upcoming = visible
    .filter((activity) => Date.parse(activity.ends_at) >= now && activity.status !== "cancelled")
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 8);

  const create = staff ? (day: DayKey, time?: string) => setSeed({ date: day, time }) : undefined;

  return (
    <PageContainer width="xl">
      <PageIntro
        eyebrow="Agenda operativa nativa"
        title="Calendario de Actividades"
        description="Actividades departamentales y de proyectos, con disponibilidad y conflictos controlados por el CDE."
        aside={
          <>
            {isAdmin && (
              <div
                className="flex gap-0.5 rounded-full bg-canvas-sunken p-1"
                role="group"
                aria-label="Alcance"
              >
                {(["mine", "all"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={scope === value}
                    onClick={() => setScope(value)}
                    className={cn(
                      "h-8 rounded-full px-3.5 text-label",
                      scope === value
                        ? "bg-surface text-ink shadow-raised"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {value === "mine" ? "Mi agenda" : "Agenda administrativa"}
                  </button>
                ))}
              </div>
            )}
            {staff && (
              <Button icon="add" className="rounded-full" onClick={() => setSeed({ date: anchor })}>
                Nueva actividad
              </Button>
            )}
          </>
        }
      />

      {isAdmin && scope === "all" && departments.length > 0 && (
        <FormField label="Filtrar departamento" className="max-w-sm">
          <Select
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            placeholder="Todos los departamentos"
            options={departments}
          />
        </FormField>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="overflow-hidden rounded-panel border border-line bg-surface">
          <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center lg:justify-between lg:p-5">
            <div className="flex items-center gap-2">
              <IconButton
                icon="chevron_left"
                label="Periodo anterior"
                onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}
              />
              <Button size="sm" variant="secondary" onClick={() => setAnchor(dateKey(new Date()))}>
                Hoy
              </Button>
              <IconButton
                icon="chevron_right"
                label="Periodo siguiente"
                onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}
              />
              <h2 className="ml-2 font-display text-title text-ink" aria-live="polite">
                {view === "agenda" ? `Desde ${formatDayLong(anchor)}` : periodTitle(view, anchor)}
              </h2>
              {activities.isFetching && !activities.isLoading && (
                <Icon name="progress_activity" size={18} className="animate-spin text-muted" />
              )}
            </div>
            <div
              className="flex gap-0.5 rounded-full bg-canvas-sunken p-1"
              role="group"
              aria-label="Vista"
            >
              {VIEWS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={view === item.id}
                  onClick={() => setView(item.id)}
                  className={cn(
                    "h-8 rounded-full px-3.5 text-label",
                    view === item.id
                      ? "bg-surface text-ink shadow-raised"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {activities.isLoading ? (
            <Skeleton className="m-5 h-[480px] rounded-panel" />
          ) : activities.error ? (
            <ErrorState error={activities.error} onRetry={() => void activities.refetch()} />
          ) : view === "month" ? (
            <MonthView
              anchor={anchor}
              activities={visible}
              onOpen={setSelected}
              onCreate={create}
            />
          ) : view === "week" ? (
            <WeekView anchor={anchor} activities={visible} onOpen={setSelected} onCreate={create} />
          ) : (
            <AgendaList activities={visible} onOpen={setSelected} />
          )}
        </section>

        <aside className="space-y-5">
          <section className="rounded-panel border border-line bg-surface p-6">
            <p className="text-caption text-muted">Próximas actividades</p>
            {activities.isSuccess && !upcoming.length && (
              <EmptyState compact title="No hay actividades próximas en este periodo." />
            )}
            <ul className="mt-4 space-y-2">
              {upcoming.map((activity) => (
                <li key={activity.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(activity)}
                    className="w-full rounded-panel bg-canvas-sunken p-3 text-left hover:bg-accent-soft"
                  >
                    <p className="text-caption text-accent-strong">
                      {ACTIVITY_TYPE_LABELS[activity.activity_type]}
                    </p>
                    <p className="mt-0.5 truncate text-label text-ink">{activity.title}</p>
                    <p className="mt-0.5 text-caption text-muted first-letter:uppercase">
                      {formatDayLong(dateKey(activity.starts_at))} ·{" "}
                      {formatTime(activity.starts_at)}
                      {activity.project_code ? ` · ${activity.project_code}` : ""}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="px-1">
            <h3 className="flex items-center gap-2 text-label text-ink">
              <Icon name="schedule" size={18} className="text-accent" />
              Disponibilidad controlada
            </h3>
            <p className="mt-1 text-caption text-muted">
              El CDE evita solapamientos del supervisor y del expediente. Si existe un conflicto,
              recomienda los próximos espacios laborables.
            </p>
          </section>
          {staff && <ProjectSupervisorPanel />}
        </aside>
      </div>

      <ActivityDetailModal
        activity={selected}
        canManage={staff}
        onClose={() => setSelected(null)}
      />
      <ActivityFormModal
        seed={seed}
        onClose={() => setSeed(null)}
        onCreated={(activity) => {
          setSeed(null);
          setAnchor(dateKey(activity.starts_at));
          setSelected(activity);
        }}
      />
    </PageContainer>
  );
}
