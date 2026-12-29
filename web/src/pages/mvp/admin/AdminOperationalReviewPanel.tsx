import { useMemo, useState } from "react";
import { useGovernanceUsers } from "../../../features/governance/api";
import {
  DEPARTMENT_FOCUS,
  summarizeDepartments,
  type DepartmentSummary,
} from "../../../features/governance/departments";
import { roleLabel } from "../../../features/governance/labels";
import { Button, EmptyState, ErrorState, Icon, Modal, Skeleton } from "../../../ui";

/**
 * Revisión operativa departamental (AdminOperationalReviewPanel del MVP): usuarios con rol
 * activo en cada departamento y expedientes en los que participan, con datos reales.
 */
export function AdminOperationalReviewPanel() {
  const users = useGovernanceUsers();
  const departments = useMemo(() => summarizeDepartments(users.data?.users ?? []), [users.data]);
  const [selected, setSelected] = useState<DepartmentSummary | null>(null);

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <div className="flex flex-col gap-4 border-b border-line pb-5 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Icon name="fact_check" className="text-accent" />
            <h2 className="font-display text-title text-ink">Revisión operativa departamental</h2>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-muted">
            Consulta el trabajo, la asignación y la actividad de los departamentos. Los cambios de
            usuarios se piden con confirmación y quedan auditados.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon="refresh"
          loading={users.isFetching && !users.isLoading}
          onClick={() => void users.refetch()}
        >
          Actualizar
        </Button>
      </div>

      {users.isLoading && (
        <div
          className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4"
          role="status"
          aria-label="Cargando departamentos"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-36 rounded-panel" />
          ))}
        </div>
      )}
      {users.error ? (
        <ErrorState error={users.error} compact onRetry={() => void users.refetch()} />
      ) : null}
      {users.isSuccess && !departments.length && (
        <EmptyState compact title="Ningún usuario tiene un rol departamental activo." />
      )}

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {departments.map((department) => (
          <article key={department.id} className="flex flex-col rounded-panel bg-canvas-sunken p-4">
            <p className="text-caption text-muted">{department.label}</p>
            <p className="mt-2 text-sm text-ink-soft">{DEPARTMENT_FOCUS[department.slug] ?? ""}</p>
            <dl className="mt-4 grid grid-cols-2 gap-2 text-center">
              <div className="rounded-xl bg-surface p-2">
                <dt className="text-caption text-muted">Usuarios</dt>
                <dd className="text-xl font-semibold text-ink">{department.users.length}</dd>
              </div>
              <div className="rounded-xl bg-surface p-2">
                <dt className="text-caption text-muted">Expedientes</dt>
                <dd className="text-xl font-semibold text-ink">{department.projectCodes.length}</dd>
              </div>
            </dl>
            <Button
              variant="ghost"
              size="sm"
              className="mt-3 self-start"
              iconRight="arrow_forward"
              onClick={() => setSelected(department)}
            >
              Ver detalle
            </Button>
          </article>
        ))}
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.label ?? ""}
        description={selected ? DEPARTMENT_FOCUS[selected.slug] : undefined}
        footer={
          <Button variant="secondary" onClick={() => setSelected(null)}>
            Cerrar
          </Button>
        }
      >
        {selected && <DepartmentDetail department={selected} />}
      </Modal>
    </section>
  );
}

function DepartmentDetail({ department }: { department: DepartmentSummary }) {
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-ink">Usuarios asignados</h3>
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
          {department.users.map((user) => (
            <li
              key={`${user.id}-${user.role}`}
              className="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">{user.name}</span>
                <span className="block truncate text-caption text-muted" title={user.email}>
                  {user.email}
                </span>
              </span>
              <span className="shrink-0 text-caption text-muted">
                {roleLabel(user.role)}
                {user.active ? "" : " · perfil no activo"}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-ink">Expedientes con participación activa</h3>
        {department.projectCodes.length ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {department.projectCodes.map((code) => (
              <li
                key={code}
                className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-strong"
              >
                {code}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted">Sin expedientes asignados.</p>
        )}
      </div>
    </div>
  );
}
