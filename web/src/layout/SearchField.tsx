import { useSearchParams } from "react-router-dom";
import { cn, Icon } from "../ui";

interface SearchFieldProps {
  placeholder: string;
  className?: string;
  autoFocus?: boolean;
  /** Botón para vaciar la búsqueda (versión móvil del MVP). */
  clearable?: boolean;
}

/** Búsqueda de la TopBar: escribe en ?search= y los listados filtran por ese parámetro (como el MVP). */
export function SearchField({ placeholder, className, autoFocus, clearable }: SearchFieldProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get("search") ?? "";

  const update = (next: string) => {
    const params = new URLSearchParams(searchParams);
    if (next) params.set("search", next);
    else params.delete("search");
    setSearchParams(params, { replace: true });
  };

  return (
    <div
      className={cn(
        "cde-field flex h-10 items-center rounded-full bg-canvas-sunken px-3.5 transition-[background-color,box-shadow]",
        "focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent",
        className,
      )}
    >
      <Icon name="search" size={20} className="mr-2 text-muted" />
      <input
        type="search"
        aria-label="Buscar"
        value={value}
        onChange={(event) => update(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full border-none bg-transparent text-label font-normal text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      {clearable && value && (
        <button
          type="button"
          aria-label="Limpiar búsqueda"
          onClick={() => update("")}
          className="p-1 text-muted"
        >
          <Icon name="clear" size={16} />
        </button>
      )}
    </div>
  );
}
