import { useSyncExternalStore } from "react";
import { cn, Icon } from "../../ui";

export type PanelView = "graficos" | "lista";

const KEY = "cde.indicadores.vista";
const listeners = new Set<() => void>();
/** Respaldo en memoria por si el navegador no deja usar el almacenamiento local. */
let memory: PanelView = "graficos";

function read(): PanelView {
  try {
    return window.localStorage.getItem(KEY) === "lista" ? "lista" : "graficos";
  } catch {
    return memory;
  }
}

function write(view: PanelView) {
  memory = view;
  try {
    window.localStorage.setItem(KEY, view);
  } catch {
    // Sin almacenamiento local (modo privado): la vista vale solo para esta visita.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Vista elegida para los paneles de indicadores. Es una sola para todos los paneles de la
 * pantalla (Administración General ve dos) y se recuerda en este navegador.
 */
export function usePanelView(): [PanelView, (view: PanelView) => void] {
  const view = useSyncExternalStore(subscribe, read, () => "graficos" as const);
  return [view, write];
}

const OPTIONS: { id: PanelView; label: string; icon: string }[] = [
  { id: "graficos", label: "Gráficos", icon: "donut_small" },
  { id: "lista", label: "Lista", icon: "table_rows" },
];

/** Interruptor Gráficos / Lista: los mismos indicadores, de las dos formas. */
export function ViewSwitch({
  view,
  onChange,
  label,
}: {
  view: PanelView;
  onChange: (view: PanelView) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="cde-seg inline-flex gap-0.5 rounded-full bg-canvas-sunken p-1"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={view === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            "inline-flex items-center h-8 gap-1.5 rounded-full px-3.5 text-label transition-colors",
            view === option.id ? "bg-surface text-ink shadow-raised" : "text-muted hover:text-ink",
          )}
        >
          <Icon
            name={option.icon}
            size={18}
            className={view === option.id ? "text-accent" : undefined}
          />
          {option.label}
        </button>
      ))}
    </div>
  );
}
