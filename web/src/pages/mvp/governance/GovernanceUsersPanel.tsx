import type { ProfileStatus } from "@cde/shared";
import { useMemo, useState } from "react";
import { useGovernanceUsers, type GovernanceUser } from "../../../features/governance/api";
import { departmentLabel, departmentsFromUsers } from "../../../features/governance/departments";
import { formatDateTime, roleLabel, USER_STATUS } from "../../../features/governance/labels";
import { useSession } from "../../../lib/session";
import {
  Button,
  DataTable,
  FormField,
  Icon,
  Input,
  Select,
  StatCard,
  StatusBadge,
  type Column,
} from "../../../ui";
import { UserActionModal, type UserAction } from "./UserActionModal";

interface GovernanceUsersPanelProps {
  /** «governance» en el portal de Gobernanza; «admin» en Administración operativa. */
  variant: "governance" | "admin";
}

const USERS_PAGE = 25;

const STATUS_OPTIONS = (Object.keys(USER_STATUS) as ProfileStatus[]).map((status) => ({
  value: status,
  label: USER_STATUS[status].label,
}));

/**
 * Directorio de usuarios con roles, departamentos y accesos a expedientes (AdminGovernancePanel
 * del MVP). Cada acción pide confirmación en un modal y la BD tiene la última palabra.
 */
