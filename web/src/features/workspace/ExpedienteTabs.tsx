import { useEffect, useState, type ReactNode } from "react";
import { Tabs, type TabItem } from "../../ui";

/** Pestañas del expediente (las mismas para todos; cada perfil ve solo las suyas). */
export type ExpedienteSectionId = "tramite" | "agenda" | "reportes" | "historial";

const SECTIONS: Record<ExpedienteSectionId, { label: string; icon: string }> = {
  tramite: { label: "Trámite", icon: "assignment" },
  agenda: { label: "Agenda y supervisión", icon: "calendar_month" },
  reportes: { label: "Reportes e incidencias", icon: "report" },
  historial: { label: "Historial", icon: "timeline" },
};

/** Contenido de cada pestaña: una columna cómoda de leer. */
const SECTION = "mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:pt-4 md:pb-10";

export interface ExpedienteSection {
  id: ExpedienteSectionId;
  content: ReactNode;
  count?: number;
  /** Anclas (#contratista…) que, al llegar con ellas en la URL, abren esta pestaña. */
  anchors?: string[];
}

/**
 * Visor de Planos y Documentos y, en pestañas, el resto del expediente (ADR
 * 0021): Trámite, Agenda y supervisión, Reportes e
 * incidencias e Historial. Cada pestaña carga la primera vez que se abre y se conserva; el visor
 * no se desmonta al cambiar de pestaña.
 *
 * Sin visor (trámites sin espacios documentales), todo va apilado como antes.
 */
export function ExpedienteTabs({
  viewer,
  aside,
  sections,
}: {
  viewer: ReactNode | null;
  /** A la derecha de las pestañas: la ruta por fases, el estado o el cambio de expediente. */
  aside?: ReactNode;
  sections: (ExpedienteSection | false | null | undefined)[];
}) {
  const present = sections.filter((section): section is ExpedienteSection => Boolean(section));
  const anchored = present.find((section) =>
    section.anchors?.some((anchor) => `#${anchor}` === currentHash()),
  );
  const [tab, setTab] = useState<string>(anchored?.id ?? "visor");

  // Si se llegó con un ancla, se abre su pestaña y se lleva la vista hasta ella.
  useEffect(() => {
    const hash = currentHash();
    if (!anchored || !hash) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: "start" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [anchored]);

  if (!viewer) {
    return (
      <div className={SECTION}>
        {aside && <div className="flex flex-wrap items-center gap-3">{aside}</div>}
        {present.map((section) => (
          <div key={section.id} className="space-y-8">
            {section.content}
          </div>
        ))}
      </div>
    );
  }
  if (present.length === 0) return <>{viewer}</>;

  const items: TabItem[] = [
    { id: "visor", label: "Visor de Planos y Documentos", icon: "layers", content: viewer },
    ...present.map((section) => ({
      id: section.id,
      label: SECTIONS[section.id].label,
      icon: SECTIONS[section.id].icon,
      ...(section.count !== undefined ? { count: section.count } : {}),
      content: <div className={SECTION}>{section.content}</div>,
    })),
  ];
  return (
    <Tabs
      label="Secciones del expediente"
      items={items}
      value={tab}
      onChange={setTab}
      keepMounted
      panelClassName=""
      barClassName="px-3 pb-2 md:min-h-12"
      aside={aside && <div className="flex min-w-0 flex-wrap items-center gap-2">{aside}</div>}
    />
  );
}

function currentHash(): string {
  return typeof window === "undefined" ? "" : window.location.hash;
}
