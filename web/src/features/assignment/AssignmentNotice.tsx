import { Icon } from "../../ui";
import { letterUrl, useAssignment } from "./api";

const ROLE = { arquitecto: "arquitecto", contratista: "contratista" } as const;

/** Enlace a la carta de autorización que generó el CDE al abrir el proyecto. */
export function LetterLink({ projectId }: { projectId: string }) {
  return (
    <a
      href={letterUrl(projectId)}
      className="inline-flex items-center gap-2 text-sm font-semibold text-accent-strong hover:underline"
    >
      <Icon name="description" size={18} />
      Descargar la carta de autorización
    </a>
  );
}

/**
 * Lo que ve el propietario en la autorización inicial (0085): al abrir el proyecto ya autorizó a
 * su profesional; el CDE generó la carta y solo falta que el profesional acepte el encargo.
 * Devuelve null si no hay un encargo generado en el CDE (expedientes anteriores o por carta).
 */
export function AssignmentNotice({ projectId }: { projectId: string }) {
  const query = useAssignment(projectId);
  const data = query.data;
  if (!data || !data.status || data.status === "revocada") return null;
  const role = data.professional_role ? ROLE[data.professional_role] : "profesional";

  if (data.status === "rechazada") {
    return (
      <div className="space-y-2 rounded-panel bg-warning-soft px-4 py-3 text-sm text-warning">
        <p className="font-semibold">
          {data.professional_name ?? "El profesional"} no aceptó el encargo.
        </p>
        <p>
          Puede desistir de este trámite (más abajo) y abrirlo otra vez con otro arquitecto o
          contratista.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3 rounded-panel bg-success-soft px-4 py-3 text-sm text-success">
        <Icon name="verified" className="mt-0.5 shrink-0" />
        <p>
          Al abrir el proyecto autorizó a <strong>{data.professional_name}</strong> como {role}. El
          CDE generó la carta de autorización con esos datos: no tiene que llenar nada más.
        </p>
      </div>
      {data.status === "pendiente" && (
        <p className="text-sm text-muted">
          Esperando que {data.professional_name} acepte el encargo. En cuanto lo acepte, el
          expediente pasa a la fase siguiente.
        </p>
      )}
      <LetterLink projectId={projectId} />
    </div>
  );
}
