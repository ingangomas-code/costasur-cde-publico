import { Icon } from "../../ui";

/** Pantalla «sin acceso» del MVP (RequireAuth.tsx), con el mismo texto. */
export default function AccessPendingPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="max-w-lg rounded-panel border border-line bg-surface p-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-panel bg-warning-soft text-warning">
          <Icon name="pending_actions" size={30} />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
          Acceso pendiente de autorización
        </h1>
        <p className="mt-3 text-muted">
          Tu cuenta existe, pero un Administrador General todavía debe activar tu perfil y asignar
          tu rol o membresía al proyecto correspondiente.
        </p>
      </div>
    </div>
  );
}
