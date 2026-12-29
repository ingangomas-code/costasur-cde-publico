import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { DEMO_PROFILES, homePath } from "../../app/areas";
import { usePersonas } from "../../features/auth/api";
import { errorMessage } from "../../lib/api";
import { primaryRole } from "../../lib/roles";
import { useSession } from "../../lib/session";
import { Button, FormField, Input } from "../../ui";
import { LoginBrand } from "./LoginBrand";
import { LoginHeader } from "./LoginHeader";
import { ProfileGrid } from "./ProfileGrid";

/**
 * Entrada del MVP (Login.tsx): perfil de demostración + campos de usuario y contraseña
 * deshabilitados. Con sesión activa lleva al destino del rol (`destinations` del MVP).
 */
export default function LoginPage() {
  const { profile, primaryRole: role, signInAs } = useSession();
  const personas = usePersonas();
  const navigate = useNavigate();
  const [selected, setSelected] = useState("propietario");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (profile) return <Navigate to={homePath(role)} replace />;

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const target = DEMO_PROFILES.find((item) => item.value === selected);
    const persona = personas.data?.find((item) => primaryRole(item.roles) === target?.role);
    if (!target || !persona) {
      setError(
        personas.error ? errorMessage(personas.error) : "No hay una persona demo para ese perfil.",
      );
      return;
    }
    setSubmitting(true);
    try {
      await signInAs(persona.id);
      navigate(homePath(target.role), { replace: true });
    } catch (reason) {
      setError(errorMessage(reason, "No fue posible iniciar sesión."));
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] gap-2 bg-canvas p-2 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
      <LoginBrand />
      <div className="flex min-w-0 flex-col max-lg:order-first max-lg:contents">
        <div className="max-lg:order-first">
          <LoginHeader />
        </div>
        <div id="cde-login" className="flex flex-1 items-center justify-center px-4 py-6 md:px-8">
          <form
            onSubmit={(event) => void handleLogin(event)}
            className="w-full max-w-[640px] space-y-6"
          >
            {error && (
              <div
                role="alert"
                className="rounded-panel bg-danger-soft px-4 py-3 text-body text-danger"
              >
                {error}
              </div>
            )}
            <div>
              <label
                htmlFor="cde-perfil"
                className="mb-3 block pl-1.5 text-heading text-ink sm:mb-4"
              >
                Perfil de Demostración
              </label>
              <select
                id="cde-perfil"
                value={selected}
                onChange={(event) => setSelected(event.target.value)}
                className="peer sr-only"
              >
                {DEMO_PROFILES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <ProfileGrid value={selected} onChange={setSelected} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Usuario / Correo Electrónico">
                <Input readOnly aria-disabled="true" placeholder="usuario@costasur.com" />
              </FormField>
              <FormField label="Contraseña">
                <Input type="password" readOnly aria-disabled="true" placeholder="••••••••" />
              </FormField>
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Button
                type="submit"
                variant="dark"
                size="lg"
                loading={submitting}
                iconRight="arrow_forward"
                className="h-11 shrink-0 px-6"
              >
                {submitting ? "Accediendo..." : "Iniciar Sesión"}
              </Button>
              <p className="text-caption text-pretty text-muted">
                *Info Demo: Seleccione un perfil para explorar el entorno de demostración del CDE
                Costasur.
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
