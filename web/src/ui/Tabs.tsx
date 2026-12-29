import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";

export interface TabItem {
  id: string;
  label: string;
  icon?: string;
  /** Contador opcional (p. ej. documentos). */
  count?: number;
  content: ReactNode;
}

interface TabsProps {
  items: TabItem[];
  /** Pestaña inicial (no controlada) o actual (controlada con onChange). */
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  label: string;
  className?: string;
  /**
   * Conserva montada cada pestaña ya abierta (oculta si no es la activa): no pierde su estado
   * al volver, y cada una carga la primera vez que se abre.
   */
  keepMounted?: boolean;
  /** Clases del panel (por defecto, un margen superior de 20 px). */
  panelClassName?: string;
  /** Contenido a la derecha de las pestañas, en la misma fila (por ejemplo, la fase). */
  aside?: ReactNode;
  /** Clases de la fila de las pestañas. */
  barClassName?: string;
}

/**
 * Pestañas accesibles (patrón WAI-ARIA) con aspecto de control segmentado: un indicador blanco
 * se desliza bajo la pestaña activa (ADR 0020). Flechas, Inicio y Fin mueven el foco y activan.
 */
export function Tabs({
  items,
  value,
  defaultValue,
  onChange,
  label,
  className,
  keepMounted = false,
  panelClassName = "pt-5",
  aside,
  barClassName,
}: TabsProps) {
  const baseId = useId();
  const [internal, setInternal] = useState(defaultValue ?? items[0]?.id);
  const current = value ?? internal;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState<CSSProperties | null>(null);

  const select = (index: number) => {
    const item = items[index];
    if (!item) return;
    setInternal(item.id);
    onChange?.(item.id);
    refs.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = items.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    select(target);
  };

  const active = items.find((item) => item.id === current) ?? items[0];
  const activeIndex = active ? items.indexOf(active) : -1;
  // Pestañas ya abiertas (solo con keepMounted): se ajusta al renderizar, sin efecto.
  const [visited, setVisited] = useState<string[]>(active ? [active.id] : []);
  if (keepMounted && active && !visited.includes(active.id)) setVisited([...visited, active.id]);

  // Coloca el indicador bajo la pestaña activa y lo recoloca si cambia el ancho.
  useLayoutEffect(() => {
    const place = () => {
      const node = refs.current[activeIndex];
      if (!node || node.offsetWidth === 0) return setIndicator(null);
      setIndicator({ left: node.offsetLeft, width: node.offsetWidth });
    };
    place();
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(list);
    return () => observer.disconnect();
  }, [activeIndex, items.length]);

  return (
    <div className={className}>
      <div
        className={cn(
          Boolean(aside) && "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
          barClassName,
        )}
      >
        <div className="max-w-full overflow-x-auto rounded-full [scrollbar-width:none]">
          <div
            ref={listRef}
            role="tablist"
            aria-label={label}
            className="cde-seg relative inline-flex min-w-max gap-0.5 rounded-full bg-canvas-sunken p-1"
          >
            {indicator && (
              <span
                aria-hidden
                className="cde-seg-ind absolute top-1 bottom-1 rounded-full bg-surface shadow-raised transition-[left,width]"
                style={indicator}
              />
            )}
            {items.map((item, index) => {
              const selected = item.id === active?.id;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    refs.current[index] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${item.id}`}
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel-${item.id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => select(index)}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  className={cn(
                    "relative z-[1] flex h-8 items-center gap-2 rounded-full px-4 text-label whitespace-nowrap transition-colors",
                    "pointer-coarse:h-9",
                    selected ? "text-ink" : "text-muted hover:text-ink-soft",
                    selected && !indicator && "bg-surface shadow-raised",
                  )}
                >
                  {item.icon && (
                    <Icon
                      name={item.icon}
                      size={18}
                      className={selected ? "text-accent" : undefined}
                    />
                  )}
                  {item.label}
                  {item.count !== undefined && (
                    <span
                      className={cn(
                        "text-caption tabular-nums",
                        selected ? "text-accent-strong" : "text-muted",
                      )}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        {aside}
      </div>
      {keepMounted
        ? items
            .filter((item) => visited.includes(item.id) || item.id === active?.id)
            .map((item) => (
              <div
                key={item.id}
                role="tabpanel"
                id={`${baseId}-panel-${item.id}`}
                aria-labelledby={`${baseId}-tab-${item.id}`}
                tabIndex={0}
                hidden={item.id !== active?.id}
                className={cn(panelClassName, "focus-visible:outline-offset-4")}
              >
                {item.content}
              </div>
            ))
        : active && (
            <div
              role="tabpanel"
              id={`${baseId}-panel-${active.id}`}
              aria-labelledby={`${baseId}-tab-${active.id}`}
              tabIndex={0}
              className={cn(panelClassName, "focus-visible:outline-offset-4")}
            >
              {active.content}
            </div>
          )}
    </div>
  );
}
