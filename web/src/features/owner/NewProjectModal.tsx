import { PROCEDURE_TRACK, PROJECT_TYPES, type ProjectType } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Modal, Select, useToast } from "../../ui";
import { PROCEDURE_TRACK_LABELS, PROJECT_TYPE_LABELS } from "../projects/labels";
import type { PropertyWithProjects } from "../properties/api";
import { useOpenProject } from "./api";
import {
  emptyNewProjectForm,
  validateNewProject,
  type NewProjectErrors,
  type NewProjectForm,
} from "./newProjectForm";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  properties: PropertyWithProjects[];
  /** Activo preseleccionado (?activo= en la URL). */
  defaultPropertyId?: string | null;
}

const TYPE_OPTIONS = PROJECT_TYPES.map((value) => ({ value, label: PROJECT_TYPE_LABELS[value] }));
/** [0085] Un solar sin construir solo admite obra nueva o la limpieza del solar. */
const SOLAR_OPTIONS = [
  { value: "obra_nueva", label: PROJECT_TYPE_LABELS.obra_nueva },
  { value: "mantenimiento", label: "Limpieza del solar" },
];

/**
 * Modal «Iniciar proyecto en mi propiedad» del MVP (?nuevo=1). La pantalla lo monta solo
 * mientras está abierto, así cada apertura empieza con el formulario limpio.
 */
export function NewProjectModal({
  open,
  onClose,
  properties,
  defaultPropertyId,
}: NewProjectModalProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const openProject = useOpenProject();
  const active = properties.filter((property) => property.status !== "archived");
  // Un solo expediente abierto por propiedad (0084): las ocupadas salen desactivadas con el motivo.
  const openCode = (property: PropertyWithProjects) =>
    property.projects.find((project) => project.phase !== "archivo")?.project_code;
  const free = active.filter((property) => !openCode(property));
  const initialId =
    (defaultPropertyId && free.find((p) => p.id === defaultPropertyId)?.id) || free[0]?.id;
  const [form, setForm] = useState<NewProjectForm>(() => emptyNewProjectForm(initialId));
  const [errors, setErrors] = useState<NewProjectErrors>({});

  const update = <K extends keyof NewProjectForm>(key: K, value: NewProjectForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));
  const selected = active.find((item) => item.id === form.propertyId);
  const isSolar = selected?.build_status === "solar";
  const typeOptions = isSolar ? SOLAR_OPTIONS : TYPE_OPTIONS;
  const chooseProperty = (propertyId: string) =>
    setForm((current) => {
      const solar = active.find((item) => item.id === propertyId)?.build_status === "solar";
      const keep =
        !solar || current.projectType === "obra_nueva" || current.projectType === "mantenimiento";
      return { ...current, propertyId, projectType: keep ? current.projectType : "obra_nueva" };
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateNewProject(form);
    setErrors(found);
    if (Object.keys(found).length) return;
    const property = active.find((item) => item.id === form.propertyId);
    openProject.mutate(
      { form, propertyName: property?.name },
      {
        onSuccess: ({ project, letterError }) => {
          if (letterError) {
            toast.show({
              tone: "warning",
              title: "Expediente creado sin la carta",
              description: `${errorMessage(letterError)} Vuelve a cargarla desde la ficha del expediente.`,
              duration: 0,
            });
          } else {
            toast.show({
              tone: "success",
              title: "Expediente abierto",
              description: form.letter
                ? `${project.project_code}: la carta pasa a revisión de Arquitectura.`
                : `${project.project_code}: su profesional recibió el encargo para aceptarlo.`,
            });
          }
          onClose();
          navigate(`/propietario/mis-propiedades/${project.id}`);
        },
        onError: (error) =>
          toast.show({
            tone: "error",
            title: "No fue posible abrir el expediente",
            description: errorMessage(error),
          }),
      },
    );
  };

  const saving = openProject.isPending;
  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="Iniciar proyecto en mi propiedad"
      description="Costasur genera el número del expediente. Al abrirlo usted autoriza a su profesional: no hace falta carta ni otro paso."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="owner-new-project"
            loading={saving}
            disabled={free.length === 0}
          >
            {saving ? "Abriendo expediente…" : "Abrir expediente"}
          </Button>
        </>
      }
    >
      {free.length === 0 ? (
        <p className="text-sm text-muted">
          {active.length === 0
            ? "No tienes propiedades activas sobre las que abrir un expediente."
            : "Todas tus propiedades tienen un expediente abierto: los cambios, ampliaciones y permisos se piden desde «Solicitudes» en la tarjeta de cada propiedad."}
        </p>
      ) : (
        <form id="owner-new-project" noValidate onSubmit={submit} className="space-y-5">
          <FormField label="Propiedad" required error={errors.propertyId}>
            <Select
              value={form.propertyId}
              onChange={(event) => chooseProperty(event.target.value)}
              options={active.map((item) => ({
                value: item.id,
                label: openCode(item)
                  ? `${item.property_code} — ${item.name} (expediente ${openCode(item)} abierto)`
                  : `${item.property_code} — ${item.name}`,
                disabled: Boolean(openCode(item)),
              }))}
            />
          </FormField>
          {/* Sin «Nombre del proyecto»: el expediente se llama como la villa o el solar. */}
          <FormField
            label="Tipo de obra"
            required
            hint={
              isSolar
                ? "Solar sin construir: obra nueva o limpieza. La verja perimetral va con los planos de la obra."
                : `Recorrido: ${PROCEDURE_TRACK_LABELS[PROCEDURE_TRACK[form.projectType]]}.`
            }
          >
            <Select
              value={form.projectType}
              onChange={(event) => update("projectType", event.target.value as ProjectType)}
              options={typeOptions}
            />
          </FormField>
          <FormField
            label="Correo del arquitecto o del contratista"
            required
            error={errors.architectEmail}
            hint="Al abrir el proyecto queda autorizado: el CDE genera la carta de autorización con estos datos y su profesional acepta el encargo."
          >
            <Input
              type="email"
              autoComplete="off"
              value={form.architectEmail}
              onChange={(event) => update("architectEmail", event.target.value)}
              placeholder="arquitecto@costasur.com"
            />
          </FormField>
        </form>
      )}
    </Modal>
  );
}
