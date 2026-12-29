import type { ProjectPhase } from "@cde/shared";
import { Icon } from "../../ui";
import { PHASE_NEXT_STEP } from "../projects/labels";
import { useWorksRegistration } from "../works-registration/api";

/**
 * «Siguiente paso» del propietario. En inicio de obra le dice qué le toca a ÉL (autorizar a su
 * contratista o aceptar el Registro de Obra 01.05) con un enlace a la tarjeta; en el resto de
 * fases, el paso general del trámite.
 */
export function OwnerNextStep({ projectId, phase }: { projectId: string; phase: ProjectPhase }) {
  if (phase === "inicio_obra") return <WorksStartStep projectId={projectId} />;
  return <p className="mt-2 text-sm leading-6 text-ink">{PHASE_NEXT_STEP[phase]}</p>;
}

function WorksStartStep({ projectId }: { projectId: string }) {
  const status = useWorksRegistration(projectId);
  const data = status.data;
  if (!data)
    return <p className="mt-2 text-sm leading-6 text-ink">{PHASE_NEXT_STEP.inicio_obra}</p>;

  const reg = data.registration;
  let todo: { text: string; anchor: string; label: string } | null = null;
  if (!data.contractor_assigned) {
    todo = {
      text: "Autorice a su contratista para que pueda llenar el Registro de Obra.",
      anchor: "#contratista",
      label: "Autorizar contratista",
    };
  } else if (reg?.contractor_accepted_at && !reg.owner_accepted_at) {
    todo = {
      text: "Su contratista aceptó el Registro de Obra 01.05: revíselo y acéptelo usted.",
      anchor: "#registro-obra",
      label: "Aceptar el Registro de Obra",
    };
  }

  if (!todo) {
    const waiting = !reg?.contractor_accepted_at
      ? "Su contratista llena y acepta el Registro de Obra 01.05; después lo acepta usted."
      : "Control de Obras revisa el Registro de Obra y emite la licencia.";
    return <p className="mt-2 text-sm leading-6 text-ink">{waiting}</p>;
  }
  return (
    <div className="mt-2">
      <p className="text-sm leading-6 font-semibold text-ink">Le toca: {todo.text}</p>
      <a
        href={todo.anchor}
        className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-accent-strong hover:underline"
      >
        {todo.label}
        <Icon name="arrow_downward" size={16} />
      </a>
    </div>
  );
}
