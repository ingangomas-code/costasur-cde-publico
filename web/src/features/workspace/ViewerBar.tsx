import type { ReactNode } from "react";
import { cn, Icon, IconButton } from "../../ui";
import { versionDownloadUrl } from "../documents/api";
import { SealedDownloadButton } from "../seal/SealedDownloadButton";

export type ViewerView = "planos" | "documentacion";

const VIEWS: { id: ViewerView; label: string; icon: string }[] = [
  { id: "planos", label: "Planos", icon: "architecture" },
  { id: "documentacion", label: "Documentación", icon: "mail" },
];

/**
 * Barra propia del visor: su nombre, el switch Planos / Documentación y, a la derecha, el
 * documento abierto (lo dibuja el centro del visor en `onTarget`) con su descarga.
 */
export function ViewerBar({
  view,
  onView,
  unread,
  projectCode,
  fullscreen,
  onFullscreen,
  onTarget,
}: {
  view: ViewerView;
  onView: (view: ViewerView) => void;
  /** Avisos de Costasur sin leer (insignia de Documentación). */
  unread: number;
  projectCode: string | undefined;
  fullscreen: boolean;
  onFullscreen: () => void;
  onTarget: (element: HTMLDivElement | null) => void;
}) {
  return (
    <header className="flex min-h-13 items-center gap-1 border-b border-line bg-surface py-1.5 pr-2 pl-2 @2xl:gap-3 @2xl:pl-3">
      {/* La pestaña ya dice «Visor de Planos y Documentos»: aquí solo hace falta a pantalla completa. */}
      <div className={fullscreen ? "mr-2 hidden min-w-0 @3xl:block" : "sr-only"}>
        <p className="truncate text-label text-ink">Visor de Planos y Documentos</p>
        <p className="truncate text-caption text-muted">
          Costasur{projectCode ? ` · ${projectCode}` : ""}
        </p>
      </div>

      <div
        role="group"
        aria-label="Qué se ve en el visor"
        className="cde-seg flex shrink-0 gap-0.5 rounded-full bg-canvas-sunken p-1"
      >
        {VIEWS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => onView(item.id)}
              className={cn(
                "relative inline-flex h-7 items-center gap-1.5 rounded-full px-2 text-label whitespace-nowrap transition-colors @md:px-2.5 @3xl:px-3.5 pointer-coarse:h-9",
                active
                  ? "bg-surface text-ink shadow-raised"
                  : "font-normal text-muted hover:text-ink-soft",
              )}
            >
              <Icon
                name={item.icon}
                size={18}
                className={cn("@max-md:hidden", active && "text-accent")}
              />
              {item.label}
              {item.id === "documentacion" && unread > 0 && (
                <span
                  aria-label={`${unread} sin leer`}
                  className="inline-grid h-4.5 min-w-4.5 place-items-center @max-md:absolute @max-md:-top-1.5 @max-md:right-0 rounded-full bg-accent px-1 text-caption leading-none font-semibold text-white tabular-nums"
                >
                  {unread}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-1 items-center justify-end gap-1 @2xl:min-w-0">
        <div
          ref={onTarget}
          role="group"
          aria-label="Documento abierto"
          className="flex items-center gap-1 @2xl:min-w-0 @2xl:flex-1"
        />
        <IconButton
          icon={fullscreen ? "close_fullscreen" : "open_in_full"}
          label={fullscreen ? "Salir de pantalla completa" : "Pantalla completa"}
          onClick={onFullscreen}
        />
      </div>
    </header>
  );
}

/** Documento abierto en la barra: nombre, estado y, si hay archivo, la flecha de descarga. */
export function BarDocument({
  title,
  versionId,
  versionNumber,
  olderVersion = false,
  sealable = false,
  children,
}: {
  title: string;
  versionId?: string;
  versionNumber?: number;
  olderVersion?: boolean;
  sealable?: boolean;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="hidden min-w-0 flex-1 items-center gap-2.5 pl-2 @2xl:flex">
        <span className="min-w-16 truncate text-label text-ink" data-tip={title}>
          {title}
        </span>
        {versionNumber !== undefined && (
          <span className="shrink-0 text-caption text-muted tabular-nums">v{versionNumber}</span>
        )}
        {olderVersion ? (
          <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-caption text-warning">
            Versión anterior
          </span>
        ) : (
          <span className="inline-flex shrink-0">{children}</span>
        )}
      </div>
      {sealable && versionId && <SealedDownloadButton versionId={versionId} compact />}
      {versionId && (
        <a
          href={versionDownloadUrl(versionId)}
          download
          aria-label="Descargar"
          data-tip="Descargar"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-canvas-sunken hover:text-ink pointer-coarse:h-10 pointer-coarse:w-10"
        >
          <Icon name="download" size={20} />
        </a>
      )}
    </>
  );
}
