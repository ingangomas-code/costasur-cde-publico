import type { DeliveryFormOwner } from "@cde/shared";
import { useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { useSession } from "../../lib/session";
import { Button, ErrorState, FormField, Icon, Input, SkeletonText, useToast } from "../../ui";
import { SectionTitle } from "../portal/PageLayout";
import { useDeliveryFormOwner, useSaveDeliveryFormOwner } from "./api";

/**
 * Datos del propietario para el Formulario de Entrega (§2, formulario dual). Los llena el
 * propietario, no su arquitecto; vienen prellenados de su perfil. Son datos personales: los
 * ven quien tramita y Revisión Técnica, nunca Administración General.
 */
export function OwnerFormDataCard({ projectId }: { projectId: string }) {
  const query = useDeliveryFormOwner(projectId);
  return (
    <section className="rounded-panel border border-line bg-surface p-6">
      <div className="flex items-start gap-3">
        <Icon name="badge" size={30} className="text-accent" />
        <div className="min-w-0 flex-1">
          <SectionTitle
            eyebrow="Formulario de Entrega · sus datos"
            title="Datos del propietario"
            aside={
              query.data?.complete && (
                <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-semibold text-success">
                  Completos
                </span>
              )
            }
          />
          <p className="mt-2 text-sm text-muted">
            Su arquitecto llena la parte técnica; estos datos son suyos. Los ven su arquitecto y
            Arquitectura de Costasur.
          </p>
        </div>
      </div>
      <div className="mt-5">
        {query.isLoading ? (
          <SkeletonText lines={3} />
        ) : query.error || !query.data ? (
          <ErrorState error={query.error} compact onRetry={() => void query.refetch()} />
        ) : (
          <OwnerForm
            key={query.data.owner?.updated_at ?? "nuevo"}
            projectId={projectId}
            saved={query.data.owner}
          />
        )}
      </div>
    </section>
  );
}

function OwnerForm({ projectId, saved }: { projectId: string; saved: DeliveryFormOwner | null }) {
  const toast = useToast();
  const { profile } = useSession();
  const save = useSaveDeliveryFormOwner(projectId);
  // Sin datos guardados, se parte del perfil: nombre y correo.
  const [first, ...rest] = (profile?.display_name ?? "").split(" ");
  const [nombres, setNombres] = useState(saved?.nombres ?? first ?? "");
  const [apellidos, setApellidos] = useState(saved?.apellidos ?? rest.join(" "));
  const [telefono, setTelefono] = useState(saved?.telefono ?? "");
  const [correo, setCorreo] = useState(saved?.correo ?? profile?.email ?? "");
  const [documento, setDocumento] = useState(saved?.documento_identidad ?? "");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save
      .mutateAsync({
        nombres,
        apellidos,
        telefono: telefono.trim() || null,
        correo: correo.trim() || null,
        documento: documento.trim() || null,
      })
      .then(
        () => toast.show({ tone: "success", title: "Sus datos quedaron guardados" }),
        (error: unknown) =>
          toast.show({
            tone: "error",
            title: "No fue posible guardar sus datos",
            description: errorMessage(error),
          }),
      );
  };

  return (
    <form onSubmit={submit} aria-label="Datos del propietario" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Nombres" required>
          <Input value={nombres} maxLength={120} onChange={(e) => setNombres(e.target.value)} />
        </FormField>
        <FormField label="Apellidos" required>
          <Input value={apellidos} maxLength={120} onChange={(e) => setApellidos(e.target.value)} />
        </FormField>
        <FormField label="Teléfono" hint="Un teléfono o un correo">
          <Input
            type="tel"
            value={telefono}
            maxLength={20}
            onChange={(e) => setTelefono(e.target.value)}
          />
        </FormField>
        <FormField label="Correo electrónico">
          <Input
            type="email"
            value={correo}
            maxLength={200}
            onChange={(e) => setCorreo(e.target.value)}
          />
        </FormField>
        <FormField label="Cédula o pasaporte" hint="Opcional">
          <Input value={documento} maxLength={30} onChange={(e) => setDocumento(e.target.value)} />
        </FormField>
      </div>
      <Button
        type="submit"
        disabled={save.isPending || !nombres.trim() || !apellidos.trim()}
        className="w-full sm:w-auto"
      >
        {save.isPending ? "Guardando…" : "Guardar mis datos"}
      </Button>
    </form>
  );
}
