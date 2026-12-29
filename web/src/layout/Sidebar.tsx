import { useEffect, useRef } from "react";
import type { AreaKey } from "../app/areas";
import { cn, IconButton } from "../ui";
import { SidebarContent } from "./SidebarContent";

interface SidebarProps {
  area: AreaKey;
  collapsed: boolean;
  mobileOpen: boolean;
  onCloseMobileMenu: () => void;
  onSignOut: () => Promise<void>;
}

/** Sidebar del MVP: fijo a la izquierda en escritorio (260 px / 72 px plegado) y cajón en móvil. */
export function Sidebar({
  area,
  collapsed,
  mobileOpen,
  onCloseMobileMenu,
  onSignOut,
}: SidebarProps) {
  return (
    <>
      <nav
        aria-label="Menú principal"
        data-glass="side"
        data-collapsed={collapsed || undefined}
        className={cn(
          "fixed top-0 left-0 z-40 hidden h-dvh flex-col bg-canvas-side py-2 md:flex",
          "transition-[width] duration-200",
          collapsed ? "w-sidebar-collapsed" : "w-sidebar",
        )}
      >
        <SidebarContent area={area} collapsed={collapsed} onSignOut={onSignOut} />
      </nav>
      <MobileDrawer
        area={area}
        open={mobileOpen}
        onClose={onCloseMobileMenu}
        onSignOut={onSignOut}
      />
    </>
  );
}

function MobileDrawer({
  area,
  open,
  onClose,
  onSignOut,
}: {
  area: AreaKey;
  open: boolean;
  onClose: () => void;
  onSignOut: () => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || typeof dialog.showModal !== "function") return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label="Menú principal"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-none w-[86%] max-w-xs rounded-r-dialog bg-canvas-side p-0 py-3 shadow-e2 open:flex open:animate-enter open:flex-col md:hidden"
    >
      {open && (
        <SidebarContent
          area={area}
          collapsed={false}
          onNavigate={onClose}
          onSignOut={onSignOut}
          headerAction={<IconButton icon="close" label="Cerrar menú" onClick={onClose} />}
        />
      )}
    </dialog>
  );
}
