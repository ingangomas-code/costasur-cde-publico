import type { ProjectPermit, ProjectPhase } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, cn, ErrorState, FormField, Icon, Input, SkeletonText, useToast } from "../../ui";
import { DocumentUploadButton } from "../documents";
import { SectionTitle } from "../portal/PageLayout";
import { useDeclareExecutiveAreas, useExecutiveAreas, usePermits, useSetPermit } from "./api";

const AFTER_TECHNICAL: ProjectPhase[] = ["planos_tecnicos", "inicio_obra", "obra_activa", "cierre"];

/** Una sola regla para todas las pantallas: programa de áreas en la vía mayor desde planos técnicos. */
export function showsExecutiveAreas(project: { procedure_track: string; phase: ProjectPhase }) {
  return project.procedure_track === "mayor" && AFTER_TECHNICAL.includes(project.phase);
}

/** Permisos de instituciones: desde planos técnicos hasta el cierre. */
export function showsPermits(project: { procedure_track: string; phase: ProjectPhase }) {
  // Licencia del MIVHED, no objeción del Ayuntamiento y permiso ambiental: solo la vía mayor.
  return project.procedure_track === "mayor" && AFTER_TECHNICAL.includes(project.phase);
}

const m2 = new Intl.NumberFormat("es-DO", { maximumFractionDigits: 2 });

function Card({ children }: { children: React.ReactNode }) {
  return <section className="rounded-panel border border-line bg-surface p-6">{children}</section>;
}

/**
 * Programa de áreas del proyecto ejecutivo (R2.4): se compara con el anteproyecto sometido. Si
 * cambia más que el umbral, el expediente vuelve a anteproyecto. Quien tramita lo declara en
 * planos técnicos; los demás lo ven.
 */
export function ExecutiveAreasCard({
  projectId,
  canDeclare,
}: {
  projectId: string;
  canDeclare: boolean;
}) {
  const query = useExecutiveAreas(projectId);
  const data = query.data;
  return (
    <Card>
      <SectionTitle
        eyebrow="Coherencia con el anteproyecto"
        title="Programa de áreas del proyecto ejecutivo"
        aside={
          data?.declared && (
            <span
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold",
                data.declared.accepted
                  ? "bg-success-soft text-success"
                  : "bg-danger-soft text-danger",
              )}
            >
              {data.declared.accepted ? "Coherente" : "Volvió a anteproyecto"}
            </span>
          )
        }
      />
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !data ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Anteproyecto sometido</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {data.baseline
                    ? `${m2.format(data.baseline.huella_m2)} m² huella · ${m2.format(data.baseline.construccion_total_m2)} m² total`
                    : "Sin formulario digital"}
                </dd>
              </div>
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Proyecto ejecutivo</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {data.declared
                    ? `${m2.format(data.declared.huella_m2)} m² huella · ${m2.format(data.declared.construccion_total_m2)} m² total`
                    : "Sin declarar"}
                </dd>
              </div>
              <div className="rounded-panel bg-canvas-sunken px-4 py-3">
                <dt className="text-caption text-muted">Cambio · umbral</dt>
                <dd className="mt-1 font-semibold text-ink">
                  {data.declared?.variation_pct != null
                    ? `${data.declared.variation_pct} %`
                    : "Sin comparar"}{" "}
                  · umbral {data.thresholdPct} %
                </dd>
              </div>
            </dl>
            {canDeclare && <DeclareForm projectId={projectId} thresholdPct={data.thresholdPct} />}
          </>
        )}
      </div>
    </Card>
  );
}

function DeclareForm({ projectId, thresholdPct }: { projectId: string; thresholdPct: number }) {
  const toast = useToast();
  const declare = useDeclareExecutiveAreas(projectId);
  const [huella, setHuella] = useState("");
  const [total, setTotal] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void declare
      .mutateAsync({ huella_m2: Number(huella), construccion_total_m2: Number(total) })
      .then(
        (result) =>
          toast.show(
            result.declared.accepted
              ? {
                  tone: "success",
                  title: "Programa de áreas coherente",
                  description:
                    result.phase === "inicio_obra"
                      ? "Era lo último: los planos técnicos quedaron aprobados."
                      : `Cambio de ${result.declared.variation_pct ?? 0} %, dentro del ${thresholdPct} %.`,
                }
              : {
                  tone: "warning",
                  title: "El expediente vuelve a anteproyecto",
                  description: `El programa cambió ${result.declared.variation_pct} % (umbral ${thresholdPct} %): actualice el formulario y vuelva a someter.`,
                },
          ),
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No fue posible declarar el programa",
            description: errorMessage(error),
          }),
      );
  };

  return (
    <form onSubmit={submit} aria-label="Programa de áreas" className="mt-5 space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Huella (m²)" required>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            value={huella}
            onChange={(e) => setHuella(e.target.value)}
          />
        </FormField>
        <FormField label="Construcción total (m²)" required>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.01}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
          />
        </FormField>
      </div>
      <p className="text-caption text-muted">
        Si cambia más del {thresholdPct} % respecto al anteproyecto, el expediente vuelve a
        anteproyecto y pasa otra vez por el Comité y el Directorio.
      </p>
      <Button
        type="submit"
        disabled={declare.isPending || !(Number(huella) > 0 && Number(total) > 0)}
      >
        {declare.isPending ? "Declarando…" : "Declarar programa de áreas"}
      </Button>
    </form>
  );
}

