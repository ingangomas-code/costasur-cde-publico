import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Formatos de archivo del CDE con su icono de línea (ADR 0020): PDF hoja con líneas, DWG pluma de
 * dibujo, imagen marco y IFC cubo. Trazos de Lucide (lucide.dev, licencia ISC).
 */
export type FileFormat = "pdf" | "dwg" | "imagen" | "ifc";

const LABELS: Record<FileFormat, string> = {
  pdf: "PDF",
  dwg: "DWG",
  imagen: "Imagen",
  ifc: "IFC",
};

const PATHS: Record<FileFormat, ReactNode> = {
  pdf: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </>
  ),
  dwg: (
    <>
      <path d="M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z" />
      <path d="m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18" />
      <path d="m2.3 2.3 7.286 7.286" />
      <circle cx="11" cy="11" r="2" />
    </>
  ),
  imagen: (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </>
  ),
  ifc: (
    <>
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </>
  ),
};

/** Formato de un nombre de archivo o de un valor de formato del espacio documental. */
export function formatOf(value: string | null | undefined): FileFormat | null {
  const key = (value ?? "").toLowerCase();
  const extension = key.includes(".") ? key.slice(key.lastIndexOf(".") + 1) : key;
  if (extension === "pdf") return "pdf";
  if (extension === "dwg" || extension === "dxf") return "dwg";
  if (extension === "ifc") return "ifc";
  if (["imagen", "image", "png", "jpg", "jpeg", "webp", "gif", "heic"].includes(extension)) {
    return "imagen";
  }
  return null;
}

interface FormatIconProps {
  format: FileFormat;
  /** Muestra el nombre del formato junto al icono (por defecto sí). */
  showLabel?: boolean;
  size?: number;
  className?: string;
}

/** Icono de formato en línea con su nombre; el icono es decorativo cuando hay texto. */
export function FormatIcon({ format, showLabel = true, size = 15, className }: FormatIconProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-caption font-medium whitespace-nowrap text-muted",
        className,
      )}
    >
      <svg
        aria-hidden={showLabel || undefined}
        role={showLabel ? undefined : "img"}
        aria-label={showLabel ? undefined : LABELS[format]}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0 text-subtle"
      >
        {PATHS[format]}
      </svg>
      {showLabel && LABELS[format]}
    </span>
  );
}
