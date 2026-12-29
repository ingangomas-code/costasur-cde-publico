import type { WorksRegistrationStatus } from "@cde/shared";
import { useQueryClient } from "@tanstack/react-query";
import { DocumentUploadButton } from "../documents";
import { registrationKey } from "./api";
import { CheckRow } from "./CheckRow";
import { rd } from "./labels";

interface Props {
  projectId: string;
  status: WorksRegistrationStatus;
  canUpload: boolean;
}

/** Tasa de licencia (monto de referencia, con comprobante) y cronograma de construcción. */
export function RegistrationEvidence({ projectId, status, canUpload }: Props) {
  const queryClient = useQueryClient();
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: registrationKey(projectId) });
  return (
    <ul className="divide-y divide-line" aria-label="Tasa y cronograma">
      <CheckRow
        done={status.has_fee_receipt}
        title={`Tasa de licencia de obra · ${rd.format(status.fee_reference_rd)}`}
        detail="Monto de referencia: el pago se hace a Costasur fuera del CDE; aquí se guarda el comprobante."
        action={
          canUpload && (
            <DocumentUploadButton
              projectId={projectId}
              category="comprobante_tasa"
              fixedTitle="Comprobante de la tasa de licencia"
              label={status.has_fee_receipt ? "Subir otro comprobante" : "Subir comprobante"}
              onUploaded={refresh}
            />
          )
        }
      />
      <CheckRow
        done={status.has_schedule}
        title="Cronograma de construcción"
        detail="Plan de la obra dentro del plazo de la licencia."
        action={
          canUpload && (
            <DocumentUploadButton
              projectId={projectId}
              category="cronograma"
              fixedTitle="Cronograma de construcción"
              label={status.has_schedule ? "Subir otra versión" : "Subir cronograma"}
              onUploaded={refresh}
            />
          )
        }
      />
    </ul>
  );
}
