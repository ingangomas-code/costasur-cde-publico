import type { ProjectPhase } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Icon, Input, StatusBadge, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useAuthorizeContractor, type ProjectMember } from "../projects/api";

/** La BD (app.authorize_contractor) solo lo permite en inicio de obra; la UI lo refleja. */
export function canAuthorizeContractor(phase: ProjectPhase): boolean {
  return phase === "inicio_obra";
}

interface ContractorAuthorizationPanelProps {
  projectId: string;
  phase: ProjectPhase;
  members: ProjectMember[];
}

/** «Autorizar contratista» del MVP (ContractorAuthorizationPanel), solo para el propietario. */
export function ContractorAuthorizationPanel({
  projectId,
  phase,
  members,
}: ContractorAuthorizationPanelProps) {
  const toast = useToast();
  const authorize = useAuthorizeContractor(projectId);
  const [email, setEmail] = useState("");
  const enabled = canAuthorizeContractor(phase);
  const contractors = members.filter(
    (member) => member.membership_role === "contratista" && member.status !== "revoked",
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const contractorEmail = email.trim();
    if (!enabled || !contractorEmail) return;
    authorize.mutate(
      { contractorEmail },
      {
        onSuccess: () => {
          setEmail("");
          toast.show({
            tone: "success",
            title: "Contratista autorizado",
            description: "Ahora llena el Registro de Obra (01.05) desde su portal.",
          });
        },
        onError: (error) =>
          toast.show({
            tone: "error",
            title: "No fue posible autorizar al contratista",
            description: errorMessage(error),
          }),
      },
    );
  };

  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <div className="flex items-start gap-3">
        <Icon name="engineering" size={30} className="text-accent" />
        <div className="min-w-0 flex-1">
          <SectionTitle eyebrow="Autorización de ejecución" title="Autorizar contratista" />
          {!enabled && !phaseIndexAfterStart(phase) && (
            <p className="mt-2 text-sm text-muted">
              Disponible en inicio de obra, cuando el trámite esté aprobado.
            </p>
          )}
        </div>
      </div>

      {contractors.length > 0 && (
        <ul className="mt-5 space-y-2">
          {contractors.map((member) => (
            <li
              key={member.id}
              className="flex items-center justify-between gap-3 rounded-panel bg-canvas-sunken px-4 py-3 text-sm"
            >
              <span className="flex min-w-0 flex-col font-medium text-ink sm:flex-row sm:gap-2">
                {member.display_name}
                {member.email && (
                  <span className="truncate font-normal text-muted" title={member.email}>
                    {member.email}
                  </span>
                )}
              </span>
              <StatusBadge
                className="shrink-0"
                tone={member.status === "active" ? "success" : "warning"}
                label={member.status === "active" ? "Autorizado" : "Pendiente"}
                size="sm"
              />
            </li>
          ))}
        </ul>
      )}

      {!enabled ? (
        <p className="mt-5 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
          {phaseIndexAfterStart(phase)
            ? "La obra ya fue autorizada: el contratista se gestiona con Control de Obras."
            : "La autorización estará disponible después de la aprobación completa de planos técnicos."}
        </p>
      ) : (
        <form onSubmit={submit} className="mt-5 flex flex-col gap-3 md:flex-row md:items-end">
          <FormField label="Correo del contratista" required className="flex-1">
            <Input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="contratista@costasur.com"
            />
          </FormField>
          <Button type="submit" loading={authorize.isPending} disabled={!email.trim()}>
            {authorize.isPending ? "Autorizando…" : "Autorizar contratista"}
          </Button>
        </form>
      )}
    </section>
  );
}

function phaseIndexAfterStart(phase: ProjectPhase): boolean {
  return ["obra_activa", "cierre", "archivo"].includes(phase);
}