export function GovernanceUsersPanel({ variant }: GovernanceUsersPanelProps) {
  const { hasRole } = useSession();
  const users = useGovernanceUsers();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ProfileStatus | "">("");
  const [action, setAction] = useState<UserAction | null>(null);
  // Cientos de propietarios: se muestran de 25 en 25 (la búsqueda filtra sobre todos).
  const [shown, setShown] = useState(USERS_PAGE);

  const all = useMemo(() => users.data?.users ?? [], [users.data]);
  const departments = useMemo(() => departmentsFromUsers(all), [all]);
  const term = query.trim().toLowerCase();
  const visible = all.filter((user) => {
    if (status && user.status !== status) return false;
    if (!term) return true;
    const haystack = [
      user.display_name,
      user.email,
      ...user.roles.filter((role) => role.is_active).map((role) => roleLabel(role.role_key)),
      ...user.memberships.map((item) => item.project_code ?? ""),
    ];
    return haystack.some((value) => value.toLowerCase().includes(term));
  });
  const count = (value: ProfileStatus) => all.filter((user) => user.status === value).length;
  const pendingAccess = all.reduce(
    (sum, user) => sum + user.memberships.filter((item) => item.status === "pending").length,
    0,
  );

  const columns: Column<GovernanceUser>[] = [
    {
      key: "user",
      header: "Usuario",
      cell: (user) => (
        <div className="min-w-44">
          <p className="font-medium text-ink">{user.display_name}</p>
          <p className="text-caption text-muted">{user.email}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Estado",
      cell: (user) => (
        <StatusBadge
          size="sm"
          tone={USER_STATUS[user.status].tone}
          label={USER_STATUS[user.status].label}
        />
      ),
    },
    {
      key: "roles",
      header: "Roles y departamento",
      hideOnMobile: true,
      cell: (user) => <RoleChips user={user} />,
    },
    {
      key: "projects",
      header: "Expedientes",
      hideOnMobile: true,
      cell: (user) => <MembershipList user={user} />,
    },
    {
      key: "created",
      header: "Alta",
      hideOnMobile: true,
      className: "whitespace-nowrap text-caption text-muted",
      cell: (user) => formatDateTime(user.created_at),
    },
    {
      key: "actions",
      header: "Acciones",
      cell: (user) => <UserActions user={user} onAction={setAction} />,
    },
  ];

  return (
    <section className="space-y-5 rounded-panel border border-line bg-surface p-6">
      <div className="flex flex-col gap-4 border-b border-line pb-5 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Icon name="admin_panel_settings" className="text-accent" />
            <h2 className="font-display text-title text-ink">
              {variant === "governance" ? "Gobernanza del CDE" : "Administración operativa"}
            </h2>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            {variant === "governance"
              ? "Directorio de usuarios, roles funcionales y accesos a expedientes. Cada cambio queda auditado en la base de datos."
              : "Revisión operativa de usuarios, roles funcionales y accesos a expedientes."}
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

      {!users.error && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label="Usuarios" icon="group" value={all.length} loading={users.isLoading} />
          <StatCard
            label="Activos"
            icon="how_to_reg"
            value={count("active")}
            loading={users.isLoading}
          />
          <StatCard
            label="Pendientes"
            icon="pending"
            accent="warning"
            value={count("pending")}
            loading={users.isLoading}
          />
          <StatCard
            label="Accesos por aprobar"
            icon="key"
            accent="blue"
            value={pendingAccess}
            loading={users.isLoading}
          />
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row md:max-lg:flex-wrap">
          <FormField label="Buscar" className="sm:w-80">
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Usuario, rol o expediente"
            />
          </FormField>
          <FormField label="Estado" className="sm:w-44">
            <Select
              value={status}
              onChange={(event) => setStatus(event.target.value as ProfileStatus | "")}
              placeholder="Todos"
              options={STATUS_OPTIONS}
            />
          </FormField>
        </div>
        <p className="text-caption text-muted">
          {visible.length} de {all.length} usuarios visibles
        </p>
      </div>

      <DataTable
        caption="Usuarios del CDE"
        columns={columns}
        rows={users.isLoading ? undefined : visible.slice(0, shown)}
        rowKey={(user) => user.id}
        loading={users.isLoading}
        error={users.error}
        onRetry={() => void users.refetch()}
        emptyTitle="No hay usuarios que coincidan con la búsqueda."
      />
      {(visible.length > shown || users.hasNextPage) && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            size="sm"
            loading={users.isFetchingNextPage}
            onClick={() =>
              visible.length > shown
                ? setShown((value) => value + USERS_PAGE)
                : void users.fetchNextPage()
            }
          >
            Mostrar más usuarios
          </Button>
        </div>
      )}

      <UserActionModal
        action={action}
        onClose={() => setAction(null)}
        departments={departments}
        viewerIsAdmin={hasRole("admin_general")}
      />
    </section>
  );
}

function RoleChips({ user }: { user: GovernanceUser }) {
  const active = user.roles.filter((role) => role.is_active);
  if (!active.length) return <span className="text-caption text-muted">Sin roles activos</span>;
  return (
    <div className="flex max-w-72 flex-wrap gap-1.5">
      {active.map((role) => (
        <span
          key={role.id}
          className="rounded-full bg-accent-soft px-2 py-0.5 text-caption font-semibold text-accent-strong"
        >
          {roleLabel(role.role_key)}
          {role.department_slug ? ` · ${departmentLabel(role.department_slug)}` : ""}
        </span>
      ))}
    </div>
  );
}

function MembershipList({ user }: { user: GovernanceUser }) {
  if (!user.memberships.length)
    return <span className="text-caption text-muted">Sin membresías</span>;
  const tone = { active: "bg-success", pending: "bg-warning-strong", revoked: "bg-danger" };
  return (
    <ul className="space-y-1">
      {user.memberships.slice(0, 3).map((item) => (
        <li key={item.id} className="flex items-center gap-2 text-caption text-muted">
          <span className={`h-1.5 w-1.5 rounded-full ${tone[item.status]}`} />
          {item.project_code ?? "Expediente"}
        </li>
      ))}
      {user.memberships.length > 3 && (
        <li className="text-caption text-muted">+{user.memberships.length - 3} más</li>
      )}
    </ul>
  );
}

function UserActions({
  user,
  onAction,
}: {
  user: GovernanceUser;
  onAction: (action: UserAction) => void;
}) {
  const hasActiveRole = user.roles.some((role) => role.is_active);
  return (
    <div className="flex min-w-56 flex-wrap gap-1.5">
      <Button size="sm" variant="secondary" onClick={() => onAction({ kind: "status", user })}>
        {user.status === "active" ? "Suspender" : "Activar"}
      </Button>
      <Button size="sm" variant="secondary" onClick={() => onAction({ kind: "addRole", user })}>
        Agregar rol
      </Button>
      {hasActiveRole && (
        <Button size="sm" variant="ghost" onClick={() => onAction({ kind: "removeRole", user })}>
          Retirar rol
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          onAction({ kind: user.memberships.length ? "membership" : "addMembership", user })
        }
      >
        Gestionar acceso
      </Button>
      {user.memberships.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          icon="add"
          onClick={() => onAction({ kind: "addMembership", user })}
        >
          Expediente
        </Button>
      )}
    </div>
  );
}
