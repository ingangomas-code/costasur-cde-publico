import type { AnnotationThreadView } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Icon, Textarea, useToast } from "../../ui";
import { useCreateAnnotation } from "../documents/api";
import { annotationNeedsContent } from "../documents/annotations";
import { ANNOTATION_TYPES } from "../documents/labels";
import type { SheetContext } from "../documents/pdf/PdfViewer";
import { COMMENTS_ANCHOR, revealInViewer } from "./CommentThreads";

/**
 * Columna derecha de quien revisa (0091): solo para escribir y marcar. Con una marca puesta en la
 * lámina, su formulario; si no, la ayuda y el comentario general. Lo publicado queda debajo del
 * documento, ligado a la versión vigente.
 */
export function CommentComposer({
  sheet,
  documentId,
  threads,
  isCurrent,
  versionNumber,
  currentNumber,
  kind,
}: {
  sheet: SheetContext;
  documentId: string;
  threads: AnnotationThreadView[];
  isCurrent: boolean;
  versionNumber: number;
  currentNumber: number;
  /** «plano» (Planos) o «documento» (Documentación). */
  kind: "plano" | "documento";
}) {
  if (!isCurrent) {
    return (
      <p className="flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
        <Icon name="history" size={16} className="mt-0.5 shrink-0 text-subtle" />
        Estás viendo la v{versionNumber}, que es anterior. Solo se comenta la versión vigente (v
        {currentNumber}).
      </p>
    );
  }
  if (sheet.draft) {
    return (
      <DraftForm
        key={`${sheet.draft.type}:${sheet.draft.rect.x}:${sheet.draft.rect.y}`}
        sheet={sheet}
        documentId={documentId}
        versionNumber={versionNumber}
      />
    );
  }
  return (
    <div>
      {kind === "plano" && (
        <p className="flex items-start gap-2 rounded-panel bg-canvas-sunken p-3 text-caption text-muted">
          <Icon name="touch_app" size={16} className="mt-0.5 shrink-0 text-subtle" />
          <span>
            Elige una herramienta en la barra del plano y marca el punto. El comentario queda{" "}
            <b className="font-semibold text-ink-soft">debajo del plano</b>, ligado a la v
            {versionNumber}.
          </span>
        </p>
      )}
      <GeneralComment sheet={sheet} documentId={documentId} kind={kind} />
      {threads.length > 0 && (
        <div className="mt-3">
          <Button size="sm" variant="ghost" icon="south" onClick={() => showComments(documentId)}>
            Ver los {threads.length} comentarios bajo el {kind}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Abre la lista de comentarios de debajo del documento y la trae a la vista. */
function showComments(documentId: string) {
  const block = document.querySelector<HTMLDetailsElement>(`[${COMMENTS_ANCHOR}="${documentId}"]`);
  if (!block) return;
  block.open = true;
  revealInViewer(block, "start");
}

function DraftForm({
  sheet,
  documentId,
  versionNumber,
}: {
  sheet: SheetContext;
  documentId: string;
  versionNumber: number;
}) {
  const draft = sheet.draft!;
  const create = useCreateAnnotation(sheet.versionId, documentId);
  const [content, setContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const meta = ANNOTATION_TYPES[draft.type];
  const needsContent = annotationNeedsContent(draft.type);
  const fresh = draft.type === "note" ? "nueva" : "nuevo";

  async function publish(event: FormEvent) {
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
        pageNumber: sheet.pageNumber,
        x: rect.x,
        y: rect.y,
        width: "width" in rect ? rect.width : null,
        height: "height" in rect ? rect.height : null,
        content: content.trim() || null,
        // Lo leen y lo responden quien tramita y el contratista; el propietario no lo ve.
        visibility: "project_members",
      });
      sheet.clearDraft();
      sheet.select({ ...annotation });
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  return (
    <form
      onSubmit={publish}
      noValidate
      aria-label="Nuevo comentario"
      className="flex flex-col gap-3 rounded-panel border border-accent-line bg-accent-soft p-3"
    >
      <p className="text-label font-semibold text-ink">
        {meta.label} {fresh} · v{versionNumber}
      </p>
      <FormField label="Texto" required={needsContent}>
        <Textarea
          rows={3}
          autoFocus
          maxLength={4000}
          value={content}
          disabled={create.isPending}
          placeholder="Qué hay que corregir o verificar"
          onChange={(event) => setContent(event.target.value)}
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
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={sheet.clearDraft} disabled={create.isPending}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" icon="send" loading={create.isPending}>
          Publicar
        </Button>
      </div>
    </form>
  );
}

/** Comentario sobre el plano o el documento completo, sin marca en la lámina. */
function GeneralComment({
  sheet,
  documentId,
  kind,
}: {
  sheet: SheetContext;
  documentId: string;
  kind: "plano" | "documento";
}) {
  const create = useCreateAnnotation(sheet.versionId, documentId);
  const toast = useToast();
  const [content, setContent] = useState("");

  async function publish(event: FormEvent) {
    event.preventDefault();
    const text = content.trim();
    if (!text) return;
    try {
      const { annotation } = await create.mutateAsync({
        annotationType: "comment",
        pageNumber: sheet.pageNumber,
        content: text,
        visibility: "project_members",
      });
      setContent("");
      sheet.select({ ...annotation });
    } catch (reason) {
      toast.show({
        tone: "error",
        title: "No se pudo publicar",
        description: errorMessage(reason),
      });
    }
  }

  return (
    <form
      onSubmit={publish}
      aria-label="Comentario general"
      className="mt-3 flex flex-col gap-3 rounded-panel border border-line p-3"
    >
      <p className="text-label font-semibold text-ink">Comentario general</p>
      <Textarea
        rows={3}
        aria-label="Comentario general"
        maxLength={4000}
        value={content}
        disabled={create.isPending}
        placeholder={kind === "plano" ? "Sobre el plano completo" : "Sobre este documento"}
        onChange={(event) => setContent(event.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button
          type="submit"
          variant="primary"
          icon="send"
          loading={create.isPending}
          disabled={!content.trim()}
        >
          Publicar
        </Button>
      </div>
    </form>
  );
}
