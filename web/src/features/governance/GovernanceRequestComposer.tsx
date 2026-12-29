import type { GovernanceRequestType, RoleKey } from "@cde/shared";
import { useMemo, useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { ROLE_KEYS } from "../../lib/roles";
import { useSession } from "../../lib/session";
import { Button, FormField, Icon, Input, Select, Textarea, useToast } from "../../ui";
import { useProjectMembers } from "../calendar/api";
import { useProperties } from "../properties/api";
import { useCreateGovernanceRequest, useGovernanceUsers } from "./api";
import { departmentsFromUsers } from "./departments";
import { REQUEST_TYPE_LABELS, roleLabel } from "./labels";
import {
  ADMIN_ONLY_ROLES,
  buildRequestInput,
  canRequest,
  emptyDraft,
  type DraftErrors,
  type RequestDraft,
} from "./requests";

interface GovernanceRequestComposerProps {
  /** Expediente desde el que se pide (lo vincula y ofrece sus miembros como usuarios). */
  projectId?: string;
  /** Activo para una transferencia de titularidad. */
  propertyId?: string;
  defaultType?: GovernanceRequestType;
}

interface UserOption {
  id: string;
  label: string;
  isOwner: boolean;
}

/**
 * Solicitar intervención de Gobernanza (GovernanceRequestComposer del MVP). Lo usan Gobernanza y
 * los portales departamentales; la BD decide quién puede pedir cada tipo (app.can_request_governance).
 */
export function GovernanceRequestComposer({
  projectId,
  propertyId,
  defaultType = "role_assignment",
}: GovernanceRequestComposerProps) {
  const { profile, roleKeys, hasRole } = useSession();
  const viewer = { id: profile?.id ?? null, roleKeys };
  const governs = hasRole("gobernanza") || hasRole("admin_general");
  const toast = useToast();
  const create = useCreateGovernanceRequest();
  const [draft, setDraft] = useState<RequestDraft>(() => ({
    ...emptyDraft(defaultType),
    projectId: projectId ?? "",
    propertyId: propertyId ?? "",
  }));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  // Gobernanza ve el directorio completo; el resto, los miembros del expediente.
  const directory = useGovernanceUsers({}, governs);
  const members = useProjectMembers(!governs && projectId ? projectId : null);
  const properties = useProperties();

  const users = useMemo<UserOption[]>(() => {
    if (governs) {
      return (directory.data?.users ?? []).map((user) => ({
        id: user.id,
        label: `${user.display_name} · ${user.email}`,
        isOwner: user.roles.some((role) => role.is_active && role.role_key === "propietario"),
      }));
    }
    return (members.data ?? []).map((member) => ({
      id: member.user_id,
      label: member.display_name ?? member.email ?? "Miembro del expediente",
      isOwner: member.membership_role === "propietario",
    }));
  }, [governs, directory.data, members.data]);
  const departments = useMemo(
    () => (governs ? departmentsFromUsers(directory.data?.users ?? []) : []),
    [governs, directory.data],
  );

  // La intervención en un expediente se pide desde la ficha del expediente, no desde aquí.
  const allowedTypes = (Object.keys(REQUEST_TYPE_LABELS) as GovernanceRequestType[]).filter(
    (type) => type !== "intervention" && canRequest(viewer, type),
  );
  const set = <K extends keyof RequestDraft>(key: K, value: RequestDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  if (!allowedTypes.length) return null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const result = buildRequestInput(draft);
    if (result.errors) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    create.mutate(result.input, {
      onSuccess: () => {
        toast.show({
          tone: "success",
          title: "Solicitud enviada a Gobernanza",
          description: "Queda pendiente hasta que otra persona de Gobernanza la resuelva.",
        });
        setDraft({
          ...emptyDraft(draft.requestType),
          projectId: projectId ?? "",
          propertyId: propertyId ?? "",
        });
      },
      onError: (reason) => {
        const message = errorMessage(reason, "No se pudo enviar la solicitud.");
        setServerError(message);
        toast.show({ tone: "error", title: "Solicitud no enviada", description: message });
      },
    });
  };

  const type = draft.requestType;
  const ownerOptions = users.filter((user) => user.isOwner);

  return (
    <section className="rounded-panel border border-dashed border-accent/40 bg-accent-soft/40 p-5 md:p-6">
      <div className="flex items-start gap-3">
        <Icon name="forward_to_inbox" className="text-accent" />
        <div>
          <h2 className="font-semibold text-ink">Solicitar intervención de Gobernanza</h2>
          <p className="mt-1 text-sm text-muted">
            La decisión y el usuario no se activan hasta que Gobernanza la revise. Nadie aprueba su
            propia solicitud.
          </p>
        </div>
      </div>
      <form onSubmit={submit} className="mt-5 grid gap-4 md:grid-cols-2" noValidate>
        <FormField label="Tipo" required>
          <Select
            value={type}
            onChange={(event) => {
              setErrors({});
              set("requestType", event.target.value as GovernanceRequestType);
            }}
            options={allowedTypes.map((value) => ({
              value,
              label: REQUEST_TYPE_LABELS[value],
            }))}
          />
        </FormField>

        {type !== "ownership_transfer" && (
          <FormField
            label="Rol solicitado"
            required={type === "role_assignment"}
            error={errors.targetRole}
            hint={
              hasRole("admin_general")
                ? undefined
                : "Administración y Gobernanza solo los concede el Administrador General."
            }
          >
            <Select
              value={draft.targetRole}
              onChange={(event) => set("targetRole", event.target.value as RoleKey | "")}
              placeholder={type === "new_user" ? "Sin rol inicial" : "Seleccionar rol"}
              options={ROLE_KEYS.map((key) => ({
                value: key,
                label: ADMIN_ONLY_ROLES.includes(key)
                  ? `${roleLabel(key)} (aprueba el Administrador)`
                  : roleLabel(key),
              }))}
            />
          </FormField>
        )}

        {type === "new_user" && (
          <>
            <FormField label="Correo del usuario" required error={errors.targetEmail}>
              <Input
                type="email"
                value={draft.targetEmail}
                onChange={(event) => set("targetEmail", event.target.value)}
                placeholder="usuario@costasur.com"
                autoComplete="off"
              />
            </FormField>
            <FormField label="Nombre" required error={errors.targetDisplayName}>
              <Input
                value={draft.targetDisplayName}
                onChange={(event) => set("targetDisplayName", event.target.value)}
                placeholder="Nombre del usuario"
              />
            </FormField>
          </>
        )}

        {type === "role_assignment" && (
          <FormField label="Usuario" required error={errors.targetUserId}>
            <Select
              value={draft.targetUserId}
              onChange={(event) => set("targetUserId", event.target.value)}
              placeholder={users.length ? "Seleccionar usuario" : "Sin usuarios disponibles"}
              options={users.map((user) => ({ value: user.id, label: user.label }))}
            />
          </FormField>
        )}

        {type !== "ownership_transfer" && departments.length > 0 && (
          <FormField label="Departamento">
            <Select
              value={draft.departmentId}
              onChange={(event) => set("departmentId", event.target.value)}
              placeholder="Sin departamento específico"
              options={departments.map((item) => ({ value: item.id, label: item.label }))}
            />
          </FormField>
        )}

        {type === "ownership_transfer" && (
          <>
            <FormField label="Activo" required error={errors.propertyId}>
              <Select
                value={draft.propertyId}
                onChange={(event) => set("propertyId", event.target.value)}
                placeholder="Seleccionar activo"
                options={(properties.data ?? []).map((property) => ({
                  value: property.id,
                  label: `${property.property_code} · ${property.name}`,
                }))}
              />
            </FormField>
            <FormField
              label="Nuevo titular"
              required
              error={errors.targetUserId}
              hint="Debe ser un usuario activo con rol propietario."
            >
              <Select
                value={draft.targetUserId}
                onChange={(event) => set("targetUserId", event.target.value)}
                placeholder={ownerOptions.length ? "Seleccionar propietario" : "Sin propietarios"}
                options={ownerOptions.map((user) => ({ value: user.id, label: user.label }))}
              />
            </FormField>
          </>
        )}

        <FormField label="Detalle / validación" className="md:col-span-2">
          <Textarea
            value={draft.notes}
            onChange={(event) => set("notes", event.target.value)}
            rows={2}
            placeholder="Indica la propiedad, el expediente o la validación correspondiente"
          />
        </FormField>

        {serverError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm text-danger md:col-span-2"
          >
            <Icon name="error" size={18} className="mt-0.5 shrink-0" />
            {serverError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <p className="text-caption text-muted">
            Expediente: {projectId ? "vinculado" : "sin expediente"} · Activo:{" "}
            {draft.propertyId ? "vinculado" : "sin activo"}
          </p>
          <Button type="submit" icon="send" loading={create.isPending}>
            Enviar a Gobernanza
          </Button>
        </div>
      </form>
    </section>
  );
}
