import { PROJECT_TYPES, type ProjectType } from "@cde/shared";
import { useState, type FormEvent, type ReactNode } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Modal, Select, Textarea, useToast } from "../../ui";
import { PROJECT_TYPE_LABELS } from "../projects/labels";
import { useCreateContractorProjectRequest } from "./api";
import {
  EMPTY_PROJECT_REQUEST,
  toProjectRequestInput,
  validateProjectRequest,
  type ProjectRequestErrors,
  type ProjectRequestForm,
} from "./projectRequestForm";

const TYPE_OPTIONS = PROJECT_TYPES.map((value) => ({ value, label: PROJECT_TYPE_LABELS[value] }));

/**
 * «Nuevo proyecto» del contratista (?nuevo=1). La pantalla lo monta solo mientras está
 * abierto, así cada apertura empieza limpia.
 */
export function ContractorNewProjectModal({
  onClose,
  audience = "contratista",
}: {
  onClose: () => void;
  /** [0085] El arquitecto también pide la apertura cuando el propietario no usa el sistema. */
  audience?: "contratista" | "arquitecto";
}) {
  const architect = audience === "arquitecto";
  const toast = useToast();
  const create = useCreateContractorProjectRequest();
  const [form, setForm] = useState<ProjectRequestForm>(EMPTY_PROJECT_REQUEST);
  const [errors, setErrors] = useState<ProjectRequestErrors>({});
  const busy = create.isPending;

  const field = (key: keyof ProjectRequestForm) => ({
    value: form[key],
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [key]: event.target.value })),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateProjectRequest(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    create.mutate(toProjectRequestInput(form), {
      onSuccess: () => {
        toast.show({
          tone: "success",
          title: "Solicitud enviada",
          description:
            "Legal y Control de Obras la revisarán por separado. Después suba la carta firmada del propietario: la valida Arquitectura.",
        });
        onClose();
      },
      onError: (error) =>
        toast.show({
          tone: "error",
          title: "No fue posible enviar la solicitud",
          description: errorMessage(error),
        }),
    });
  };

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="lg"
      title={architect ? "Solicitar apertura de un proyecto" : "Nuevo proyecto"}
      description={
        architect
          ? "Para un propietario que no usa el CDE. Legal y Control de Obras confirman la propiedad y el titular; después usted sube la carta de autorización firmada y la valida Arquitectura."
          : "Solicitud independiente del contratista. Se envía en paralelo a Legal y Control de Obras; ninguna obra se activa hasta completar ambas validaciones. Si el propietario no usa el CDE, después suba su carta firmada: la valida Arquitectura."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button type="submit" form="contractor-new-project" loading={busy}>
            {busy ? "Enviando…" : "Enviar solicitud"}
          </Button>
        </>
      }
    >
      <form
        id="contractor-new-project"
        noValidate
        onSubmit={submit}
        className="grid grid-cols-1 gap-5 md:grid-cols-2"
      >
        <FormField
          label="Villa, solar o referencia de propiedad"
          required
          error={errors.propertyReference}
          className="md:col-span-2"
        >
          <Input {...field("propertyReference")} maxLength={60} placeholder="Ej. DEMO-VILLA-001" />
        </FormField>
        <FormField
          label="Nombre del proyecto"
          required
          error={errors.projectTitle}
          className="md:col-span-2"
        >
          <Input
            {...field("projectTitle")}
            maxLength={200}
            placeholder="Ej. Remodelación de terraza y cocina"
          />
        </FormField>
        <FormField label="Tipo de trabajo" required>
          <Select
            value={form.projectType}
            onChange={(event) =>
              setForm((current) => ({ ...current, projectType: event.target.value as ProjectType }))
            }
            options={TYPE_OPTIONS}
          />
        </FormField>
        <FormField label="Tiempo estimado" required error={errors.estimatedDuration}>
          <Input {...field("estimatedDuration")} maxLength={120} placeholder="Ej. 12 semanas" />
        </FormField>

        <Group
          title="Datos del propietario"
          text="Legal revisará estos datos de forma independiente."
        />
        <FormField label="Nombre del propietario" required error={errors.ownerName}>
          <Input {...field("ownerName")} maxLength={200} />
        </FormField>
        <FormField label="Correo del propietario" required error={errors.ownerEmail}>
          <Input {...field("ownerEmail")} type="email" />
        </FormField>
        {!architect && (
          <FormField
            label="Correo del arquitecto"
            hint="Opcional"
            error={errors.architectEmail}
            className="md:col-span-2"
          >
            <Input {...field("architectEmail")} type="email" />
          </FormField>
        )}

        <Group
          title={architect ? "Datos del estudio" : "Datos de la compañía"}
          text={
            architect
              ? "Control de Obras validará la solicitud antes de abrir el expediente."
              : "Control de Obras revisará y validará al contratista antes de mostrar el proyecto."
          }
        />
        <FormField label={architect ? "Estudio" : "Compañía"} required error={errors.companyName}>
          <Input {...field("companyName")} maxLength={200} />
        </FormField>
        <FormField
          label={architect ? "Teléfono" : "Teléfono de compañía"}
          error={errors.companyPhone}
        >
          <Input {...field("companyPhone")} type="tel" maxLength={40} />
        </FormField>
        <FormField
          label={architect ? "Alcance del proyecto" : "Listado de partidas a ejecutar"}
          required
          error={errors.workItems}
          className="md:col-span-2"
          hint="Alcance físico de las partidas principales y cantidades aproximadas (sin importes)."
        >
          <Textarea {...field("workItems")} maxLength={8000} rows={5} />
        </FormField>
      </form>
    </Modal>
  );
}

function Group({ title, text }: { title: string; text: ReactNode }) {
  return (
    <div className="mt-2 border-t border-line pt-5 md:col-span-2">
      <p className="text-sm font-semibold text-accent-strong">{title}</p>
      <p className="mt-1 text-caption text-muted">{text}</p>
    </div>
  );
}
