import type { DocumentCategory } from "@cde/shared";
import { cn, Icon } from "../../ui";
import { CATEGORY_LABELS } from "../documents/labels";
import { useStageMissing } from "./api";
import { PHASE_LABELS } from "./labels";

const STAGES_WITH_PACKAGE = new Set(["anteproyecto", "planos_tecnicos"]);

/** La BD nombra la categoría por su clave («arquitectonico»): se muestra su nombre legible. */
export function readableItem(item: string): string {
  return item.replace(/categoría ([a-z_]+)/, (match, key: string) => {
    const label = CATEGORY_LABELS[key as DocumentCategory];
    return label ? `categoría «${label}»` : match;
  });
}

/**
 * «Para cerrar la etapa»: lo que falta para que el anteproyecto o los planos técnicos avancen.
 * La etapa se cierra sola en la BD cuando no falta nada (0012). Solo equipo interno: al
 * propietario la API le responde 404 y el componente no se muestra.
 */
export function StageChecklist({
  projectId,
  className,
}: {
  projectId: string;
  className?: string;
}) {
  const stage = useStageMissing(projectId);
  if (!stage.data || !STAGES_WITH_PACKAGE.has(stage.data.phase)) return null;
  const { phase, missing } = stage.data;
  const titleId = `stage-checklist-${projectId}`;

  return (
    <section
      aria-labelledby={titleId}
      className={cn("rounded-panel border border-line bg-surface p-5 md:p-6", className)}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
            missing.length ? "bg-warning-soft text-warning" : "bg-success-soft text-success",
          )}
        >
          <Icon name={missing.length ? "checklist" : "task_alt"} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-caption text-muted">Cierre de etapa</p>
          <h3 id={titleId} className="font-display text-title text-ink">
            Para cerrar {PHASE_LABELS[phase].toLowerCase()}
          </h3>
          {missing.length ? (
            <ul className="mt-3 space-y-1.5">
              {missing.map((item) => (
                <li key={item} className="flex items-start gap-2 text-sm text-ink-soft">
                  <Icon name="radio_button_unchecked" size={16} className="mt-0.5 text-warning" />
                  <span>{readableItem(item)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-success">
              Paquete completo: la etapa avanzará con la próxima aprobación.
            </p>
          )}
          <p className="mt-3 text-caption text-muted">
            La etapa avanza sola cuando no falta nada. Los requisitos mínimos por tipo de obra los
            define Gobernanza.
          </p>
        </div>
      </div>
    </section>
  );
}
