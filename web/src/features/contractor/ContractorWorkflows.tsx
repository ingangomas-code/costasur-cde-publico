import type { Project } from "@cde/shared";
import { useState } from "react";
import { DocumentCenter } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { PHASE_LABELS } from "../projects/labels";
import { useProjectRequests } from "../works/api";
import { cn, Icon } from "../../ui";
import { WorkflowForm } from "./WorkflowForm";
import { WorkLogPanel } from "./WorkLogPanel";
import { blockedReason, contractorGates, type ContractorAction } from "./workflow";

const ACTIONS: { action: ContractorAction; icon: string; label: string }[] = [
  { action: "inicio_obra", icon: "play_circle", label: "Solicitar Inicio de Obra" },
  { action: "inspeccion", icon: "fact_check", label: "Solicitar Inspección" },
  { action: "bitacora", icon: "edit_note", label: "Añadir a Bitácora" },
  { action: "incidencia", icon: "report", label: "Reportar Incidencia" },
];

/**
 * «Flujos persistentes / Operaciones del contratista» del MVP (ContractorWorkflows). Con el
 * visor del expediente (ADR 0021), la bitácora va en «Historial» y los documentos en el visor:
 * `withLog` y `withDocuments` los quitan de aquí.
 */
export function ContractorWorkflows({
  project,
  withLog = true,
  withDocuments = true,
}: {
  project: Project;
  withLog?: boolean;
  withDocuments?: boolean;
}) {
  const requests = useProjectRequests(project.id);
  const gates = contractorGates(project.phase, requests.data);
  const [active, setActive] = useState<ContractorAction | null>(null);
  const startReason = blockedReason("inicio_obra", gates);

  return (
    <div className="space-y-8">
      <section className="rounded-panel border border-line bg-surface p-6">
        <SectionTitle
          eyebrow="Obra"
          title="Operaciones del contratista"
          aside={
            <span className="rounded-full bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent-strong">
              {PHASE_LABELS[project.phase]}
            </span>
          }
        />
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {ACTIONS.map(({ action, icon, label }) => (
            <WorkflowButton
              key={action}
              icon={icon}
              label={label}
              disabled={!gates[action] || requests.isLoading}
              title={blockedReason(action, gates) ?? undefined}
              active={active === action}
              onClick={() => setActive(action)}
            />
          ))}
        </div>
        {startReason && project.phase !== "obra_activa" && (
          <p className="mt-4 text-caption text-muted">{startReason}</p>
        )}
        {active && gates[active] && (
          <WorkflowForm
            key={active}
            projectId={project.id}
            action={active}
            onClose={() => setActive(null)}
          />
        )}
      </section>

      {withLog && <WorkLogPanel projectId={project.id} />}

      {withDocuments && (
        <DocumentCenter projectId={project.id} title="Planos y documentos del expediente" />
      )}
    </div>
  );
}

function WorkflowButton({
  icon,
  label,
  disabled,
  title,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  disabled: boolean;
  title?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-panel border bg-canvas-sunken p-4 text-left transition-colors",
        "hover:border-accent/40 hover:bg-accent-soft/40 disabled:cursor-not-allowed disabled:opacity-45",
        active ? "border-accent/50 bg-accent-soft/40" : "border-line-strong",
      )}
    >
      <Icon name={icon} className="text-accent" />
      <span className="text-sm font-semibold text-ink">{label}</span>
      <Icon name={disabled ? "lock" : "arrow_forward"} size={18} className="ml-auto text-muted" />
    </button>
  );
}
