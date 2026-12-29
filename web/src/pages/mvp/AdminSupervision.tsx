import { BoardAgendaCard } from "../../features/board/BoardAgendaCard";
import { AnnexInboxCard } from "../../features/boundary/AnnexInboxCard";
import { ExtensionsInboxCard } from "../../features/validity/ExtensionsInboxCard";
import type { PersonLoad, SupervisionResponse, WorkItem } from "@cde/shared";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { PageContainer, PageIntro, SectionTitle } from "../../features/portal/PageLayout";
import { PHASE_LABELS } from "../../features/projects/labels";
import {
  departmentLoadOption,
  useSupervision,
  WORK_KIND_LABELS,
} from "../../features/supervision/api";
import {
  Button,
  buttonClasses,
  cn,
  DataTable,
  EChart,
  ErrorState,
  Icon,
  Skeleton,
  StatCard,
  type Column,
} from "../../ui";

/**
 * Portada de Administración General: los expedientes de las villas y el trabajo de los
 * departamentos (revisión de Arquitectura y disciplinas, inspecciones de Control de Obras y
 * Mensura). Qué está pendiente, qué está atrasado y quién lo tiene. Sin datos de propietarios.
 */
export default function AdminSupervision() {
  const supervision = useSupervision();
  const data = supervision.data;

  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Administración General"
        title="Supervisión de departamentos"
        description="Expedientes de las villas y trabajo de revisión e inspección de cada departamento. Plazo: 10 días hábiles para revisiones e inspecciones y 5 para solicitudes del contratista."
        aside={
          <>
            <Link
              to="/admin/proyectos"
              className={buttonClasses({ variant: "secondary", className: "rounded-full" })}
            >
              <Icon name="folder_open" size={18} />
              Expedientes
            </Link>
            <Link
              to="/admin/departamentos"
              className={buttonClasses({ className: "rounded-full" })}
            >
              <Icon name="corporate_fare" size={18} />
              Departamentos
            </Link>
          </>
        }
      />

      {supervision.error ? (
        <ErrorState error={supervision.error} onRetry={() => void supervision.refetch()} />
      ) : (
        <>
          <Totals data={data} loading={supervision.isLoading} />
          <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <DepartmentsCard data={data} loading={supervision.isLoading} />
            <PhasesCard data={data} loading={supervision.isLoading} />
          </div>
          <BoardAgendaCard projectHref={(id) => `/admin/proyectos/${id}`} />
          <ExtensionsInboxCard projectHref={(id) => `/admin/proyectos/${id}`} />
          <AnnexInboxCard projectHref={(id) => `/admin/proyectos/${id}`} />
          <PeopleCard people={data?.people} loading={supervision.isLoading} />
          <OverdueCard items={data?.items} loading={supervision.isLoading} />
        </>
      )}
    </PageContainer>
  );
}

function Totals({ data, loading }: { data?: SupervisionResponse; loading: boolean }) {
  const t = data?.totals;
  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
      <StatCard
        label="Expedientes en trámite"
        value={t?.activeProjects ?? "—"}
        icon="folder_open"
        hint="Sin contar los archivados"
        loading={loading}
      />
      <StatCard
        label="Trabajos pendientes"
        value={t?.pending ?? "—"}
        icon="pending_actions"
        accent="blue"
        hint="Revisiones, inspecciones y solicitudes"
        loading={loading}
      />
      <StatCard
        label="Atrasados"
        value={t?.overdue ?? "—"}
        icon="schedule"
        accent="danger"
        hint={
          t && t.pending
            ? `${Math.round((t.overdue / t.pending) * 100)} % de lo pendiente`
            : undefined
        }
        loading={loading}
      />
      <StatCard
        label="Inspecciones pendientes"
        value={t?.inspectionsPending ?? "—"}
        icon="fact_check"
        accent="warning"
        hint="Control de Obras y Mensura"
        loading={loading}
      />
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-panel border border-line bg-surface p-6", className)}>
      {children}
    </section>
  );
}

