import type { SolicitudKey, SolicitudMenuItem } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import {
  Button,
  ErrorState,
  FormField,
  Icon,
  Input,
  Modal,
  Select,
  SkeletonText,
  Textarea,
  useToast,
} from "../../ui";
import { useOpenModification } from "../modification/api";
import { useCreateRequest, useProposeChange, useSolicitudes, type NewRequest } from "./api";
import { EXISTING_FLOW, GROUPS, SOLICITUD_INFO } from "./labels";

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

interface SolicitudesModalProps {
  projectId: string;
  projectCode: string;
  open: boolean;
  onClose: () => void;
  /** Abre la ficha del expediente (desde la tarjeta de la propiedad). */
  onOpenProject?: () => void;
}

/**
 * Menú «+ Solicitudes» del expediente abierto (0084): todo lo que se puede pedir sin abrir otro
 * expediente. Lo que no aplica sale desactivado con el motivo; nada se oculta.
 */
export function SolicitudesModal({
  projectId,
  projectCode,
  open,
  onClose,
  onOpenProject,
}: SolicitudesModalProps) {
  const query = useSolicitudes(projectId, open);
  const [choice, setChoice] = useState<SolicitudKey | null>(null);
  const close = () => {
    setChoice(null);
    onClose();
  };
  const info = choice ? SOLICITUD_INFO[choice] : null;

  return (
    <Modal
      open={open}
      onClose={close}
      title={info ? info.label : "Solicitudes"}
      description={
        info
          ? `${projectCode} · La decide ${info.decides}.`
          : `${projectCode} · Con el expediente abierto no se abre otro: los cambios, permisos y reuniones se piden aquí.`
      }
      size="lg"
    >
      {query.isLoading ? (
        <SkeletonText lines={4} />
      ) : query.error || !query.data ? (
        <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
      ) : choice ? (
        <ChoiceForm
          projectId={projectId}
          choice={choice}
          onBack={() => setChoice(null)}
          onDone={close}
          onOpenProject={onOpenProject}
        />
      ) : query.data.role === null ? (
        <p className="text-sm text-muted">
          Las solicitudes las hacen el propietario, el arquitecto o el contratista del expediente.
        </p>
      ) : (
        <Menu items={query.data.menu} onChoose={setChoice} />
      )}
    </Modal>
  );
}

