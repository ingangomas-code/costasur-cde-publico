import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { Button, Input, useToast } from "../../ui";
import { projectKeys } from "../projects/api";

/**
 * Control de Obras: el alcance excede el mantenimiento (Manual §2.4). La obra se paraliza y
 * se pide el cambio a trámite mayor (R4.3).
 */
export function ScopeAlertForm({ projectId }: { projectId: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      aria-label="Alertar que el alcance excede el mantenimiento"
      className="space-y-2 rounded-panel bg-canvas-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        api
          .post(`/api/projects/${projectId}/alerta-alcance`, { note })
          .then(
            () => {
              toast.show({
                tone: "warning",
                title: "Obra paralizada por exceso de alcance",
                description: "Se pidió el cambio a trámite mayor.",
              });
              setNote("");
              return queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
            },
            (error: unknown) =>
              toast.show({
                tone: "error",
                title: "No fue posible emitir la alerta",
                description: errorMessage(error),
              }),
          )
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-sm text-muted">
        ¿Los trabajos van más allá del mantenimiento (muros, fachada, volumetría)? La obra se
        paraliza y se exige el trámite mayor.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Qué excede el mantenimiento"
          placeholder="Qué excede el mantenimiento"
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button type="submit" size="sm" variant="danger" disabled={note.trim().length < 5 || busy}>
          Alertar y paralizar
        </Button>
      </div>
    </form>
  );
}
