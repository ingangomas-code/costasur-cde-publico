import type { MembershipRole, MembershipStatus, RoleKey } from "@cde/shared";
import { useState, type ReactNode } from "react";
import {
  useAssignRole,
  useCreateMembership,
  useSetMembershipStatus,
  useSetRoleActive,
  useSetUserStatus,
  type GovernanceUser,
} from "../../../features/governance/api";
import type { DepartmentRef } from "../../../features/governance/departments";
import {
  MEMBERSHIP_ROLE_LABELS,
  MEMBERSHIP_STATUS,
  roleLabel,
  USER_STATUS,
} from "../../../features/governance/labels";
import { ADMIN_ONLY_ROLES } from "../../../features/governance/requests";
import { useProjects } from "../../../features/projects/api";
import { errorMessage } from "../../../lib/api";
import { ROLE_KEYS } from "../../../lib/roles";
import { Button, FormField, Icon, Modal, Select, useToast } from "../../../ui";

export type UserAction =
  | { kind: "status"; user: GovernanceUser }
  | { kind: "addRole"; user: GovernanceUser }
  | { kind: "removeRole"; user: GovernanceUser }
  | { kind: "membership"; user: GovernanceUser }
  | { kind: "addMembership"; user: GovernanceUser };

const TITLES: Record<UserAction["kind"], string> = {
  status: "Cambiar estado del perfil",
  addRole: "Agregar rol funcional",
  removeRole: "Retirar rol",
  membership: "Actualizar acceso a expediente",
  addMembership: "Dar acceso a un expediente",
};

const MEMBERSHIP_ROLES = Object.keys(MEMBERSHIP_ROLE_LABELS) as MembershipRole[];

interface UserActionModalProps {
  action: UserAction | null;
  onClose: () => void;
  departments: DepartmentRef[];
  /** El Administrador General puede conceder roles de administración y gobernanza. */
  viewerIsAdmin: boolean;
}

/**
 * Confirmación de toda acción de gobierno sobre un usuario. La BD decide (guardia 0032,
 * último administrador, RLS); si rechaza, el motivo se muestra aquí tal cual.
 */
export function UserActionModal({
  action,
  onClose,
  departments,
  viewerIsAdmin,
}: UserActionModalProps) {
  return (
    <Modal
      open={Boolean(action)}
      onClose={onClose}
      title={action ? TITLES[action.kind] : ""}
      description={action ? `${action.user.display_name} · ${action.user.email}` : undefined}
    >
      {action && (
        <ActionBody
          key={`${action.kind}-${action.user.id}`}
          action={action}
          onDone={onClose}
          departments={departments}
          viewerIsAdmin={viewerIsAdmin}
        />
      )}
    </Modal>
  );
}

interface BodyProps {
  action: UserAction;
  onDone: () => void;
  departments: DepartmentRef[];
  viewerIsAdmin: boolean;
}

