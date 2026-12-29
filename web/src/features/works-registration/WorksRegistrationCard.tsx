import type { ProjectPhase } from "@cde/shared";
import { errorMessage } from "../../lib/api";
import { Button, ErrorState, SkeletonText, StatusBadge, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useIssueLicense, useWorksRegistration } from "./api";
import { formatDay, type RegistrationAudience } from "./labels";
import { RegistrationAcceptance } from "./RegistrationAcceptance";
import { RegistrationChecks } from "./RegistrationChecks";
import { RegistrationDataForm } from "./RegistrationDataForm";
import { RegistrationEvidence } from "./RegistrationEvidence";

interface Props {
  projectId: string;
  phase: ProjectPhase;
  audience: RegistrationAudience;
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6" aria-label={title}>
      <h3 className="mb-3 text-sm font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

/**
 * Registro de Obra 01.05 con doble aceptación (R3.1). En inicio de obra: el contratista llena los
 * datos, propietario y contratista aceptan, Control de Obras verifica y emite la licencia a 12
 * meses. Después queda como ficha de consulta.
 */
export function WorksRegistrationCard({ projectId, phase, audience }: Props) {
  const toast = useToast();
  const query = useWorksRegistration(projectId);
  const issue = useIssueLicense(projectId);
  const status = query.data;
  const open = phase === "inicio_obra";
  const party = audience === "propietario" || audience === "contratista";
  const ready = status ? status.missing.length === 0 : false;

  // Fuera de inicio de obra solo se muestra si hubo registro (los anteriores a R3.1 no lo tienen).
  if (!open && !status?.registration) return null;

  const onIssue = () =>
    void issue.mutateAsync().then(
      ({ license }) =>
        toast.show({
          tone: "success",
          title: `Licencia ${license.license_number} emitida`,
          description: `Vence el ${formatDay(license.expires_at)}. La obra queda activa.`,
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible emitir la licencia",
          description: errorMessage(error),
        }),
    );

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Registro de Obra"
    >
      <SectionTitle
        eyebrow="Inicio de obra · Formulario 01.05"
        title="Registro de Obra"
        aside={
          status &&
          (status.registration?.license_id ? (
            <StatusBadge size="sm" tone="success" icon="verified" label="Licencia emitida" />
          ) : (
            <StatusBadge
              size="sm"
              tone={ready ? "success" : "warning"}
              icon={ready ? "task_alt" : "pending_actions"}
              label={ready ? "Listo para la licencia" : `Faltan ${status.missing.length}`}
            />
          ))
        }
      />
      {query.isLoading ? (
        <div className="mt-4">
          <SkeletonText lines={5} />
        </div>
      ) : query.error || !status ? (
        <div className="mt-4">
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        </div>
      ) : (
        <>
          {open && !status.contractor_assigned && (
            <p className="mt-3 rounded-panel bg-warning-soft px-4 py-3 text-sm text-warning">
              {audience === "propietario"
                ? "Primero autorice a su contratista: él llena el Registro de Obra."
                : "El propietario aún no ha autorizado al contratista."}
            </p>
          )}
          <Part title="Datos de la obra">
            <RegistrationDataForm
              projectId={projectId}
              status={status}
              canEdit={open && audience === "contratista" && status.contractor_assigned}
            />
          </Part>
          <Part title="Tasa y cronograma">
            <RegistrationEvidence projectId={projectId} status={status} canUpload={open && party} />
          </Part>
          <Part title="Compromisos y aceptación">
            <RegistrationAcceptance
              projectId={projectId}
              status={status}
              audience={audience}
              open={open && status.contractor_assigned}
            />
          </Part>
          <Part title="Control de Obras">
            <RegistrationChecks
              projectId={projectId}
              status={status}
              canRecord={open && audience === "control"}
            />
          </Part>

          {open && (
            <div className="mt-6 rounded-panel bg-canvas-sunken px-4 py-4">
              {status.missing.length > 0 ? (
                <>
                  <p className="text-sm font-semibold text-ink">Falta para emitir la licencia</p>
                  <ul
                    className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-muted"
                    aria-label="Pendientes del registro"
                  >
                    {status.missing.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-ink">
                  Todo completo: Control de Obras puede emitir la licencia ({status.validity_months}{" "}
                  meses).
                </p>
              )}
              {audience === "control" && (
                <Button
                  className="mt-3"
                  variant="confirm"
                  onClick={onIssue}
                  disabled={!ready || issue.isPending}
                >
                  {issue.isPending ? "Emitiendo…" : "Emitir licencia e iniciar obra"}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
