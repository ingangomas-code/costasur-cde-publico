import type { AnnotationVisibility } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { Button, FormField, Select, Textarea } from "../../../ui";
import { useCreateAnnotation } from "../api";
import { annotationNeedsContent } from "../annotations";
import { ANNOTATION_TYPES, ANNOTATION_VISIBILITY } from "../labels";
import { permissionAwareMessage } from "../logic";
import type { AnnotationDraft } from "./AnnotationOverlay";

export const VISIBILITY_OPTIONS = (
  Object.keys(ANNOTATION_VISIBILITY) as AnnotationVisibility[]
).map((value) => ({
  value,
  label: `${ANNOTATION_VISIBILITY[value].label} · ${ANNOTATION_VISIBILITY[value].hint}`,
}));

interface AnnotationComposerProps {
  versionId: string;
  pageNumber: number;
  draft: AnnotationDraft;
  visibility: AnnotationVisibility;
  onVisibilityChange: (value: AnnotationVisibility) => void;
  onCancel: () => void;
  onSaved: (id: string) => void;
}

/** Formulario de la anotación en curso (texto y visibilidad) antes de guardarla. */
export function AnnotationComposer({
  versionId,
  pageNumber,
  draft,
  visibility,
  onVisibilityChange,
  onCancel,
  onSaved,
}: AnnotationComposerProps) {
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const create = useCreateAnnotation(versionId);
  const meta = ANNOTATION_TYPES[draft.type];
  const needsContent = annotationNeedsContent(draft.type);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (needsContent && !content.trim()) {
      setError(`Escribe el texto ${meta.of}.`);
      return;
    }
    setError(null);
    const rect = draft.rect;
    try {
      const { annotation } = await create.mutateAsync({
        annotationType: draft.type,
        pageNumber,
        x: rect.x,
        y: rect.y,
        width: "width" in rect ? rect.width : null,
        height: "height" in rect ? rect.height : null,
        content: content.trim() || null,
        visibility,
      });
      onSaved(annotation.id);
    } catch (reason) {
      setError(permissionAwareMessage(reason, "No fue posible guardar la anotación."));
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-label="Nueva anotación"
      className="flex flex-col gap-3 rounded-panel border border-accent-line bg-accent-soft p-3"
    >
      <p className="text-label font-semibold text-ink">
        Nueva anotación · {meta.label} · página {pageNumber}
      </p>
      <FormField label="Texto" required={needsContent}>
        <Textarea
          rows={3}
          autoFocus
          maxLength={4000}
          value={content}
          disabled={create.isPending}
          placeholder={needsContent ? "Describe la observación" : "Opcional"}
          onChange={(event) => setContent(event.target.value)}
        />
      </FormField>
      <FormField label="Visibilidad">
        <Select
          value={visibility}
          disabled={create.isPending}
          options={VISIBILITY_OPTIONS}
          onChange={(event) => onVisibilityChange(event.target.value as AnnotationVisibility)}
        />
      </FormField>
      {error && (
        <p
          role="alert"
          className="rounded-panel border border-danger-line bg-danger-soft px-3 py-2 text-body text-danger"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={create.isPending}>
          Cancelar
        </Button>
        <Button size="sm" type="submit" icon="save" loading={create.isPending}>
          Guardar anotación
        </Button>
      </div>
    </form>
  );
}
