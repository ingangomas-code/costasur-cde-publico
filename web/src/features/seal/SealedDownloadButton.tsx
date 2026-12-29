import { useState } from "react";
import { errorMessage } from "../../lib/api";
import { Button, Icon, IconButton, useToast } from "../../ui";
import { downloadSealed } from "./api";

/** «Descargar sellado»: el plano vigente con el sello, la marca de simulación y el QR (R2.5). */
export function SealedDownloadButton({
  versionId,
  compact = false,
}: {
  versionId: string;
  /** Solo el icono (barra del visor); el nombre aparece al pasar el puntero. */
  compact?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = () => {
    setBusy(true);
    downloadSealed(versionId)
      .catch((error: unknown) =>
        toast.show({
          tone: "error",
          title: "No fue posible sellar el plano",
          description: errorMessage(error),
        }),
      )
      .finally(() => setBusy(false));
  };
  if (compact) {
    return (
      <IconButton
        icon="verified"
        label={busy ? "Sellando…" : "Descargar sellado (con QR)"}
        onClick={download}
        disabled={busy}
      />
    );
  }
  return (
    <Button variant="secondary" onClick={download} disabled={busy}>
      <Icon name="verified" size={18} />
      <span>{busy ? "Sellando…" : "Descargar sellado"}</span>
    </Button>
  );
}