function DepartmentsCard({ data, loading }: { data?: SupervisionResponse; loading: boolean }) {
  const option = useMemo(() => departmentLoadOption(data?.departments ?? []), [data]);
  const summary = (data?.departments ?? [])
    .map((d) => `${d.name}: ${d.pending} pendientes, ${d.overdue} atrasados`)
    .join("; ");
  return (
    <Card>
      <SectionTitle eyebrow="Carga de trabajo" title="Pendiente por departamento" />
      {loading ? (
        <Skeleton className="mt-6 h-72 rounded-panel" />
      ) : (
        <>
          <EChart
            className="mt-4"
            height={280}
            option={option}
            ariaLabel={`Trabajo pendiente por departamento: ${summary}`}
          />
          <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.departments ?? []).map((d) => (
              <div key={d.slug} className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-xs font-semibold text-ink">{d.name}</dt>
                <dd className="mt-1 text-caption text-muted">
                  {d.done30} resueltos en 30 días
                  {d.avgResponseDays !== null && ` · ${d.avgResponseDays} días hábiles de media`}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </Card>
  );
}

function PhasesCard({ data, loading }: { data?: SupervisionResponse; loading: boolean }) {
  const max = Math.max(1, ...(data?.phases ?? []).map((p) => p.projects));
  return (
    <Card>
      <SectionTitle eyebrow="Expedientes de las villas" title="En qué fase están" />
      {loading ? (
        <Skeleton className="mt-6 h-72 rounded-panel" />
      ) : (
        <ul className="mt-6 space-y-4" aria-label="Expedientes por fase">
          {(data?.phases ?? []).map((p) => (
            <li key={p.phase}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-ink">{PHASE_LABELS[p.phase]}</span>
                <span className="text-muted">
                  <b className="text-ink">{p.projects}</b>
                  {p.withOverdue > 0 && (
                    <span className="ml-2 text-caption text-danger">
                      {p.withOverdue} con atraso
                    </span>
                  )}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas-sunken" aria-hidden>
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${(p.projects / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const PEOPLE_COLUMNS: Column<PersonLoad>[] = [
  {
    key: "name",
    header: "Persona",
    cell: (p) => (
      <span className="flex items-center gap-3">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent"
          aria-hidden
        >
          {initials(p.name)}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium text-ink">{p.name}</span>
          <span className="block text-caption text-muted">{p.department}</span>
        </span>
      </span>
    ),
  },
  { key: "pending", header: "Pendientes", align: "right", cell: (p) => p.pending },
  {
    key: "overdue",
    header: "Atrasados",
    align: "right",
    cell: (p) =>
      p.overdue ? (
        <span className="font-semibold text-danger tabular-nums">{p.overdue}</span>
      ) : (
        <span className="text-muted">0</span>
      ),
  },
  {
    key: "oldest",
    header: "Más antiguo",
    align: "right",
    hideOnMobile: true,
    cell: (p) => `${p.oldestDays} días hábiles`,
  },
];

function PeopleCard({ people, loading }: { people?: PersonLoad[]; loading: boolean }) {
  const [all, setAll] = useState(false);
  const late = (people ?? []).filter((p) => p.overdue > 0);
  const rows = all ? (people ?? []) : late;
  return (
    <Card>
      <SectionTitle
        eyebrow="Personal de Costasur"
        title={all ? "Carga de cada persona" : "Personas con trabajo atrasado"}
        aside={
          <button
            type="button"
            onClick={() => setAll((value) => !value)}
            className="text-sm font-semibold text-accent-strong hover:underline"
          >
            {all ? "Ver solo atrasados" : "Ver a todo el personal"}
          </button>
        }
      />
      <DataTable
        className="mt-5"
        caption="Carga de trabajo por persona"
        columns={PEOPLE_COLUMNS}
        rows={rows}
        loading={loading}
        rowKey={(p) => `${p.id ?? p.name}-${p.department}`}
        emptyTitle="Nadie tiene trabajo atrasado."
      />
    </Card>
  );
}

const PAGE = 15;

function OverdueCard({ items, loading }: { items?: WorkItem[]; loading: boolean }) {
  const [department, setDepartment] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const overdue = (items ?? []).filter((i) => i.overdue);
  const departments = [...new Set(overdue.map((i) => i.department_name))];
  const filtered = department ? overdue.filter((i) => i.department_name === department) : overdue;
  const rows = filtered.slice(0, shown);
  const rest = filtered.length - rows.length;
  const columns: Column<WorkItem>[] = [
    {
      key: "project",
      header: "Expediente",
      cell: (i) => (
        <Link to={`/admin/proyectos/${i.project_id}`} className="block min-w-0 hover:underline">
          <span className="block truncate font-medium text-accent-strong">{i.project_code}</span>
          <span className="block text-caption text-muted">
            {i.sector ?? "Sin sector"} · {PHASE_LABELS[i.project_phase]}
          </span>
        </Link>
      ),
    },
    {
      key: "work",
      header: "Trabajo",
      cell: (i) => (
        <span className="flex items-start gap-2">
          <Icon name={WORK_KIND_LABELS[i.kind].icon} size={18} className="mt-0.5 text-muted" />
          <span className="min-w-0">
            <span className="block text-ink">{i.title}</span>
            <span className="block text-caption text-muted">{i.department_name}</span>
          </span>
        </span>
      ),
    },
    {
      key: "responsible",
      header: "Responsable",
      hideOnMobile: true,
      cell: (i) => i.responsible_name ?? <span className="text-muted">Sin asignar</span>,
    },
    {
      key: "days",
      header: "Espera",
      align: "right",
      cell: (i) => (
        <span className="font-medium whitespace-nowrap text-danger tabular-nums">
          {i.kind === "inspeccion" && i.business_days === 0
            ? "Fecha vencida"
            : `${i.business_days} / ${i.limit_days} días`}
        </span>
      ),
    },
  ];
  return (
    <Card>
      <SectionTitle
        eyebrow="Seguimiento"
        title="Trabajos atrasados"
        aside={
          filtered.length > 0 && (
            <span className="text-caption text-muted">
              {rows.length} de {filtered.length}
            </span>
          )
        }
      />
      {departments.length > 1 && (
        <div
          className="-mx-1 mt-4 flex flex-wrap gap-1"
          role="group"
          aria-label="Filtrar por departamento"
        >
          {[null, ...departments].map((name) => (
            <button
              key={name ?? "todos"}
              type="button"
              aria-pressed={department === name}
              onClick={() => {
                setDepartment(name);
                setShown(PAGE);
              }}
              className={cn(
                "h-9 rounded-full px-4 text-label transition-colors",
                department === name
                  ? "bg-accent-soft text-accent-strong"
                  : "font-normal text-muted hover:bg-canvas-sunken hover:text-ink",
              )}
            >
              {name ?? "Todos"}
            </button>
          ))}
        </div>
      )}
      <DataTable
        className="mt-5"
        caption="Trabajos fuera de plazo"
        columns={columns}
        rows={rows}
        loading={loading}
        rowKey={(i) => `${i.kind}-${i.project_id}-${i.title}-${i.since}`}
        emptyTitle="No hay trabajos atrasados."
      />
      {rest > 0 && (
        <div className="mt-4 text-center">
          <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
            Ver {Math.min(PAGE, rest)} más ({rest} restantes)
          </Button>
        </div>
      )}
    </Card>
  );
}

function initials(name: string): string {
  return name
    .replace(/^(Arq|Ing|Insp|Agrim|Lic)\.\s*/u, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase();
}
