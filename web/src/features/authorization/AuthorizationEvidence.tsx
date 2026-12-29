import {
  AUTHORIZATION_EVIDENCE_LABELS,
  AUTHORIZATION_SCOPE_LABELS,
  scopesForTrack,
  type AuthorizationScope,
  type ProjectAuthorization,
} from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { formatDate } from "../projects/labels";
import { Button, FormField, Icon, Input, Select, SkeletonText, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useProjectAuthorization, useRegisterEvidence } from "./api";

const today = () => new Date().toISOString().slice(0, 10);

/** Resumen de una evidencia: tipo, profesional, alcance y el aviso del remitente. */
export function EvidenceSummary({ authorization }: { authorization: ProjectAuthorization }) {
  const a = authorization;
  return (
    <div className="rounded-panel bg-canvas-sunken p-4 text-sm">
      <p className="font-semibold text-ink">
        {AUTHORIZATION_EVIDENCE_LABELS[a.evidence_type]}
        <span className="ml-2 text-xs font-normal text-muted">
          {a.status === "vigente" ? "Vigente" : "A la espera de Revisión Técnica"}
        </span>
      </p>
      <dl className="mt-2 grid gap-x-6 gap-y-1 text-muted sm:grid-cols-2">
        <div>
          <dt className="inline">Profesional: </dt>
          <dd className="inline text-ink">
            {a.professional_name ?? "—"}
            {a.professional_license && ` · ${a.professional_license}`}
          </dd>
        </div>
        <div>
          <dt className="inline">Alcance: </dt>
          <dd className="inline text-ink">{AUTHORIZATION_SCOPE_LABELS[a.scope]}</dd>
        </div>
        <div>
          <dt className="inline">Fecha: </dt>
          <dd className="inline text-ink">{formatDate(a.authorized_on)}</dd>
        </div>
        {a.sender_email && (
          <div>
            <dt className="inline">Remitente: </dt>
            <dd className="inline text-ink">{a.sender_email}</dd>
          </div>
        )}
      </dl>
      {a.sender_matches === false && (
        <p
          role="note"
          className="mt-3 flex items-start gap-2 rounded-xl border border-warning-line bg-warning-soft px-3 py-2 text-warning"
        >
          <Icon name="warning" size={18} className="mt-0.5 shrink-0" />
          El remitente no es el correo registrado del propietario. No bloquea: Revisión Técnica
          decide si la autorización vale.
        </p>
      )}
    </div>
  );
}

/**
 * Evidencia de la carta o el correo de autorización (R2.1). Quien la cargó la tipifica;
 * los demás (propietario, Revisión Técnica) ven el resumen y el aviso del remitente.
 */
export function AuthorizationEvidence({
  projectId,
  letterId,
  canRegister,
}: {
  projectId: string;
  letterId?: string;
  canRegister: boolean;
}) {
  const authorization = useProjectAuthorization(projectId);
  if (authorization.isLoading) return <SkeletonText lines={2} />;
  const data = authorization.data;
  const shown = data?.pending ?? data?.current;
  if (shown) return <EvidenceSummary authorization={shown} />;
  if (canRegister && letterId && data) {
    return (
      <EvidenceForm
        projectId={projectId}
        letterId={letterId}
        candidates={data.candidates}
        scopes={scopesForTrack(data.track)}
      />
    );
  }
  // Después de la autorización inicial, sin evidencia tipificada: la carta la aprobó
  // Arquitectura antes de que existiera la evidencia (expedientes anteriores a 0056).
  return (
    <p className="text-sm text-muted">
      {data && data.phase !== "autorizacion_inicial"
        ? "Autorizado con la carta que aprobó Arquitectura, antes de la evidencia tipificada."
        : "La autorización aún no tiene la evidencia tipificada (correo o carta firmada)."}
    </p>
  );
}

function EvidenceForm({
  projectId,
  letterId,
  candidates,
  scopes,
}: {
  projectId: string;
  letterId: string;
  candidates: { user_id: string; display_name: string }[];
  scopes: AuthorizationScope[];
}) {
  const toast = useToast();
  const register = useRegisterEvidence(projectId);
  const [type, setType] = useState<"correo" | "carta">("correo");
  const [sender, setSender] = useState("");
  const [date, setDate] = useState(today());
  const [scope, setScope] = useState<AuthorizationScope>("todo");
  const [professionalId, setProfessionalId] = useState(candidates[0]?.user_id ?? "");
  const [license, setLicense] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // mutateAsync: el formulario se sustituye por el resumen al guardar.
    void register
      .mutateAsync({
        documentId: letterId,
        evidenceType: type,
        senderEmail: type === "correo" ? sender : null,
        authorizedOn: date,
        scope,
        professionalId,
        license: license.trim() || null,
      })
      .then(
        (result) =>
          toast.show({
            tone: result.authorization.sender_matches === false ? "warning" : "success",
            title: "Evidencia registrada",
            description:
              result.authorization.sender_matches === false
                ? "El remitente no es el correo registrado del propietario: Revisión Técnica lo verá."
                : "Revisión Técnica la valida al revisar el documento.",
          }),
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No fue posible registrar la evidencia",
            description: errorMessage(error),
          }),
      );
  };

  return (
    <form
      onSubmit={submit}
      aria-label="Evidencia de la autorización"
      className="space-y-4 rounded-panel border border-line p-4"
    >
      <p className="text-sm font-semibold text-ink">¿Qué evidencia subió?</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Tipo de evidencia">
          <Select
            value={type}
            onChange={(event) => setType(event.target.value as "correo" | "carta")}
            options={[
              { value: "correo", label: "Correo del propietario" },
              { value: "carta", label: "Carta firmada" },
            ]}
          />
        </FormField>
        {type === "correo" && (
          <FormField label="Correo del remitente" hint="Tal como aparece en el mensaje original">
            <Input
              type="email"
              required
              value={sender}
              onChange={(event) => setSender(event.target.value)}
            />
          </FormField>
        )}
        <FormField label="Fecha de la autorización">
          <Input
            type="date"
            required
            max={today()}
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </FormField>
        <FormField label="Alcance">
          <Select
            value={scope}
            onChange={(event) => setScope(event.target.value as AuthorizationScope)}
            options={scopes.map((value) => ({
              value,
              label: AUTHORIZATION_SCOPE_LABELS[value],
            }))}
          />
        </FormField>
        <FormField label="Profesional autorizado">
          <Select
            value={professionalId}
            onChange={(event) => setProfessionalId(event.target.value)}
            options={candidates.map((c) => ({ value: c.user_id, label: c.display_name }))}
          />
        </FormField>
        <FormField label="CODIA o RNC" hint="Opcional">
          <Input
            value={license}
            maxLength={40}
            onChange={(event) => setLicense(event.target.value)}
          />
        </FormField>
      </div>
      <Button type="submit" variant="secondary" disabled={register.isPending || !professionalId}>
        {register.isPending ? "Registrando…" : "Registrar evidencia"}
      </Button>
    </form>
  );
}

/** Tarjeta para Revisión Técnica: la evidencia de la autorización que está revisando. */
export function AuthorizationEvidenceCard({ projectId }: { projectId: string }) {
  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <SectionTitle eyebrow="Autorización inicial" title="Evidencia de la autorización" />
      <div className="mt-4">
        <AuthorizationEvidence projectId={projectId} canRegister={false} />
      </div>
    </section>
  );
}
