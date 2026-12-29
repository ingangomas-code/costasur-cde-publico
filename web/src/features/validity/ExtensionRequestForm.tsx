import type { LicenseValidityStatus } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, FormField, Input, Select, Textarea, useToast } from "../../ui";
import { DocumentUploadButton, useProjectDocuments } from "../documents";
import { useRequestExtension } from "./api";
import { addDays, formatDay } from "./labels";

/**
 * Pedir la prórroga antes del vencimiento, con un cronograma nuevo (subido después de emitida
 * la licencia). La decide el Directorio de Planificación.
 */
export function ExtensionRequestForm({
  projectId,
  status,
}: {
  projectId: string;
  status: LicenseValidityStatus;
}) {
  const toast = useToast();
  const request = useRequestExtension(projectId);
  const documents = useProjectDocuments(projectId);
  const license = status.license!;
  const issued = license.issued_at ? Date.parse(license.issued_at) : 0;
  const schedules = (documents.data ?? [])
    .filter(
      (d) =>
        d.category === "cronograma" &&
        d.cde_state !== "archive" &&
        Date.parse(d.updated_at) >= issued,
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const min = addDays(license.expires_at!, 1);
  const suggested = addDays(license.expires_at!, 90);
  const [until, setUntil] = useState(
    status.max_until && suggested > status.max_until ? status.max_until : suggested,
  );
  const [reason, setReason] = useState("");
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const scheduleId = picked ?? uploaded ?? schedules[0]?.id ?? "";
  const valid =
    scheduleId !== "" &&
    reason.trim().length >= 10 &&
    until >= min &&
    until <= (status.max_until ?? until);

  const submit = () =>
    void request.mutateAsync({ until, reason, scheduleDocumentId: scheduleId }).then(
      () =>
        toast.show({
          tone: "success",
          title: "Prórroga enviada al Directorio de Planificación",
        }),
      (error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible pedir la prórroga",
          description: errorMessage(error),
        }),
    );

  // Sin <form>: el botón «Subir cronograma nuevo» abre un diálogo con su propio formulario, y
  // un formulario dentro de otro hace que el envío del diálogo llegue también a este.
  return (
    <div
      role="form"
      aria-label="Pedir prórroga"
      className="mt-4 space-y-3 rounded-panel bg-canvas-sunken p-4"
    >
      <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <FormField
          label="Nueva fecha de vencimiento"
          required
          hint={status.max_until ? `Hasta el ${formatDay(status.max_until)}` : undefined}
        >
          <Input
            type="date"
            min={min}
            max={status.max_until ?? undefined}
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </FormField>
        <FormField label="Justificación" required>
          <Textarea
            rows={2}
            maxLength={2000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {schedules.length > 0 ? (
          <FormField label="Cronograma nuevo" required className="min-w-0 flex-1">
            <Select
              value={scheduleId}
              onChange={(e) => setPicked(e.target.value)}
              options={schedules.map((d) => ({ value: d.id, label: d.title }))}
            />
          </FormField>
        ) : (
          <p className="flex-1 text-caption text-muted">
            {uploaded ? "Cronograma nuevo subido." : "Falta el cronograma nuevo de la obra."}
          </p>
        )}
        <DocumentUploadButton
          projectId={projectId}
          category="cronograma"
          fixedTitle="Cronograma de obra (prórroga)"
          label="Subir cronograma nuevo"
          onUploaded={(id) => setUploaded(id)}
        />
      </div>
      <Button size="sm" onClick={submit} disabled={!valid || request.isPending}>
        {request.isPending ? "Enviando…" : "Pedir prórroga"}
      </Button>
    </div>
  );
}
