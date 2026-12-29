import { CDE_STATE } from "../../features/documents/labels";
import { PanelPlaceholder } from "../../features/portal/PanelPlaceholder";
import { ProjectOverviewCard } from "../../features/portal/ProjectOverviewCard";
import { BackLink, Chip, PageIntro } from "../../features/portal/PageLayout";
import { Icon, StatusBadge, Tabs } from "../../ui";
import { sampleDocuments, sampleProjects } from "./sample";
import { Section } from "./Section";

function SampleDocuments() {
  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold text-ink">Documentos del expediente</h2>
      {sampleDocuments.map((document) => {
        const state = CDE_STATE[document.state];
        return (
          <div
            key={document.title}
            className="flex items-center gap-4 rounded-panel border border-line bg-canvas p-4"
          >
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
              <Icon name="description" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-semibold text-ink">{document.title}</h3>
              <p className="mt-1 text-xs text-muted">{document.meta}</p>
            </div>
            <StatusBadge size="sm" tone={state.tone} label={state.label} icon={state.icon} />
          </div>
        );
      })}
    </div>
  );
}

/** Tarjetas de expediente y ficha de Control de Obras con la estructura del MVP. */
export function ProjectExample() {
  const [first, second] = sampleProjects;
  return (
    <Section
      id="expediente"
      title="Ejemplo · Expediente"
      description="Tarjeta de expediente (ProjectOverviewCard) y ficha de Control de Obras con las mismas pestañas del MVP. La foto genérica del MVP se sustituye por el degradado de marca."
    >
      <div inert className="grid grid-cols-1 gap-7 lg:grid-cols-2">
        {first && (
          <ProjectOverviewCard
            project={first}
            statusLabel="Obra activa"
            contextLabel="Bandeja de Control de Obras"
          />
        )}
        {second && (
          <ProjectOverviewCard
            project={second}
            statusLabel="En revisión"
            contextLabel="Bandeja de Control de Obras"
          />
        )}
      </div>
      <div className="mt-8 space-y-8 rounded-panel border border-line-strong bg-canvas p-4 shadow-pop sm:p-8">
        <div>
          <BackLink to="/_ui">Volver a Control de Obras</BackLink>
          <PageIntro
            eyebrow="Expediente operativo real"
            title="Punta Aguila I #51 (demo) — Expediente Integral"
            description="CDE-DEMO-001 · Villa Punta Aguila I #51 (demo)"
            aside={<Chip>Obra activa</Chip>}
          />
        </div>
        <div className="rounded-panel border border-line bg-surface p-4 md:p-6">
          <Tabs
            label="Secciones del expediente"
            items={[
              { id: "expediente", label: "Expediente General", content: <SampleDocuments /> },
              {
                id: "agenda",
                label: "Agenda y Supervisión",
                content: (
                  <PanelPlaceholder
                    eyebrow="Agenda del expediente"
                    title="Programar visita o inspección"
                    icon="event"
                  />
                ),
              },
              {
                id: "planos",
                label: "Planos y Visor",
                content: (
                  <PanelPlaceholder
                    eyebrow="Planos y vistas"
                    title="Visor del juego de planos"
                    icon="architecture"
                  />
                ),
              },
              {
                id: "reportes",
                label: "Reportes e Incidencias",
                content: (
                  <p className="text-sm text-ink-soft">
                    Revisión de drenaje pendiente · Severidad alta · En curso
                  </p>
                ),
              },
            ]}
          />
        </div>
      </div>
    </Section>
  );
}
