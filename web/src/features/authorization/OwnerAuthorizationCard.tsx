import {
  AUTHORIZATION_SCOPE_LABELS,
  scopesForTrack,
  type AuthorizationCandidate,
  type AuthorizationScope,
  type ProjectAuthorizationResponse,
} from "@cde/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { errorMessage } from "../../lib/api";
import { useSession } from "../../lib/session";
import {
  Button,
  cn,
  ErrorState,
  FormField,
  Icon,
  Input,
  Select,
  SkeletonText,
  useToast,
} from "../../ui";
import { useAssignment } from "../assignment/api";
import { AssignmentNotice, LetterLink } from "../assignment/AssignmentNotice";
import { SectionTitle } from "../portal/PageLayout";
import { useConfirmAuthorization, useProjectAuthorization } from "./api";
import { EvidenceSummary } from "./AuthorizationEvidence";

const ROLE = { arquitecto: "Arquitecto", contratista: "Contratista" } as const;

/**
 * Autorización del propietario dentro del CDE (R2.1), en las dos situaciones:
 *   * autorización inicial: tres gestos desde el móvil (elegir —ya viene elegido—, marcar la
 *     casilla y confirmar). El expediente pasa a la fase siguiente sin esperar a Arquitectura.
 *   * después: el propietario cambia la autorización (otro profesional, más alcance o quién
 *     somete). La nueva sustituye a la vigente sin mover la fase.
 * Los alcances que se ofrecen son los de la vía del trámite (la BD aplica la misma regla).
 */
