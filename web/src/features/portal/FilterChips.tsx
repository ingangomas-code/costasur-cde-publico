import { cn } from "../../ui";

/** Filtros en píldora de los listados del MVP. */
export function FilterChips({
  options,
  value,
  onChange,
  label = "Filtrar",
}: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-1 overflow-x-auto [scrollbar-width:none]"
    >
      {options.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "h-9 rounded-full px-4 text-label whitespace-nowrap transition-colors pointer-coarse:h-10",
            value === option
              ? "bg-accent-soft text-accent-strong"
              : "font-normal text-muted hover:bg-canvas-sunken hover:text-ink",
          )}
        >
          {option}
        </button>
      ))}
    </div>
  );
}
