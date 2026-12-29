import type { ClosureCertificateData, ProjectType } from "@cde/shared";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { CostasurLogo } from "../../brand/CostasurLogo";
import { PROJECT_TYPE_LABELS } from "../../features/projects/labels";
import { api, ApiError } from "../../lib/api";
import { EmptyState, ErrorState, Icon, SkeletonText } from "../../ui";

const DATE = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "long",
  timeZone: "America/Santo_Domingo",
});

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-panel bg-canvas-sunken px-4 py-3">
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="mt-1 font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

/**
 * Verificación pública del QR del Certificado de Terminación de Obra (0084). Sin sesión y sin
 * datos del propietario: la propiedad, el expediente, quién firmó y cuándo.
 */
export default function VerifyCertificatePage() {
  const { token = "" } = useParams();
  const query = useQuery({
    queryKey: ["verificar", "certificado", token],
    queryFn: () => api.get<ClosureCertificateData>(`/api/verificar/certificado/${token}`),
    retry: false,
  });
  const data = query.data;

  return (
    <main className="min-h-dvh bg-canvas px-4 py-8">
      <div className="mx-auto flex max-w-2xl flex-col gap-6">
        <header className="flex flex-col items-center gap-3 text-center">
          <CostasurLogo height={44} />
          <h1 className="font-display text-2xl font-semibold text-ink">
            Verificación de Certificado de Terminación de Obra
          </h1>
          <p className="max-w-md text-sm text-muted">
            Esta página confirma que Costasur emitió el certificado. No muestra datos personales.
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
              title="Certificado no encontrado"
              description="El código no corresponde a ningún certificado emitido por el CDE."
            />
          ) : query.error || !data ? (
            <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
          ) : (
            <div className="flex flex-col gap-5">
              <div
                className="flex items-start gap-3 rounded-panel bg-success-soft px-4 py-3 text-success"
                role="status"
              >
                <Icon name="verified" />
                <p className="text-sm font-semibold">
                  Certificado {data.number} válido: la obra quedó terminada y archivada el{" "}
                  {DATE.format(new Date(data.issued_at))}.
                </p>
              </div>
              <dl className="grid gap-3 md:grid-cols-2">
                <Fact label="Propiedad">
                  {data.property_name} ({data.property_code})
                </Fact>
                <Fact label="Sector">{data.sector ?? "—"}</Fact>
                <Fact label="Expediente">{data.project_code}</Fact>
                <Fact label="Tipo de obra">
                  {PROJECT_TYPE_LABELS[data.project_type as ProjectType] ?? data.project_type}
                </Fact>
                <Fact label="Inspector de Control de Obras">{data.inspector_name ?? "—"}</Fact>
                <Fact label="Jefe de Control de Obras">{data.head_name ?? "—"}</Fact>
              </dl>
              <p className="text-caption text-muted">
                Simulación del CDE (TFM): este certificado no tiene validez legal.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
