import type { DocumentWithCurrent } from "../documents/api";
import { cn, StatusBadge } from "../../ui";
import {
  disciplineDictamen,
  documentReviewStatus,
  SEAL_DEPARTMENT,
  type ReviewRow,
} from "./reviewStatus";

interface ReviewIndicatorsProps {
  document: DocumentWithCurrent | null;
  /** Revisiones del expediente; sin ellas (propietario) solo se muestra el sello. */
  reviews: ReviewRow[] | undefined;
  className?: string;
  /** Clases del dictamen de disciplina (la barra del visor lo muestra solo si hay sitio). */
  dictamenClassName?: string;
}

/**
 * Indicadores de revisión de la versión vigente, los mismos en la hoja, en la lista del
 * revisor y en el visor: el sello de Arquitectura y Diseño y, en los planos de disciplina, el
 * dictamen de su departamento (requisito del sello, 0083).
 */
export function ReviewIndicators({
  document,
  reviews,
  className,
  dictamenClassName,
}: ReviewIndicatorsProps) {
  const status = documentReviewStatus(document, reviews);
  const dictamen = disciplineDictamen(document, reviews);
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <span data-tip={`Sello de ${SEAL_DEPARTMENT}`}>
        <StatusBadge tone={status.tone} icon={status.icon} label={status.label} size="sm" />
      </span>
      {dictamen && (
        <span
          className={dictamenClassName}
          data-tip={dictamen.comment ?? `Dictamen de ${dictamen.department}`}
        >
          <StatusBadge
            tone={dictamen.tone}
            icon={dictamen.icon}
            label={`${dictamen.department}: ${dictamen.label}`}
            size="sm"
          />
        </span>
      )}
    </span>
  );
}
