import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import type { AreaKey } from "../app/areas";
import { SIDEBAR_ACTION, SIDEBAR_LINKS, SIDEBAR_OFFICE } from "../app/navigation";
import { CostasurLogo } from "../brand/CostasurLogo";
import { buttonClasses, cn, Icon } from "../ui";
import { ProfileSwitcher } from "./ProfileSwitcher";

interface SidebarContentProps {
  area: AreaKey;
  collapsed: boolean;
  /** Botón de plegar (escritorio) o cerrar (móvil) junto al logotipo. */
  headerAction?: ReactNode;
  onNavigate?: () => void;
  onSignOut?: () => Promise<void>;
}

// Filas de 40 px con los lados redondos; la activa, un velo del mismo verde y su icono en acento.
const navClass = (active: boolean, collapsed: boolean) =>
  cn(
    "group/nav flex h-10 items-center gap-3 rounded-full text-label transition-colors pointer-coarse:h-11",
    collapsed ? "mx-auto w-10 justify-center" : "mx-2.5 px-3.5",
    active
      ? "bg-accent-line/70 text-ink"
      : "font-normal text-muted hover:bg-accent-line/40 hover:text-ink",
  );

const actionClass = (collapsed: boolean) =>
  buttonClasses({
    variant: "primary",
    size: "lg",
    fullWidth: true,
    className: collapsed ? "px-0" : "",
  });

/**
 * Contenido del Sidebar del MVP: logotipo, enlaces por rol, botón de acción y, abajo, el perfil
 * («Cambiar perfil de demostración») y «Cerrar Sesión».
 */
export function SidebarContent({
  area,
  collapsed,
  headerAction,
  onNavigate,
  onSignOut,
}: SidebarContentProps) {
  const { pathname } = useLocation();
  const links = SIDEBAR_LINKS[area];
  const action = SIDEBAR_ACTION[area];

  return (
    <>
      <div
        className={cn(
          "mb-3 flex items-start justify-between gap-2 pt-3",
          collapsed ? "justify-center px-2" : "pr-3 pl-6",
        )}
      >
        <div className={collapsed ? "flex w-full justify-center" : undefined}>
          {collapsed ? (
            <CostasurLogo variant="isotipo" tone="color" height={34} />
          ) : (
            <>
              <CostasurLogo variant="horizontal" tone="color" height={46} />
              <p className="mt-3.5 text-caption text-muted">{SIDEBAR_OFFICE[area]}</p>
            </>
          )}
        </div>
        {headerAction}
      </div>

      <div className="flex-1 overflow-y-auto [scrollbar-width:none]">
        <ul className="space-y-0.5">
          {links.map((link) => {
            const active = pathname === link.to;
            return (
              <li key={link.to}>
                <Link
                  to={link.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? link.label : undefined}
                  className={navClass(active, collapsed)}
                >
                  <Icon name={link.icon} size={20} className={active ? "text-accent" : undefined} />
                  {collapsed ? (
                    <span className="sr-only">{link.label}</span>
                  ) : (
                    <span className="truncate">{link.label}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {action && (
        <div className={cn("mt-4", collapsed ? "px-4" : "px-3")}>
          {action.to ? (
            <Link
              to={action.to}
              onClick={onNavigate}
              className={actionClass(collapsed)}
              title={collapsed ? action.label : undefined}
            >
              <Icon name="add" size={18} />
              {collapsed ? <span className="sr-only">{action.label}</span> : action.label}
            </Link>
          ) : (
            <button
              type="button"
              className={actionClass(collapsed)}
              title={collapsed ? action.label : undefined}
            >
              <Icon name="add" size={18} />
              {collapsed ? <span className="sr-only">{action.label}</span> : action.label}
            </button>
          )}
        </div>
      )}

      <div className="mt-3 space-y-0.5">
        <ProfileSwitcher area={area} collapsed={collapsed} />
        <button
          type="button"
          onClick={() => void onSignOut?.()}
          className={cn(
            navClass(false, collapsed),
            !collapsed && "w-[calc(100%-1.25rem)] text-left",
          )}
          title={collapsed ? "Cerrar Sesión" : undefined}
        >
          <Icon name="logout" size={20} />
          {collapsed ? <span className="sr-only">Cerrar Sesión</span> : <span>Cerrar Sesión</span>}
        </button>
      </div>
    </>
  );
}
