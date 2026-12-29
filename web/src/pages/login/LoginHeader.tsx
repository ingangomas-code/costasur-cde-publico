import { useState } from "react";
import { CostasurLogo } from "../../brand/CostasurLogo";
import { Icon, IconButton } from "../../ui";

const LINKS = [
  ["#normativas", "NORMATIVAS"],
  ["#formularios", "FORMULARIOS"],
  ["#carta-inicio", "CARTA DE INICIO"],
  ["#contactos", "CONTACTOS"],
] as const;

/** Barra de la entrada del MVP (enlaces, búsqueda y «Acceso propietarios»), sobre la hoja blanca. */
export function LoginHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <header className="flex w-full flex-wrap items-center gap-2 px-4 py-3 md:flex-nowrap md:px-8 md:py-5">
      <a
        href="#"
        className="inline-flex items-center rounded-control lg:hidden"
        aria-label="Costasur Casa de Campo"
      >
        <CostasurLogo variant="horizontal" height={44} />
      </a>
      <span className="ml-auto md:hidden">
        <IconButton
          icon={menuOpen ? "close" : "menu"}
          label="Abrir menú"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        />
      </span>
      <nav
        aria-label="Navegación principal del CDE"
        className={`${menuOpen ? "flex" : "hidden"} order-4 w-full flex-col pt-1 md:order-none md:flex md:w-auto md:flex-1 md:flex-row md:justify-end md:gap-1 md:pt-0`}
      >
        {LINKS.map(([href, label]) => (
          <a
            key={href}
            href={href}
            onClick={() => setMenuOpen(false)}
            className="rounded-full px-3.5 py-2.5 text-label font-normal whitespace-nowrap text-muted capitalize-first transition-colors hover:bg-canvas-sunken hover:text-ink md:py-2"
          >
            {label}
          </a>
        ))}
      </nav>
      <div className="hidden items-center gap-1 md:flex">
        <button
          type="button"
          aria-label="Buscar"
          className="grid h-9 w-9 place-items-center rounded-full text-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
        >
          <Icon name="search" size={20} />
        </button>
        <a
          href="#cde-login"
          className="block h-9 rounded-full bg-surface px-4 text-label leading-9 whitespace-nowrap text-ink capitalize-first shadow-control transition-colors hover:bg-canvas-sunken"
        >
          ACCESO PROPIETARIOS
        </a>
      </div>
    </header>
  );
}
