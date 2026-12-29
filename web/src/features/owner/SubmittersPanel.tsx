import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Icon, StatusBadge, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useSetSubmitters, type ProjectMember } from "../projects/api";

const ROLE_LABEL: Record<string, string> = {
  arquitecto: "Arquitecto",
  contratista: "Contratista",
  propietario: "Propietario (usted)",
};

/** Miembros que pueden tramitar: arquitecto, contratista o el propio propietario, activos. */
export function submitterCandidates(members: ProjectMember[]): ProjectMember[] {
  return members.filter(
    (member) => member.status === "active" && member.membership_role in ROLE_LABEL,
  );
}

/**
 * «Quién somete» (R1.4). El tramitador no es un rol nuevo: es quien sube y somete los planos.
 * Puede ser el arquitecto, el contratista o el propio propietario, uno o dos a la vez.
 * La regla vive en app.set_project_submitters; aquí solo se refleja.
 */
export function SubmittersPanel({
  projectId,
  members,
}: {
  projectId: string;
  members: ProjectMember[];
}) {
  const toast = useToast();
  const save = useSetSubmitters(projectId);
  const candidates = submitterCandidates(members);
  const current = candidates.filter((member) => member.can_submit).map((member) => member.user_id);
  const [selected, setSelected] = useState<string[]>(current);
  // Si los datos cambian (p. ej. la autorización activa al arquitecto), la selección los sigue.
  const currentKey = current.join(",");
  const [shownKey, setShownKey] = useState(currentKey);
  if (shownKey !== currentKey) {
    setShownKey(currentKey);
    setSelected(current);
  }
  const changed =
    selected.length !== current.length || selected.some((id) => !current.includes(id));

  const toggle = (userId: string) =>
    setSelected((list) =>
      list.includes(userId)
        ? list.filter((id) => id !== userId)
        : list.length < 2
          ? [...list, userId]
          : list,
    );

  const submit = () =>
    save.mutate(
      { userIds: selected },
      {
        onSuccess: () =>
          toast.show({
            tone: "success",
            title: "Tramitador actualizado",
            description: "Solo quien tramita puede subir y someter los planos del expediente.",
          }),
        onError: (error) =>
          toast.show({
            tone: "error",
            title: "No fue posible cambiar el tramitador",
            description: errorMessage(error),
          }),
      },
    );

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <div className="flex items-start gap-3">
        <Icon name="assignment_ind" size={30} className="text-accent" />
        <div className="min-w-0 flex-1">
          <SectionTitle eyebrow="Quién somete" title="Tramitador del expediente" />
          <p className="mt-2 text-sm text-muted">
            Elija quién sube y somete los planos ante Costasur: su arquitecto, su contratista o
            usted mismo. Pueden ser dos personas. Su profesional somete dentro del alcance que usted
            autorizó; usted, siempre.
          </p>
        </div>
      </div>

      {candidates.length === 0 ? (
        <p className="mt-5 rounded-xl bg-canvas-sunken px-4 py-3 text-sm text-muted">
          Cuando su arquitecto esté habilitado podrá elegir aquí quién tramita.
        </p>
      ) : (
        <fieldset className="mt-5 space-y-2">
          <legend className="sr-only">Tramitadores (máximo dos)</legend>
          {candidates.map((member) => {
            const checked = selected.includes(member.user_id);
            const disabled = !checked && selected.length >= 2;
            return (
              <label
                key={member.id}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-panel bg-canvas-sunken px-4 py-3 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(member.user_id)}
                    className="h-4 w-4 accent-brand"
                  />
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">
                      {member.display_name ?? "Miembro del expediente"}
                    </span>
                    <span className="block text-caption text-muted">
                      {ROLE_LABEL[member.membership_role]}
                    </span>
                  </span>
                </span>
                {member.can_submit && (
                  <StatusBadge tone="success" label="Tramita" size="sm" className="shrink-0" />
                )}
              </label>
            );
          })}
        </fieldset>
      )}

      {candidates.length > 0 && (
        <div className="mt-5 flex justify-end">
          <Button onClick={submit} loading={save.isPending} disabled={!changed || !selected.length}>
            {save.isPending ? "Guardando…" : "Guardar tramitador"}
          </Button>
        </div>
      )}
    </section>
  );
}
