import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { NormativeAnalyticsPanel } from "../../features/analytics/NormativeAnalyticsPanel";
import { GovernanceRequestComposer } from "../../features/governance/GovernanceRequestComposer";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { GovernanceRequestsPanel } from "./governance/GovernanceRequestsPanel";
import { GovernanceUsersPanel } from "./governance/GovernanceUsersPanel";

/** GovernancePortal del MVP: directorio de usuarios y bandeja de solicitudes (datos reales). */
export default function GovernancePortal() {
  const { pathname } = useLocation();
  const onRequests = pathname.endsWith("/solicitudes");

  // /gobernanza/solicitudes es la misma pantalla del MVP, abierta en la bandeja.
  useEffect(() => {
    if (onRequests) document.getElementById("solicitudes")?.scrollIntoView({ block: "start" });
  }, [onRequests]);

  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Gobernanza del CDE"
        title="Administración de usuarios"
        description="Altas, activación de perfiles, roles funcionales y accesos a expedientes con trazabilidad de cada decisión."
      />
      <GovernanceUsersPanel variant="governance" />
      <GovernanceRequestsPanel />
      <GovernanceRequestComposer />
      <NormativeAnalyticsPanel />
    </PageContainer>
  );
}
