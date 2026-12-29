import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "./cn";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { Skeleton } from "./Skeleton";

export interface Column<Row> {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  align?: "left" | "right" | "center";
  /** Oculta la columna en pantallas pequeñas. */
  hideOnMobile?: boolean;
  className?: string;
}

interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[] | undefined;
  rowKey: (row: Row) => string;
  /** Nombre accesible de la tabla (se lee como caption). */
  caption: string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  onRowClick?: (row: Row) => void;
  emptyTitle?: string;
  emptyDescription?: ReactNode;
  className?: string;
}

const ALIGN = { left: "text-left", right: "text-right", center: "text-center" };

/** Tabla de datos con estados cargando / vacío / error y filas navegables con teclado. */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  caption,
  loading,
  error,
  onRetry,
  onRowClick,
  emptyTitle = "Sin resultados",
  emptyDescription,
  className,
}: DataTableProps<Row>) {
  if (error) return <ErrorState error={error} onRetry={onRetry} compact />;

  const cellClass = (column: Column<Row>) =>
    cn(
      "px-4 py-3 first:pl-1 last:pr-1",
      ALIGN[column.align ?? "left"],
      column.hideOnMobile && "hidden md:table-cell",
      column.className,
    );

  const onKeyDown = (event: KeyboardEvent, row: Row) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onRowClick?.(row);
    }
  };

  const empty = !loading && rows?.length === 0;

  return (
    <div className={cn("relative overflow-x-auto", className)}>
      <table className="w-full border-collapse text-body" aria-busy={loading || undefined}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  cellClass(column),
                  "py-2 text-caption font-medium whitespace-nowrap text-muted",
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading &&
            Array.from({ length: 4 }, (_, index) => (
              <tr key={`skeleton-${index}`} className="border-b border-line last:border-0">
                {columns.map((column) => (
                  <td key={column.key} className={cellClass(column)}>
                    <Skeleton className="h-4 w-3/4" />
                  </td>
                ))}
              </tr>
            ))}
          {!loading &&
            rows?.map((row) => (
              <tr
                key={rowKey(row)}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (event) => onKeyDown(event, row) : undefined}
                className={cn(
                  "border-b border-line last:border-0",
                  onRowClick &&
                    "cursor-pointer transition-colors hover:bg-canvas-sunken focus-visible:bg-canvas-sunken",
                )}
              >
                {columns.map((column) => (
                  <td key={column.key} className={cellClass(column)}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {empty && <EmptyState title={emptyTitle} description={emptyDescription} compact />}
    </div>
  );
}
