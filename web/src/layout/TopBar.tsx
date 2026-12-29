import { useState } from "react";
import type { AreaKey } from "../app/areas";
import { TOPBAR_DEFAULT, TOPBAR_INFO } from "../app/navigation";
import { CostasurLogo } from "../brand/CostasurLogo";
import { useFinish } from "../lib/finish";
import { Icon, IconButton } from "../ui";
import { NotificationCenter } from "./NotificationCenter";
import { ProfileSwitcher } from "./ProfileSwitcher";
import { SearchField } from "./SearchField";
import { usePhone } from "./usePhone";

interface TopBarProps {
  area: AreaKey;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onToggleMobileMenu: () => void;
  /** Hueco para el título del expediente abierto (escritorio). */
  onSlot?: (element: HTMLElement | null) => void;
}

/**
 * TopBar del MVP: menú, búsqueda, acabado y notificaciones. El área se lee una sola vez, en el
 * menú y en el título de la pantalla; aquí el nombre queda para lectores de pantalla y el teléfono.
 */
export function TopBar({
  area,
  collapsed,
  onToggleCollapsed,
  onToggleMobileMenu,
  onSlot,
}: TopBarProps) {
  const { title, displayRole } = TOPBAR_INFO[area] ?? TOPBAR_DEFAULT;
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const finish = useFinish();
  const phone = usePhone();

  return (
    <header
      data-glass="bar"
      className="sticky top-0 z-30 flex w-full shrink-0 flex-col justify-center bg-canvas/90 px-3 py-2 backdrop-blur-xl md:static"
    >
      <div className="flex items-center gap-1.5">
        <IconButton
          icon="menu"
          label="Abrir menú"
          onClick={onToggleMobileMenu}
          className="md:hidden"
        />
        <IconButton
          icon={collapsed ? "left_panel_open" : "left_panel_close"}
          label={collapsed ? "Ampliar menú lateral" : "Plegar menú lateral"}
          onClick={onToggleCollapsed}
          className="max-md:hidden"
        />
        {phone ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <CostasurLogo
              variant="isotipo"
              tone="color"
              height={28}
              className="shrink-0 max-sm:hidden"
            />
            <ProfileSwitcher area={area} variant="bar" />
          </div>
        ) : (
          <div className="sr-only">
            <h2>{title}</h2>
            <p>{displayRole}</p>
          </div>
        )}
        <div ref={onSlot} className="peer/slot hidden min-w-0 flex-1 md:flex md:empty:hidden" />
        <SearchField
          className="hidden w-full max-w-80 md:flex peer-[:not(:empty)]/slot:max-w-64 peer-[:not(:empty)]/slot:shrink-0 peer-[:not(:empty)]/slot:max-lg:hidden"
          placeholder="Buscar por nombre, código..."
        />
        {area === "revision-tecnica" && (
          <div className="ml-4 hidden min-w-0 items-center gap-1.5 text-label font-normal whitespace-nowrap text-muted xl:flex peer-[:not(:empty)]/slot:max-[1700px]:hidden">
            <span>Trabajo en Progreso</span>
            <Icon name="chevron_right" size={18} className="text-subtle" />
            <span className="font-medium text-accent-strong">Compartido</span>
            <Icon name="chevron_right" size={18} className="text-subtle" />
            <span>Publicado</span>
          </div>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1">
          <IconButton
            icon="search"
            label="Buscar"
            onClick={() => setShowMobileSearch((value) => !value)}
            className="md:hidden"
          />
          {finish.available && (
            // Interruptor: nombre fijo y el estado en aria-pressed (activo = cristal).
            <IconButton
              icon="blur_on"
              label="Acabado cristal"
              aria-pressed={finish.value === "glass"}
              onClick={finish.toggle}
              className={finish.value === "glass" ? "bg-accent-soft text-accent" : undefined}
            />
          )}
          <NotificationCenter />
        </div>
      </div>

      {showMobileSearch && (
        <SearchField
          className="mt-2 md:hidden"
          placeholder="Buscar por nombre, código, contratista..."
          autoFocus
          clearable
        />
      )}
    </header>
  );
}