export function OwnerAuthorizationCard({ projectId }: { projectId: string }) {
  const authorization = useProjectAuthorization(projectId);
  const assignment = useAssignment(projectId);
  const [changing, setChanging] = useState(false);
  const data = authorization.data;
  const initial = data?.phase === "autorizacion_inicial";

  if (authorization.isLoading) {
    return (
      <Shell initial>
        <SkeletonText lines={3} />
      </Shell>
    );
  }
  if (authorization.error || !data) {
    return (
      <Shell initial>
        <ErrorState
          error={authorization.error}
          compact
          onRetry={() => void authorization.refetch()}
        />
      </Shell>
    );
  }
  if (data.phase === "cierre" || data.phase === "archivo") return null;

  // [0085] Al abrir el proyecto el propietario ya autorizó: espera a que el profesional acepte.
  const assignmentStatus = assignment.data?.status;
  if (
    initial &&
    !changing &&
    (assignmentStatus === "pendiente" || assignmentStatus === "rechazada")
  ) {
    return (
      <Shell initial>
        <AssignmentNotice projectId={projectId} />
      </Shell>
    );
  }

  if (!initial && !changing) {
    return (
      <Shell initial={false}>
        {data.current ? (
          <>
            <EvidenceSummary authorization={data.current} />
            {data.current.evidence_type === "cde" && assignment.data?.has_letter && (
              <div className="mt-3">
                <LetterLink projectId={projectId} />
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted">
            Autorizado con la carta que aprobó Arquitectura, antes de la evidencia tipificada.
          </p>
        )}
        <Button variant="secondary" className="mt-4" onClick={() => setChanging(true)}>
          <Icon name="edit" size={18} />
          Cambiar autorización
        </Button>
      </Shell>
    );
  }

  return (
    <Shell initial={initial}>
      <AuthorizationForm
        projectId={projectId}
        data={data}
        initial={initial}
        onDone={() => setChanging(false)}
      />
    </Shell>
  );
}

function AuthorizationForm({
  projectId,
  data,
  initial,
  onDone,
}: {
  projectId: string;
  data: ProjectAuthorizationResponse;
  initial: boolean;
  onDone: () => void;
}) {
  const toast = useToast();
  const { profile } = useSession();
  const confirm = useConfirmAuthorization(projectId);
  const candidates: AuthorizationCandidate[] = data.candidates;
  const scopes = scopesForTrack(data.track);
  const [chosen, setChosen] = useState<string | null>(data.current?.professional_id ?? null);
  const professional = candidates.find((c) => c.user_id === chosen) ?? candidates[0];
  const [scope, setScope] = useState<AuthorizationScope>(
    data.current && scopes.includes(data.current.scope) ? data.current.scope : "todo",
  );
  const [withMe, setWithMe] = useState(
    Boolean(profile && data.current?.submitter_ids.includes(profile.id)),
  );
  const [license, setLicense] = useState(data.current?.professional_license ?? "");
  const [agreed, setAgreed] = useState(false);

  if (!professional) {
    return (
      <p className="text-sm text-muted">
        El expediente aún no tiene arquitecto ni contratista para autorizar.
      </p>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!agreed) return;
    // mutateAsync: el aviso sale aunque la tarjeta cambie o desaparezca al cambiar de fase.
    confirm
      .mutateAsync({
        professionalId: professional.user_id,
        license: license.trim() || null,
        scope,
        submitterIds:
          withMe && profile ? [professional.user_id, profile.id] : [professional.user_id],
      })
      .then(
        () => {
          toast.show({
            tone: "success",
            title: initial ? "Autorización confirmada" : "Autorización actualizada",
            description: `${professional.display_name} ya puede tramitar el expediente (${AUTHORIZATION_SCOPE_LABELS[scope].toLowerCase()}).`,
          });
          onDone();
        },
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No fue posible confirmar la autorización",
            description: errorMessage(error),
          }),
      );
  };

  return (
    <form onSubmit={submit} aria-label="Confirmar autorización" className="space-y-5">
      <fieldset>
        <legend className="text-sm font-semibold text-ink">¿A quién autoriza?</legend>
        <div className="mt-2 grid gap-2">
          {candidates.map((c) => (
            <label
              key={c.user_id}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-panel border px-4 py-3",
                c.user_id === professional.user_id
                  ? "border-accent bg-accent-soft"
                  : "border-line bg-surface",
              )}
            >
              <input
                type="radio"
                name="professional"
                className="h-4 w-4 accent-[var(--color-brand)]"
                checked={c.user_id === professional.user_id}
                onChange={() => setChosen(c.user_id)}
              />
              <span className="min-w-0">
                <span className="block font-semibold text-ink">{c.display_name}</span>
                <span className="block text-caption text-muted">{ROLE[c.membership_role]}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label="¿Para qué lo autoriza?"
          hint="Fuera de este alcance, su profesional no podrá someter planos."
        >
          <Select
            value={scope}
            onChange={(event) => setScope(event.target.value as AuthorizationScope)}
            options={scopes.map((value) => ({
              value,
              label: AUTHORIZATION_SCOPE_LABELS[value],
            }))}
          />
        </FormField>
        <FormField label="CODIA o RNC del profesional" hint="Opcional">
          <Input
            value={license}
            maxLength={40}
            onChange={(event) => setLicense(event.target.value)}
          />
        </FormField>
      </div>

      <label className="flex items-start gap-3 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]"
          checked={withMe}
          onChange={(event) => setWithMe(event.target.checked)}
        />
        <span>
          Yo también quiero poder someter planos
          <span className="block text-caption text-muted">
            Si no lo marca, somete solo {professional.display_name}.
          </span>
        </span>
      </label>

      <label className="flex items-start gap-3 rounded-panel bg-canvas-sunken px-4 py-3 text-sm text-ink">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-brand)]"
          checked={agreed}
          onChange={(event) => setAgreed(event.target.checked)}
        />
        <span>
          Autorizo a <b>{professional.display_name}</b> a tramitar en mi nombre ante Costasur (
          {AUTHORIZATION_SCOPE_LABELS[scope].toLowerCase()}).
        </span>
      </label>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={!agreed || confirm.isPending} className="w-full sm:w-auto">
          <Icon name="verified_user" size={18} />
          {confirm.isPending
            ? "Confirmando…"
            : initial
              ? "Confirmar autorización"
              : "Guardar nueva autorización"}
        </Button>
        {!initial && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

function Shell({ initial, children }: { initial: boolean; children: ReactNode }) {
  return (
    <section
      className={cn(
        "rounded-panel border bg-surface p-6 md:p-7",
        initial ? "border-accent/30" : "border-line",
      )}
    >
      <div className="flex items-start gap-3">
        <Icon name="verified_user" size={30} className="text-accent" />
        <div className="min-w-0 flex-1">
          {initial ? (
            <>
              <SectionTitle
                eyebrow="Autorización inicial · recomendado"
                title="Autorice a su profesional"
              />
              <p className="mt-2 text-sm text-muted">
                Confírmelo aquí y su profesional empieza enseguida, sin carta y sin esperar a
                Arquitectura. Si prefiere, más abajo puede subir una carta firmada o su correo.
              </p>
            </>
          ) : (
            <>
              <SectionTitle eyebrow="Autorización" title="Autorización vigente" />
              <p className="mt-2 text-sm text-muted">
                A quién autorizó, para qué y quién somete. Puede cambiarla cuando quiera.
              </p>
            </>
          )}
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}
