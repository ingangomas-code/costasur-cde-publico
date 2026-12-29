import type { ReactNode } from "react";
import { cn, Icon } from "../../ui";

/** Fila de la lista del registro: hecho o pendiente, con el detalle y la acción de quien le toca. */
export function CheckRow({
  done,
  title,
  detail,
  action,
  children,
}: {
  done: boolean;
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <Icon
            name={done ? "check_circle" : "radio_button_unchecked"}
            size={20}
            className={cn("mt-0.5 shrink-0", done ? "text-success" : "text-muted")}
          />
          <div className="min-w-0">
            <p className="font-semibold text-ink">
              {title}
              <span className="sr-only">{done ? " (hecho)" : " (pendiente)"}</span>
            </p>
            {detail && <p className="text-caption text-muted">{detail}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </li>
  );
}