function Menu({
  items,
  onChoose,
}: {
  items: SolicitudMenuItem[];
  onChoose: (key: SolicitudKey) => void;
}) {
  return (
    <div className="space-y-5">
      {GROUPS.map((group) => {
        const rows = items.filter((item) => item.group === group.key);
        if (!rows.length) return null;
        return (
          <section key={group.key} aria-label={group.label}>
            <h3 className="text-caption text-muted">{group.label}</h3>
            <ul className="mt-2 grid gap-2 md:grid-cols-2">
              {rows.map((item) => {
                const info = SOLICITUD_INFO[item.key];
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      disabled={!item.enabled}
                      onClick={() => onChoose(item.key)}
                      className="flex h-full w-full items-start gap-3 rounded-panel bg-canvas-sunken px-4 py-3 text-left transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-line disabled:hover:bg-canvas-sunken"
                    >
                      <Icon name={info.icon} className="mt-0.5 shrink-0 text-accent-strong" />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">{info.label}</span>
                        <span className="mt-0.5 block text-caption text-muted">
                          {item.enabled ? info.description : item.reason}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ChoiceForm({
  projectId,
  choice,
  onBack,
  onDone,
  onOpenProject,
}: {
  projectId: string;
  choice: SolicitudKey;
  onBack: () => void;
  onDone: () => void;
  onOpenProject?: () => void;
}) {
  const existing = EXISTING_FLOW[choice];
  if (existing) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-ink">{existing}</p>
        <div className="flex flex-wrap gap-2">
          {onOpenProject && (
            <Button
              size="sm"
              icon="arrow_forward"
              onClick={() => {
                onDone();
                onOpenProject();
              }}
            >
              Ir a la ficha del expediente
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onBack}>
            Volver al menú
          </Button>
        </div>
      </div>
    );
  }
  if (choice === "propuesta")
    return <ProposalForm projectId={projectId} onBack={onBack} onDone={onDone} />;
  if (choice === "modificacion")
    return <ModificationForm projectId={projectId} onBack={onBack} onDone={onDone} />;
  return <RequestForm projectId={projectId} type={choice} onBack={onBack} onDone={onDone} />;
}

function useNotify() {
  const toast = useToast();
  return (promise: Promise<unknown>, title: string, description: string, onDone: () => void) =>
    void promise.then(
      () => {
        toast.show({ tone: "success", title, description });
        onDone();
      },
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible enviarla",
          description: errorMessage(error),
        }),
    );
}

function Actions({
  onBack,
  pending,
  disabled,
}: {
  onBack: () => void;
  pending: boolean;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <Button type="submit" size="sm" loading={pending} disabled={disabled || pending}>
        Enviar solicitud
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onBack}>
        Volver al menú
      </Button>
    </div>
  );
}

function ProposalForm({
  projectId,
  onBack,
  onDone,
}: {
  projectId: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const propose = useProposeChange(projectId);
  const notify = useNotify();
  const [description, setDescription] = useState("");
  return (
    <form
      aria-label="Proponer un cambio"
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        notify(
          propose.mutateAsync(description),
          "Propuesta enviada",
          "Arquitectura la revisa; el arquitecto del expediente la ve.",
          onDone,
        );
      }}
    >
      <FormField label="¿Qué quiere cambiar o ampliar?" required hint="Al menos 10 caracteres.">
        <Textarea
          rows={4}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ej. Añadir una piscina en el patio trasero y ampliar la terraza."
        />
      </FormField>
      <Actions
        onBack={onBack}
        pending={propose.isPending}
        disabled={description.trim().length < 10}
      />
    </form>
  );
}

function ModificationForm({
  projectId,
  onBack,
  onDone,
}: {
  projectId: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const open = useOpenModification(projectId);
  const notify = useNotify();
  const [reason, setReason] = useState("");
  return (
    <form
      aria-label="Solicitar modificación"
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        notify(
          open.mutateAsync(reason),
          "Modificación abierta",
          "Cargue las nuevas versiones de los planos en el juego de planos.",
          onDone,
        );
      }}
    >
      <FormField label="Motivo de la modificación" required>
        <Textarea
          rows={3}
          maxLength={2000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </FormField>
      <Actions onBack={onBack} pending={open.isPending} disabled={reason.trim().length < 5} />
    </form>
  );
}

const SUBJECT_HINT: Record<string, string> = {
  fuera_horario: "Ej. Vaciado de la losa el domingo",
  equipo_pesado: "Ej. Grúa para el techo",
  reunion: "Ej. Revisar la fachada norte",
  otra: "Ej. Acceso del topógrafo",
};

function RequestForm({
  projectId,
  type,
  onBack,
  onDone,
}: {
  projectId: string;
  type: SolicitudKey;
  onBack: () => void;
  onDone: () => void;
}) {
  const create = useCreateRequest(projectId);
  const notify = useNotify();
  const kind = type as NewRequest["type"];
  const [form, setForm] = useState<NewRequest>({
    type: kind,
    department: kind === "reunion" ? "arquitectura" : undefined,
    subject: "",
    details: "",
  });
  const set = <K extends keyof NewRequest>(key: K, value: NewRequest[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const needsDate = kind === "fuera_horario" || kind === "equipo_pesado";
  const valid =
    form.subject.trim().length >= 3 &&
    form.details.trim().length >= 10 &&
    (!needsDate || Boolean(form.dateFrom)) &&
    (!form.timeFrom || !form.timeTo || form.timeTo > form.timeFrom);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    notify(
      create.mutateAsync(form),
      "Solicitud enviada",
      kind === "reunion" && form.department === "arquitectura"
        ? "Arquitectura confirmará la fecha y hora."
        : "Control de Obras la revisa.",
      onDone,
    );
  };

  return (
    <form aria-label={SOLICITUD_INFO[type].label} className="space-y-4" onSubmit={submit}>
      {kind === "reunion" && (
        <FormField label="Departamento" required>
          <Select
            value={form.department}
            onChange={(e) => set("department", e.target.value as NewRequest["department"])}
            options={[
              { value: "arquitectura", label: "Arquitectura" },
              { value: "control_obras", label: "Control de Obras" },
            ]}
          />
        </FormField>
      )}
      <FormField label="Asunto" required>
        <Input
          maxLength={160}
          value={form.subject}
          placeholder={SUBJECT_HINT[kind]}
          onChange={(e) => set("subject", e.target.value)}
        />
      </FormField>
      <FormField label="Detalle" required hint="Qué se hará, con qué equipo y por qué.">
        <Textarea
          rows={3}
          maxLength={2000}
          value={form.details}
          onChange={(e) => set("details", e.target.value)}
        />
      </FormField>
      <div className="grid gap-4 md:grid-cols-2">
        <FormField label={kind === "reunion" ? "Fecha preferida" : "Desde"} required={needsDate}>
          <Input
            type="date"
            min={today()}
            value={form.dateFrom ?? ""}
            onChange={(e) => set("dateFrom", e.target.value)}
          />
        </FormField>
        {kind !== "reunion" && (
          <FormField label="Hasta" hint="Opcional: si es más de un día.">
            <Input
              type="date"
              min={form.dateFrom || today()}
              value={form.dateTo ?? ""}
              onChange={(e) => set("dateTo", e.target.value)}
            />
          </FormField>
        )}
      </div>
      {kind === "fuera_horario" && (
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label="Hora de inicio">
            <Input
              type="time"
              value={form.timeFrom ?? ""}
              onChange={(e) => set("timeFrom", e.target.value)}
            />
          </FormField>
          <FormField label="Hora de fin">
            <Input
              type="time"
              value={form.timeTo ?? ""}
              onChange={(e) => set("timeTo", e.target.value)}
            />
          </FormField>
        </div>
      )}
      {kind === "fuera_horario" && (
        <p className="rounded-panel bg-canvas-sunken px-4 py-3 text-caption text-muted">
          La obra trabaja de lunes a viernes. Sin permiso, trabajar fuera de hora es una infracción
          (Manual §9.3).
        </p>
      )}
      <Actions onBack={onBack} pending={create.isPending} disabled={!valid} />
    </form>
  );
}
