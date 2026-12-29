import { DashboardView } from "../../features/portal/DashboardView";
import { SidebarContent } from "../../layout/SidebarContent";
import { TopBar } from "../../layout/TopBar";
import { sampleOverview, sampleProjects } from "./sample";
import { Section } from "./Section";

/** El cascarón real del MVP (Sidebar + TopBar) con el Dashboard de Control de Obras. */
export function DashboardExample() {
  return (
    <Section
      id="dashboard"
      title="Ejemplo · Dashboard"
      description="Sidebar, TopBar y Dashboard de Control de Obras con los textos, enlaces y orden del MVP. Datos ilustrativos; la maqueta no es interactiva."
    >
      <div
        inert
        className="overflow-hidden rounded-panel border border-line-strong bg-canvas shadow-pop"
      >
        <div className="flex">
          <div className="relative hidden w-[280px] shrink-0 flex-col border-r border-line bg-surface py-8 lg:flex">
            <SidebarContent area="control-obras" collapsed={false} />
          </div>
          <div className="min-w-0 flex-1">
            <TopBar
              area="control-obras"
              collapsed={false}
              onToggleCollapsed={() => undefined}
              onToggleMobileMenu={() => undefined}
            />
            <DashboardView
              title="Control de Obras"
              description="Estado real de los expedientes asignados a este usuario o departamento."
              projects={sampleProjects}
              overview={sampleOverview}
            />
          </div>
        </div>
      </div>
    </Section>
  );
}
