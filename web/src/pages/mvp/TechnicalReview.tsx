import { MapPanel } from "../../features/portal/MapPanel";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { PropertyInventory } from "../../features/portal/PropertyInventory";
import { SolicitudesInbox } from "../../features/solicitudes/SolicitudesInbox";

/** TechnicalReview del MVP: mapa general y propiedades bajo revisión de Arquitectura. */
export default function TechnicalReview() {
  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Departamento de Arquitectura"
        title="Revisión General"
        description="Mapa general del proyecto y propiedades bajo revisión del departamento."
      />
      <SolicitudesInbox
        title="Propuestas de cambio y reuniones"
        projectPath={(id) => `/revision-tecnica/proyectos/${id}`}
      />
      <MapPanel
        title="Mapa GIS de Arquitectura"
        subtitle="Casa de Campo · La Romana · ubicación general del proyecto"
      />
      <PropertyInventory contextLabel="Arquitectura · inventario general" />
    </PageContainer>
  );
}
