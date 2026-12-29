import { DEMO_PROFILES } from "../../app/areas";
import { cn, Icon } from "../../ui";

/** Icono de cada perfil: el mismo lenguaje del menú de su área. */
const ICONS: Record<string, string> = {
  propietario: "home",
  legal: "gavel",
  arquitectura: "fact_check",
  arquitecto: "architecture",
  contratista: "construction",
  obras: "engineering",
  electrica: "bolt",
  hidrosanitaria: "water_drop",
  paisajismo: "park",
  mensura: "straighten",
  seguridad: "shield",
  admin: "account_balance",
  gobernanza: "admin_panel_settings",
};

/**
 * Los 13 perfiles a la vista, en dos columnas. Es la cara visible del selector «Perfil de
 * Demostración», que sigue siendo el control para teclado y lectores de pantalla: por eso estos
 * botones quedan fuera del orden de tabulación y del árbol de accesibilidad.
 */
export function ProfileGrid({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "grid grid-cols-1 gap-x-3 gap-y-1 rounded-panel sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-7",
        "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-6 peer-focus-visible:outline-accent",
      )}
    >
      {DEMO_PROFILES.map((profile) => {
        const selected = profile.value === value;
        return (
          <button
            key={profile.value}
            type="button"
            tabIndex={-1}
            onClick={() => onChange(profile.value)}
            className={cn(
              "flex h-11 min-w-0 items-center gap-3 rounded-full pr-4 pl-1.5 text-left text-label transition-colors",
              selected
                ? "bg-accent-soft text-ink"
                : "font-normal text-ink-soft hover:bg-canvas-sunken",
            )}
          >
            <span
              className={cn(
                "grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors",
                selected ? "bg-accent text-white" : "bg-accent-soft text-accent",
              )}
            >
              <Icon name={ICONS[profile.value] ?? "person"} size={18} />
            </span>
            <span className="min-w-0 flex-1 truncate">{profile.label}</span>
            {selected && <Icon name="check" size={18} className="text-accent" />}
          </button>
        );
      })}
    </div>
  );
}
