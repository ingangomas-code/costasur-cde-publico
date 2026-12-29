import { useState } from "react";
import { Button, ErrorState, SkeletonText, StatusBadge } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useLicenseValidity } from "./api";
import { ExtensionRequestForm } from "./ExtensionRequestForm";
import {
  EXTENSION_STATUS,
  formatDay,
  validityText,
  validityTone,
  type ValidityAudience,
} from "./labels";

/**
 * Vigencia de la licencia de obra (R3.3): días que quedan, avisos a 60/30/15 días y la prórroga
 * (antes del vencimiento, con cronograma nuevo). El propietario y el contratista la piden; el
 * Directorio de Planificación la decide.
 */
export function LicenseValidityCard({
  projectId,
  audience,
}: {
  projectId: string;
  audience: ValidityAudience;
}) {
  const query = useLicenseValidity(projectId);
  const [asking, setAsking] = useState(false);
  const status = query.data;
  // Sin licencia de obra (expedientes anteriores al registro, trámites sin licencia): nada.
  if (status && !status.license) return null;

  const license = status?.license;
  const pending = status?.extensions.some((e) => e.status === "pendiente") ?? false;
  const canAsk =
    (audience === "propietario" || audience === "contratista") &&
    license?.status === "issued" &&
    (license.days_left ?? -1) >= 0 &&
    !pending;

  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Vigencia de la licencia"
    >
      <SectionTitle
        eyebrow="Licencia de obra"
        title="Vigencia y prórroga"
        aside={
          license && (
            <StatusBadge
              size="sm"
              tone={validityTone(license.days_left, license.status)}
              label={validityText(license.days_left, license.status)}
            />
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !status || !license ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Licencia</dt>
                <dd className="mt-1 font-semibold text-ink">{license.license_number}</dd>
              </div>
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Vence</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {license.expires_at ? formatDay(license.expires_at) : "Sin fecha"}
                </dd>
              </div>
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Avisos</dt>
                <dd className="mt-1 font-semibold text-ink">
                  A {status.thresholds.join(", ")} días del vencimiento
                </dd>
              </div>
            </dl>

            {status.extensions.length > 0 && (
              <ul className="mt-4 divide-y divide-line" aria-label="Prórrogas">
                {status.extensions.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-ink">
                        Hasta el {formatDay(e.requested_until)} (antes {formatDay(e.previous_until)}
                        )
                      </p>
                      <p className="text-caption text-muted">{e.reason}</p>
                      {e.decision_note && (
                        <p className="mt-1 text-caption text-muted">
                          Directorio: {e.decision_note}
                        </p>
                      )}
                    </div>
                    <StatusBadge
                      size="sm"
                      tone={EXTENSION_STATUS[e.status].tone}
                      label={EXTENSION_STATUS[e.status].label}
                    />
                  </li>
                ))}
              </ul>
            )}

            {canAsk && !asking && (
              <Button
                className="mt-4"
                variant="secondary"
                size="sm"
                onClick={() => setAsking(true)}
              >
                Pedir prórroga
              </Button>
            )}
            {canAsk && asking && <ExtensionRequestForm projectId={projectId} status={status} />}
            {(audience === "propietario" || audience === "contratista") &&
              license.status !== "issued" && (
                <p className="mt-4 text-caption text-muted">
                  La prórroga se pide antes del vencimiento. Con la licencia vencida, comuníquese
                  con Control de Obras.
                </p>
              )}
          </>
        )}
      </div>
    </section>
  );
}