function ActionBody({ action, onDone, departments, viewerIsAdmin }: BodyProps) {
  const { user } = action;
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const setStatus = useSetUserStatus();
  const assignRole = useAssignRole();
  const setRoleActive = useSetRoleActive();
  const setMembership = useSetMembershipStatus();
  const createMembership = useCreateMembership();
  const projects = useProjects();

  const activeRoles = user.roles.filter((role) => role.is_active);
  const [roleKey, setRoleKey] = useState<RoleKey | "">("");
  const [departmentId, setDepartmentId] = useState("");
  const [roleId, setRoleId] = useState(activeRoles[0]?.id ?? "");
  const [membershipId, setMembershipId] = useState(user.memberships[0]?.id ?? "");
  const membership = user.memberships.find((item) => item.id === membershipId);
  const [membershipNext, setMembershipNext] = useState<MembershipStatus>(
    membership?.status === "active" ? "revoked" : "active",
  );
  const [projectId, setProjectId] = useState("");
  const [membershipRole, setMembershipRole] = useState<MembershipRole>("observador");

  const nextStatus = user.status === "active" ? "suspended" : "active";
  const pending =
    setStatus.isPending ||
    assignRole.isPending ||
    setRoleActive.isPending ||
    setMembership.isPending ||
    createMembership.isPending;

  const succeed = (title: string) => {
    toast.show({ tone: "success", title, description: "El cambio quedó registrado en auditoría." });
    onDone();
  };
  const fail = (reason: unknown) => {
    const message = errorMessage(reason, "La operación no pudo completarse.");
    setError(message);
    toast.show({
      tone: "error",
      title: "La base de datos rechazó el cambio",
      description: message,
    });
  };
  const handlers = { onError: fail };

  const confirm = () => {
    setError(null);
    if (action.kind === "status") {
      setStatus.mutate(
        { userId: user.id, status: nextStatus },
        {
          ...handlers,
          onSuccess: () => succeed(`Perfil ${USER_STATUS[nextStatus].label.toLowerCase()}`),
        },
      );
    } else if (action.kind === "addRole" && roleKey) {
      assignRole.mutate(
        { userId: user.id, roleKey, departmentId: departmentId || null },
        { ...handlers, onSuccess: () => succeed(`Rol ${roleLabel(roleKey)} concedido`) },
      );
    } else if (action.kind === "removeRole" && roleId) {
      const role = activeRoles.find((item) => item.id === roleId);
      setRoleActive.mutate(
        { roleId, isActive: false },
        { ...handlers, onSuccess: () => succeed(`Rol ${roleLabel(role?.role_key)} retirado`) },
      );
    } else if (action.kind === "membership" && membership) {
      setMembership.mutate(
        { membershipId: membership.id, status: membershipNext, projectId: membership.project_id },
        {
          ...handlers,
          onSuccess: () =>
            succeed(`Acceso a ${membership.project_code ?? "expediente"} actualizado`),
        },
      );
    } else if (action.kind === "addMembership" && projectId) {
      createMembership.mutate(
        { projectId, userId: user.id, membershipRole },
        { ...handlers, onSuccess: () => succeed("Acceso concedido al expediente") },
      );
    }
  };

  const ready =
    action.kind === "status" ||
    (action.kind === "addRole" && Boolean(roleKey)) ||
    (action.kind === "removeRole" && Boolean(roleId)) ||
    (action.kind === "membership" &&
      Boolean(membership) &&
      membershipNext !== membership?.status) ||
    (action.kind === "addMembership" && Boolean(projectId));

  return (
    <div className="space-y-4">
      {action.kind === "status" && (
        <Notice tone="warning">
          El perfil pasará a <strong>{USER_STATUS[nextStatus].label}</strong>.{" "}
          {nextStatus === "suspended"
            ? "Perderá el acceso al CDE hasta que se reactive. Nunca se suspende al último administrador."
            : "Podrá entrar al CDE con sus roles activos."}
        </Notice>
      )}

      {action.kind === "addRole" && (
        <>
          <FormField label="Rol" required>
            <Select
              value={roleKey}
              onChange={(event) => setRoleKey(event.target.value as RoleKey)}
              placeholder="Seleccionar rol"
              options={ROLE_KEYS.map((key) => ({
                value: key,
                label:
                  ADMIN_ONLY_ROLES.includes(key) && !viewerIsAdmin
                    ? `${roleLabel(key)} (solo Administración)`
                    : roleLabel(key),
                disabled:
                  (ADMIN_ONLY_ROLES.includes(key) && !viewerIsAdmin) ||
                  activeRoles.some((role) => role.role_key === key),
              }))}
            />
          </FormField>
          <FormField
            label="Departamento asociado"
            hint="Los roles técnicos se vinculan a su departamento."
          >
            <Select
              value={departmentId}
              onChange={(event) => setDepartmentId(event.target.value)}
              placeholder="Sin departamento específico"
              options={departments.map((item) => ({ value: item.id, label: item.label }))}
            />
          </FormField>
        </>
      )}

      {action.kind === "removeRole" &&
        (activeRoles.length ? (
          <>
            <FormField label="Rol a retirar" required>
              <Select
                value={roleId}
                onChange={(event) => setRoleId(event.target.value)}
                options={activeRoles.map((role) => ({
                  value: role.id,
                  label: roleLabel(role.role_key),
                }))}
              />
            </FormField>
            <Notice tone="danger">
              El rol se desactiva (no se borra) y la operación queda auditada.
            </Notice>
          </>
        ) : (
          <p className="text-sm text-muted">El usuario no tiene roles activos.</p>
        ))}

      {action.kind === "membership" &&
        (user.memberships.length ? (
          <>
            <FormField label="Expediente">
              <Select
                value={membershipId}
                onChange={(event) => {
                  const next = user.memberships.find((item) => item.id === event.target.value);
                  setMembershipId(event.target.value);
                  setMembershipNext(next?.status === "active" ? "revoked" : "active");
                }}
                options={user.memberships.map((item) => ({
                  value: item.id,
                  label: `${item.project_code ?? "Expediente"} · ${MEMBERSHIP_ROLE_LABELS[item.membership_role]} · ${MEMBERSHIP_STATUS[item.status].label}`,
                }))}
              />
            </FormField>
            <FormField label="Nuevo estado del acceso">
              <Select
                value={membershipNext}
                onChange={(event) => setMembershipNext(event.target.value as MembershipStatus)}
                options={(["active", "pending", "revoked"] as const).map((status) => ({
                  value: status,
                  label: MEMBERSHIP_STATUS[status].label,
                  disabled: status === membership?.status,
                }))}
              />
            </FormField>
            <Notice tone="warning">
              Las membresías nunca se borran: se revocan y pueden reactivarse.
            </Notice>
          </>
        ) : (
          <p className="text-sm text-muted">Sin membresías en expedientes.</p>
        ))}

      {action.kind === "addMembership" && (
        <>
          <FormField label="Expediente" required>
            <Select
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              placeholder={projects.isLoading ? "Cargando expedientes…" : "Seleccionar expediente"}
              options={(projects.data ?? []).map((project) => ({
                value: project.id,
                label: `${project.project_code} · ${project.title}`,
                disabled: user.memberships.some((item) => item.project_id === project.id),
              }))}
            />
          </FormField>
          <FormField label="Papel en el expediente" required>
            <Select
              value={membershipRole}
              onChange={(event) => setMembershipRole(event.target.value as MembershipRole)}
              options={MEMBERSHIP_ROLES.map((key) => ({
                value: key,
                label: MEMBERSHIP_ROLE_LABELS[key],
              }))}
            />
          </FormField>
        </>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm text-danger"
        >
          <Icon name="error" size={18} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onDone} disabled={pending}>
          Cancelar
        </Button>
        <Button
          variant={action.kind === "removeRole" ? "danger" : "primary"}
          onClick={confirm}
          loading={pending}
          disabled={!ready}
        >
          Confirmar cambio
        </Button>
      </div>
    </div>
  );
}

function Notice({ tone, children }: { tone: "warning" | "danger"; children: ReactNode }) {
  const classes = tone === "danger" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning";
  return <p className={`rounded-xl p-3 text-sm ${classes}`}>{children}</p>;
}
