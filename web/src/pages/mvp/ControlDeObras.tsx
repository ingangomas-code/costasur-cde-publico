import { Link } from "react-router-dom";
import { LiveMetrics } from "../../features/portal/LiveMetrics";
import { MapPanel } from "../../features/portal/MapPanel";
import { PageContainer, PageIntro, SectionTitle } from "../../features/portal/PageLayout";
import { PropertyInventory } from "../../features/portal/PropertyInventory";
import { buttonClasses, Icon } from "../../ui";
import { StatusProposalsCard } from "../../features/validity/StatusProposalsCard";
import { SolicitudesInbox } from "../../features/solicitudes/SolicitudesInbox";
import { ControlRequestsPanel } from "./control/ControlRequestsPanel";
import { ContractorProjectRequestsPanel } from "./department/ContractorProjectRequestsPanel";

/**
 * ControlDeObras del MVP: los inspectores de Control de Obras verifican que cada obra cumpla
 * la normativa de Costasur. El CDE inspecciona; no mide avance de obra.
 */
export default function ControlDeObras() {
  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Control de Obras"
        title="Inspección de cumplimiento normativo"
        description="Bandeja persistente de solicitudes, inspecciones y expedientes asignados al departamento: linderos, retiros, alturas, NPT, verja y horarios."
        aside={
          <Link
            to="/control-obras/proyectos"
            className={buttonClasses({ className: "rounded-full" })}
          >
            <Icon name="folder_open" size={18} />
            Ver expedientes
          </Link>
        }
      />
      <MapPanel
        title="Mapa GIS de Control de Obras"
        subtitle="Casa de Campo · La Romana · ubicación de expedientes"
      />
      <PropertyInventory contextLabel="Control de Obras · inventario general" />
      <LiveMetrics />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <ControlRequestsPanel className="lg:col-span-8" />
        <section className="rounded-panel border border-line bg-surface p-6 lg:col-span-4">
          <SectionTitle eyebrow="Inspección normativa" title="Siguiente acción" />
          <p className="mt-3 text-sm leading-6 text-muted">
            Las solicitudes aprobadas, las inspecciones programadas y el registro de visitas se
            consultan dentro del expediente real. No se muestran obras, visitas ni incidencias
            ficticias.
          </p>
          <Link
            to="/control-obras/proyectos"
            className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-accent-strong hover:underline"
          >
            Abrir bandeja de proyectos
            <Icon name="arrow_forward" size={18} />
          </Link>
        </section>
        <ContractorProjectRequestsPanel department="control_obras" className="lg:col-span-8" />
      </div>
      <SolicitudesInbox
        title="Solicitudes de los expedientes"
        projectPath={(id) => `/control-obras/proyectos/${id}`}
      />
      <StatusProposalsCard />
    </PageContainer>
  );
}
