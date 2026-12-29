import type { LicenseStatus, LicenseType, ProjectPhase, ProjectType } from "@cde/shared";
import { useParams } from "react-router-dom";
import { CostasurLogo } from "../../brand/CostasurLogo";
import {
  LICENSE_STATUS_LABELS,
  LICENSE_TYPE_LABELS,
  licenseTone,
} from "../../features/control/labels";
import { CATEGORY_LABELS } from "../../features/documents/labels";
import { PHASE_LABELS, PROJECT_TYPE_LABELS } from "../../features/projects/labels";
import { useSealVerification } from "../../features/seal/api";
import { SealMark } from "../../features/seal/SealMark";
import { ApiError } from "../../lib/api";
import { EmptyState, ErrorState, Icon, SkeletonText, StatusBadge } from "../../ui";

const DATE = new Intl.DateTimeFormat("es-DO", { dateStyle: "long" });
// Hora de Casa de Campo, se abra donde se abra el QR.
const DATE_TIME = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "America/Santo_Domingo",
});
const day = (value: string) => DATE.format(new Date(`${value}T12:00:00`));

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-panel bg-canvas-sunken px-4 py-3">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-1 font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

/**
 * Página pública de verificación del QR de un plano sellado (U7). Sin sesión y sin datos
 * personales: dice qué plano es, si sigue vigente, su huella sha256 y el estado de la licencia.
 */
export default function VerifySealPage() {
  const { token = "" } = useParams();
  const query = useSealVerification(token);
  const data = query.data;

  return (
    <main className="min-h-dvh bg-canvas px-4 py-8">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <CostasurLogo height={44} />
          <h1 className="font-display text-2xl font-semibold text-ink">
            Verificación de plano sellado
          </h1>
          <p className="max-w-md text-sm text-muted">
            Esta página confirma qué plano aprobó Costasur y si sigue vigente. No muestra datos
            personales.
          </p>
        </header>

        <section
          className="rounded-panel border border-line bg-surface p-6"
          aria-label="Resultado de la verificación"
        >
          {query.isLoading ? (
            <SkeletonText lines={6} />
          ) : query.error instanceof ApiError && query.error.status === 404 ? (
            <EmptyState
              icon="gpp_bad"
              title="Sello no encontrado"
              description="El código no corresponde a ningún plano sellado del CDE. Compruebe que escaneó el QR del plano."
            />
          ) : query.error || !data ? (
            <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
          ) : (
            <div className="flex flex-col gap-5">
              <div
                className={
                  data.is_current
                    ? "flex items-start gap-3 rounded-panel bg-success-soft px-4 py-3 text-success"
                    : "flex items-start gap-3 rounded-panel bg-warning-soft px-4 py-3 text-warning"
                }
                role="status"
              >
                <Icon name={data.is_current ? "verified" : "history"} size={22} />
                <div>
                  <p className="font-semibold">
                    {data.is_current
                      ? `Versión vigente (v${data.version_number})`
                      : `Versión sustituida: v${data.version_number}`}
                  </p>
                  <p className="text-sm">
                    {data.is_current
                      ? "Es el plano aprobado que debe usarse en obra."
                      : data.current_version_number
                        ? `La versión vigente es la v${data.current_version_number}. No use este plano en obra.`
                        : "El plano ya no está vigente. No lo use en obra."}
                  </p>
                </div>
              </div>

              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <Fact label="Expediente">{data.project_code}</Fact>
                <Fact label="Propiedad">
                  {data.property_code}
                  {data.sector && ` · ${data.sector}`}
                </Fact>
                <Fact label="Plano">
                  {data.document_title} ·{" "}
                  {CATEGORY_LABELS[data.category as keyof typeof CATEGORY_LABELS] ?? data.category}
                </Fact>
                <Fact label="Trámite y fase">
                  {PROJECT_TYPE_LABELS[data.project_type as ProjectType] ?? data.project_type} ·{" "}
                  {PHASE_LABELS[data.phase as ProjectPhase] ?? data.phase}
                </Fact>
                <Fact label="Sellado">{DATE_TIME.format(new Date(data.sealed_at))}</Fact>
                <Fact label="Licencia">
                  {data.license ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span>
                        {LICENSE_TYPE_LABELS[data.license.license_type as LicenseType] ??
                          data.license.license_type}{" "}
                        {data.license.license_number}
                      </span>
                      <StatusBadge
                        size="sm"
                        tone={licenseTone(data.license.status as LicenseStatus)}
                        label={
                          LICENSE_STATUS_LABELS[data.license.status as LicenseStatus] +
                          (data.license.expires_at
                            ? ` · hasta ${day(data.license.expires_at)}`
                            : "")
                        }
                      />
                    </span>
                  ) : (
                    "Sin licencia emitida"
                  )}
                </Fact>
              </dl>

              <div className="rounded-panel bg-canvas-sunken px-4 py-3 text-sm">
                <p className="text-caption text-muted">Huella sha256 del archivo aprobado</p>
                <p className="mt-1 font-mono text-xs break-all text-ink">{data.checksum_sha256}</p>
                <p className="mt-2 text-caption text-muted">
                  La huella identifica el archivo original aprobado (sin el sello). Costasur puede
                  compararla con su copia.
                </p>
              </div>

              <SealMark className="self-center" />
              <p className="text-center text-caption text-muted">
                Sello en simulación: no es válido hasta que Costasur autorice el sello digital.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
