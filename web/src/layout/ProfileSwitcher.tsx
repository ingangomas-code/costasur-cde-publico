import { useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import { DEMO_PROFILES, DESTINATIONS, type AreaKey } from "../app/areas";
import { TOPBAR_DEFAULT, TOPBAR_INFO } from "../app/navigation";
import { usePersonas } from "../features/auth/api";
import { errorMessage } from "../lib/api";
import { primaryRole } from "../lib/roles";
import { useSession } from "../lib/session";
import { cn, Icon, useToast } from "../ui";

/** Perfil del selector que corresponde a cada área (ROLE_TO_PROFILE del MVP). */
const AREA_TO_PROFILE: Record<AreaKey, string> = {
  admin: "admin",
  gobernanza: "gobernanza",
  propietario: "propietario",
  arquitecto: "arquitecto",
  contratista: "contratista",
  "revision-tecnica": "arquitectura",
  "control-obras": "obras",
  legal: "legal",
  electrica: "electrica",
  hidrosanitaria: "hidrosanitaria",
  paisajismo: "paisajismo",
  mensura: "mensura",
  seguridad: "seguridad",
};

/**
 * Perfil en uso, al pie del menú, y selector «Cambiar perfil de demostración» (solo modo persona).
 * Fuera del modo persona se queda en quién es, sin selector.
 */
export function ProfileSwitcher({
  area,
  collapsed = false,
  variant = "menu",
}: {
  area: AreaKey;
  collapsed?: boolean;
  /**
   * «menu»: al pie del menú. «bar»: en la barra superior del teléfono, donde el menú está cerrado
   * y el perfil tiene que cambiarse sin abrirlo.
   */
  variant?: "menu" | "bar";
}) {
  const { authMode, signInAs } = useSession();
  const personas = usePersonas(authMode === "persona");
  const [switching, setSwitching] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();
  const current = AREA_TO_PROFILE[area];

  const { title, displayRole } = TOPBAR_INFO[area] ?? TOPBAR_DEFAULT;

  if (authMode !== "persona") {
    if (variant === "bar") return <BarName title={title} role={displayRole} />;
    return (
      <div
        className={cn("flex items-center gap-2.5", collapsed ? "justify-center" : "mx-2.5 p-1.5")}
      >
        <Avatar />
        {!collapsed && <span className="truncate text-label text-ink">{displayRole}</span>}
      </div>
    );
  }

  const onChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const target = DEMO_PROFILES.find((profile) => profile.value === event.target.value);
    const persona = personas.data?.find((item) => primaryRole(item.roles) === target?.role);
    if (!target || !persona || target.value === current) return;
    setSwitching(true);
    try {
      await signInAs(persona.id);
      navigate(DESTINATIONS[target.role], { replace: true });
    } catch (error) {
      toast.show({
        tone: "error",
        title: "No fue posible cambiar de perfil.",
        description: errorMessage(error),
      });
    } finally {
      setSwitching(false);
    }
  };

  // El selector nativo cubre la fila: mismo control, teclado y lista del sistema.
  const select = (
    <select
      aria-label="Cambiar perfil de demostración"
      value={current}
      onChange={(event) => void onChange(event)}
      disabled={switching || !personas.data}
      className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0 outline-none disabled:cursor-wait"
    >
      {DEMO_PROFILES.map((profile) => (
        <option key={profile.value} value={profile.value}>
          {profile.label}
        </option>
      ))}
    </select>
  );

  if (variant === "bar") {
    return (
      <div
        className={cn(
          "relative flex h-11 max-w-full min-w-0 items-center gap-2 rounded-full bg-canvas-sunken pr-2 pl-3.5",
          "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
          (switching || !personas.data) && "opacity-70",
        )}
      >
        <BarName title={title} role={displayRole} />
        <Icon name="unfold_more" size={18} className="shrink-0 text-muted" />
        {select}
      </div>
    );
  }

  return (
    <label
      className={cn(
        "relative flex cursor-pointer items-center gap-2.5 rounded-full transition-colors hover:bg-accent-line/40",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        collapsed ? "mx-auto w-10 justify-center py-0.5" : "mx-2.5 py-1.5 pr-3 pl-1.5",
        (switching || !personas.data) && "cursor-wait opacity-70",
      )}
      title={collapsed ? "Cambiar perfil de demostración" : undefined}
    >
      <Avatar />
      {!collapsed && (
        <>
          <span aria-hidden className="min-w-0 flex-1">
            <span className="block truncate text-label text-ink">{displayRole}</span>
            <span className="block truncate text-caption text-muted">Cambiar perfil</span>
          </span>
          <Icon name="unfold_more" size={18} className="text-muted" />
        </>
      )}
      {select}
    </label>
  );
}

/** Área y papel en la barra del teléfono. */
function BarName({ title, role }: { title: string; role: string }) {
  return (
    <div className="min-w-0">
      <h2 className="truncate text-label text-ink">{title}</h2>
      <p className="-mt-0.5 truncate text-caption text-muted">{role}</p>
    </div>
  );
}

function Avatar() {
  return (
    <span
      aria-hidden
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-linear-150 from-accent-mid via-accent to-brand-blue text-white"
    >
      <Icon name="person" size={20} />
    </span>
  );
}
