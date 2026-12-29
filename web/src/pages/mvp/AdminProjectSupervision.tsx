import { BoardCard } from "../../features/board/BoardCard";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import type { ProjectSupervisionResponse, ProjectType } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ExpedienteHeader } from "../../features/portal/ExpedienteHeader";
import { Chip, PageContainer, SectionTitle } from "../../features/portal/PageLayout";
import { formatDate, PHASE_LABELS, PROJECT_TYPE_LABELS } from "../../features/projects/labels";
import { WORK_KIND_LABELS } from "../../features/supervision/api";
import { api } from "../../lib/api";
import { buttonClasses, cn, EmptyState, ErrorState, Icon, Skeleton } from "../../ui";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { usesSlots } from "../../features/workspace/mode";

const RESULT_LABELS: Record<string, { label: string; tone: string }> = {
  aprobado: { label: "Aprobado", tone: "bg-success-soft text-success" },
  devuelto: { label: "Devuelto", tone: "bg-warning-soft text-warning" },
  rechazado: { label: "Rechazado", tone: "bg-danger-soft text-danger" },
  comentado: { label: "Comentado", tone: "bg-neutral-soft text-neutral" },
  realizada: { label: "Inspección realizada", tone: "bg-accent-soft text-accent" },
};

/**
 * Expediente visto por Administración General: el trabajo de los departamentos sobre él
 * (pendiente, hecho, quién lo hizo y con qué resultado). Sin datos del propietario.
 */
export default function AdminProjectSupervision() {
  const { id } = useParams();
  const query = useQuery({
    queryKey: ["admin", "supervision", "proyecto", id],
    queryFn: () => api.get<ProjectSupervisionResponse>(`/api/admin/supervision/proyectos/${id}`),
    enabled: Boolean(id),
  });
  const data = query.data;

  return (
    <>
      <ExpedienteHeader
        backTo="/admin"
        backLabel="Volver a la supervisión"
        eyebrow={data && `${data.project.property_code} · ${data.project.sector ?? "Sin sector"}`}
        title={data?.project.project_code ?? ""}
        description={
          data &&
          `${data.project.title} · ${PROJECT_TYPE_LABELS[data.project.project_type as ProjectType] ?? data.project.project_type}`
        }
      />
      {query.error ? (
        <PageContainer>
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </PageContainer>
      ) : !data ? (
        <PageContainer>
          <Skeleton className="h-64 rounded-panel" />
        </PageContainer>
      ) : (
        <>
          {/* [ADR 0019, 0021] El visor en consulta (Administración supervisa, no carga) y, en
              sus pestañas, la supervisión, el trámite y lo ya hecho. */}
          <ExpedienteTabs
            aside={<Chip>{PHASE_LABELS[data.project.phase]}</Chip>}
            viewer={
              id && usesSlots(data.project.project_type) ? (
                <ExpedienteWorkspace projectId={id} audience="supervision" />
              ) : null
            }
            sections={[
              {
                id: "agenda",
                content: (
                  <>
                    <section className="grid gap-4 md:grid-cols-3">
                      {data.responsibles.length ? (
                        data.responsibles.map((r) => (
                          <div
                            key={r.department_name}
                            className="rounded-panel border border-line bg-surface p-4"
                          >
                            <p className="text-caption text-muted">{r.department_name}</p>
                            <p className="mt-1 font-semibold text-ink">{r.reviewer_name}</p>
                          </div>
                        ))
                      ) : (
                        <p className="text-sm text-muted">
                          Este expediente aún no tiene responsables asignados.
                        </p>
                      )}
                    </section>

                    <section className="rounded-panel border border-line bg-surface p-6">
                      <SectionTitle eyebrow="Pendiente" title="Trabajo de los departamentos" />
                      {data.pending.length ? (
                        <ul className="mt-5 divide-y divide-line">
                          {data.pending.map((item, index) => (
                            <li
                              key={`${item.kind}-${item.title}-${item.since}-${index}`}
                              className="flex flex-wrap items-center justify-between gap-3 py-3"
                            >
                              <span className="flex min-w-0 items-start gap-3">
                                <Icon
                                  name={WORK_KIND_LABELS[item.kind].icon}
                                  size={20}
                                  className="mt-0.5 text-muted"
                                />
                                <span className="min-w-0">
                                  <span className="block text-sm font-medium text-ink">
                                    {item.title}
                                  </span>
                                  <span className="block text-caption text-muted">
                                    {item.department_name} ·{" "}
                                    {item.responsible_name ?? "Sin responsable"}
                                  </span>
                                </span>
                              </span>
                              <span
                                className={cn(
                                  "rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
                                  item.overdue
                                    ? "bg-danger-soft text-danger"
                                    : "bg-canvas-sunken text-ink",
                                )}
                              >
                                {item.business_days} / {item.limit_days} días hábiles
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <EmptyState
                          compact
                          icon="task_alt"
                          title="Ningún departamento tiene trabajo pendiente aquí."
                        />
                      )}
                    </section>

                    <Link
                      to={`/admin/proyectos/${data.project.id}/documentos`}
                      className={buttonClasses({
                        variant: "secondary",
                        className: "self-start rounded-full",
                      })}
                    >
                      <Icon name="folder_open" size={18} />
                      Ver documentos y planos del expediente
                    </Link>
                  </>
                ),
              },
              {
                id: "tramite",
                content: (
                  <>
                    {/* El Directorio de Planificación lo representa Administración General (D1). */}
                    {id && <BoardCard projectId={id} action="decidir" />}
                    {id && <BoundaryCard projectId={id} />}
                  </>
                ),
              },
              {
                id: "historial",
                content: (
                  <>
                    <section className="rounded-panel border border-line bg-surface p-6">
                      <SectionTitle eyebrow="Hecho" title="Dictámenes e inspecciones" />
                      {data.history.length ? (
                        <ol className="mt-5 space-y-3">
                          {data.history.map((record, index) => {
                            const result = RESULT_LABELS[record.result] ?? {
                              label: record.result,
                              tone: "bg-canvas-sunken text-ink",
                            };
                            return (
                              <li
                                key={`${record.kind}-${record.title}-${record.at}-${index}`}
                                className="rounded-panel bg-canvas-sunken p-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-sm font-semibold text-ink">
                                    {record.title}
                                  </span>
                                  <span
                                    className={cn(
                                      "rounded-full px-2.5 py-1 text-xs font-semibold",
                                      result.tone,
                                    )}
                                  >
                                    {result.label}
                                  </span>
                                </div>
                                <p className="mt-1 text-caption text-muted">
                                  {record.department_name} · {record.responsible_name ?? "—"} ·{" "}
                                  {formatDate(record.at)}
                                </p>
                                {record.detail && (
                                  <p className="mt-2 text-sm text-ink">{record.detail}</p>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                      ) : (
                        <EmptyState
                          compact
                          icon="history"
                          title="Todavía no hay dictámenes ni inspecciones."
                        />
                      )}
                    </section>
                  </>
                ),
              },
            ]}
          />
        </>
      )}
    </>
  );
}
