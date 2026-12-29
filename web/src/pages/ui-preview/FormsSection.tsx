import { useState } from "react";
import { PROJECT_TYPE_LABELS } from "../../features/projects/labels";
import { Button, Card, FormField, Input, Select, Textarea, useToast } from "../../ui";
import { Section } from "./Section";

const typeOptions = Object.entries(PROJECT_TYPE_LABELS).map(([value, label]) => ({ value, label }));

/** Formulario de ejemplo: etiquetas asociadas, ayuda, validación y aviso al enviar. */
export function FormsSection() {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const titleError = submitted && title.trim().length < 5 ? "Escribe al menos 5 caracteres." : null;

  return (
    <Section
      id="formularios"
      title="Formularios"
      description="Cada control tiene etiqueta; la ayuda y los errores se enlazan con aria-describedby."
    >
      <Card>
        <form
          noValidate
          className="grid gap-5 md:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            setSubmitted(true);
            if (title.trim().length >= 5) {
              toast.show({
                tone: "success",
                title: "Formulario válido",
                description: "Vista previa: no se envía nada.",
              });
            }
          }}
        >
          <FormField
            label="Título del expediente"
            required
            error={titleError}
            hint="Visible para el propietario."
          >
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Villa — Ampliación"
            />
          </FormField>
          <FormField label="Tipo de obra" required>
            <Select options={typeOptions} placeholder="Selecciona…" defaultValue="" />
          </FormField>
          <FormField label="Correo del arquitecto" hint="Recibirá la invitación al expediente.">
            <Input type="email" placeholder="arquitecto@ejemplo.com" />
          </FormField>
          <FormField label="Código (asignado por la BD)">
            <Input value="CDE-2026-0007" disabled readOnly />
          </FormField>
          <FormField label="Descripción" className="md:col-span-2">
            <Textarea placeholder="Alcance de la obra, observaciones…" />
          </FormField>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button
              variant="ghost"
              onClick={() => {
                setTitle("");
                setSubmitted(false);
              }}
            >
              Limpiar
            </Button>
            <Button type="submit" icon="check">
              Validar
            </Button>
          </div>
        </form>
      </Card>
    </Section>
  );
}