const STATUS = {
  pendiente: { label: "Pendiente", chip: "bg-canvas-sunken text-muted", icon: "schedule" },
  presentado: { label: "Presentado", chip: "bg-success-soft text-success", icon: "check_circle" },
  no_aplica: { label: "No aplica", chip: "bg-canvas-sunken text-ink", icon: "block" },
} as const;

/**
 * Permisos de instituciones dominicanas (R2.4): el propietario sube la constancia de cada uno
 * o indica por qué no aplica. Es evidencia, no un gate: Costasur no emite esos permisos.
 */
export function PermitsCard({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const query = usePermits(projectId);
  const permits = query.data?.permits ?? [];
  const done = permits.filter((p) => p.status !== "pendiente").length;
  return (
    <Card>
      <SectionTitle
        eyebrow="Evidencia del propietario"
        title="Permisos de instituciones"
        aside={
          permits.length > 0 && (
            <span className="text-caption text-muted">
              {done} de {permits.length}
            </span>
          )
        }
      />
      <p className="mt-2 text-sm text-muted">
        Costasur no emite estos permisos: se guardan como evidencia del expediente. Lista
        provisional, a validar con Costasur.
      </p>
      <div className="mt-4">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <ul className="divide-y divide-line" aria-label="Permisos de instituciones">
            {permits.map((permit) => (
              <PermitRow
                key={permit.permit_key}
                projectId={projectId}
                permit={permit}
                canEdit={canEdit}
              />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function PermitRow({
  projectId,
  permit,
  canEdit,
}: {
  projectId: string;
  permit: ProjectPermit;
  canEdit: boolean;
}) {
  const toast = useToast();
  const set = useSetPermit(projectId);
  const [notApplicable, setNotApplicable] = useState(false);
  const [note, setNote] = useState("");
  const tone = STATUS[permit.status];

  const save = (input: {
    status: "presentado" | "no_aplica";
    documentId?: string;
    note?: string;
  }) =>
    void set.mutateAsync({ key: permit.permit_key, ...input }).then(
      () => {
        setNotApplicable(false);
        toast.show({
          tone: "success",
          title: `${permit.name}: ${STATUS[input.status].label.toLowerCase()}`,
        });
      },
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible guardar el permiso",
          description: errorMessage(error),
        }),
    );

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-ink">{permit.name}</p>
          <p className="text-caption text-muted">
            {permit.institution}
            {permit.note && ` · ${permit.note}`}
          </p>
          {permit.status === "presentado" && permit.document_title && (
            <p className="mt-1 text-caption text-muted">Constancia: {permit.document_title}</p>
          )}
          {permit.status === "no_aplica" && permit.comment && (
            <p className="mt-1 text-caption text-muted">{permit.comment}</p>
          )}
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
            tone.chip,
          )}
        >
          <Icon name={tone.icon} size={14} />
          {tone.label}
        </span>
      </div>
      {canEdit && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <DocumentUploadButton
            projectId={projectId}
            category="permiso_institucional"
            fixedTitle={permit.name}
            label={permit.status === "presentado" ? "Subir otra constancia" : "Subir constancia"}
            onUploaded={(documentId) => save({ status: "presentado", documentId })}
          />
          {permit.status !== "no_aplica" && (
            <Button
              aria-label={`No aplica: ${permit.name}`}
              variant="ghost"
              size="sm"
              onClick={() => setNotApplicable((v) => !v)}
            >
              No aplica
            </Button>
          )}
        </div>
      )}
      {canEdit && notApplicable && (
        <form
          aria-label={`Por qué no aplica: ${permit.name}`}
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save({ status: "no_aplica", note });
          }}
        >
          <FormField label="Por qué no aplica" className="min-w-0 flex-1">
            <Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <Button type="submit" size="sm" disabled={!note.trim() || set.isPending}>
            Guardar
          </Button>
        </form>
      )}
    </li>
  );
}
