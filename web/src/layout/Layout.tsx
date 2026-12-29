import { useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import type { AreaKey } from "../app/areas";
import { AssistantLauncher } from "../features/ai/AssistantLauncher";
import { useSession } from "../lib/session";
import { cn } from "../ui";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { TopBarSlotContext } from "./topbar-slot";

const COLLAPSE_KEY = "cde-sidebar-collapsed";

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "true";
  } catch {
    return false;
  }
}

/**
 * Layout del MVP: Sidebar fijo (colapsable, cajón en móvil) + TopBar + contenido. En escritorio el
 * contenido es una hoja blanca sobre el fondo de la aplicación y se desplaza por dentro (ADR 0023).
 */
export default function Layout({ area }: { area: AreaKey }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { signOut } = useSession();

  // Al navegar se cierra el cajón móvil (ajuste de estado durante el render, sin efecto).
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMobileMenuOpen(false);
  }

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, String(!value));
      } catch {
        // Preferencia visual local no disponible.
      }
      return !value;
    });
  };

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    await signOut();
    navigate("/", { replace: true });
  };

  return (
    <div
      data-glass="app"
      className="flex min-h-dvh bg-canvas md:h-dvh md:overflow-hidden md:bg-canvas-side md:p-2"
    >
      <a
        href="#contenido"
        className="sr-only z-50 rounded-control bg-surface px-4 py-2 text-label shadow-e1 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Saltar al contenido
      </a>
      <Sidebar
        area={area}
        collapsed={collapsed}
        mobileOpen={mobileMenuOpen}
        onCloseMobileMenu={() => setMobileMenuOpen(false)}
        onSignOut={handleSignOut}
      />
      <div
        data-glass="sheet"
        className={cn(
          "flex min-w-0 flex-1 flex-col bg-canvas transition-[margin] duration-200",
          "md:overflow-hidden md:rounded-panel md:border md:border-line",
          collapsed
            ? "md:ml-[calc(var(--spacing-sidebar-collapsed)-8px)]"
            : "md:ml-[calc(var(--spacing-sidebar)-8px)]",
        )}
      >
        <TopBar
          area={area}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          onSlot={setSlot}
          onToggleMobileMenu={() => setMobileMenuOpen((open) => !open)}
        />
        <main
          id="contenido"
          tabIndex={-1}
          className="relative flex-1 outline-none md:min-h-0 md:overflow-y-auto md:overscroll-contain"
        >
          <TopBarSlotContext.Provider value={slot}>
            <Outlet />
          </TopBarSlotContext.Provider>
        </main>
      </div>
      <AssistantLauncher />
    </div>
  );
}
