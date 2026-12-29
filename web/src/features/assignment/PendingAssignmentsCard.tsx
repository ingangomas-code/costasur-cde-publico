import type { PendingAssignment } from "@cde/shared";
import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Input, StatusBadge, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { PROJECT_TYPE_LABELS } from "../projects/labels";
import { useAcceptAssignment, useDeclineAssignment, usePendingAssignments } from "./api";
import { LetterLink } from "./AssignmentNotice";

const DAY = new Intl.DateTimeFormat("es-DO", {
  dateStyle: "medium",
  timeZone: "America/Santo_Domingo",
});

/**
 * «Encargos por aceptar» del arquitecto o del contratista (0085): el propietario los nombró al
 * abrir el proyecto; con un clic los acepta (y el expediente avanza) o los rechaza.
 */
export function PendingAssignmentsCard() {
  const query = usePendingAssignments();
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <section
      className="rounded-panel border border-line bg-surface p-6"
      aria-label="Encargos por aceptar"
    >
      <SectionTitle
        eyebrow="Le nombró el propietario"
        title="Encargos por aceptar"
        aside={<StatusBadge size="sm" tone="info" label={`${items.length} pendientes`} />}
      />
      <ul className="mt-4 divide-y divide-line">
        {items.map((item) => (
          <AssignmentRow key={item.project_id} item={item} />
        ))}
      </ul>
    </section>
  );
}

function AssignmentRow({ item }: { item: PendingAssignment }) {
  const toast = useToast();
  const accept = useAcceptAssignment();
  const decline = useDeclineAssignment();
  const [license, setLicense] = useState("");
  const [note, setNote] = useState("");
  const pending = accept.isPending || decline.isPending;
  const type =
    PROJECT_TYPE_LABELS[item.project_type as keyof typeof PROJECT_TYPE_LABELS] ?? item.project_type;

  return (
    <li className="space-y-3 py-4">
      <div className="text-sm">
        <p className="text-caption text-muted">{item.project_code}</p>
        <p className="mt-1 font-semibold text-ink">{item.project_title}</p>
        <p className="text-caption text-muted">
          {item.property_name} · {type} · como {item.role} · {DAY.format(new Date(item.created_at))}
        </p>
      </div>
      <LetterLink projectId={item.project_id} />
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={`Su número de licencia para ${item.project_code}`}
          placeholder="Su número de licencia (opcional)"
          value={license}
          maxLength={40}
          onChange={(e) => setLicense(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            void accept.mutateAsync({ projectId: item.project_id, license }).then(
              () =>
                toast.show({
                  tone: "success",
                  title: "Encargo aceptado",
                  description: `${item.project_code} ya está en sus proyectos.`,
                }),
              (error: unknown) =>
                toast.show({
                  tone: "error",
                  title: "No fue posible",
                  description: errorMessage(error),
                }),
            )
          }
        >
          Aceptar el encargo
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={`Motivo del rechazo de ${item.project_code}`}
          placeholder="Motivo (si lo rechaza)"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            void decline.mutateAsync({ projectId: item.project_id, note }).then(
              () =>
                toast.show({ tone: "info", title: "Encargo rechazado: se avisó al propietario" }),
              (error: unknown) =>
                toast.show({
                  tone: "error",
                  title: "No fue posible",
                  description: errorMessage(error),
                }),
            )
          }
        >
          Rechazar
        </Button>
      </div>
    </li>
  );
}
