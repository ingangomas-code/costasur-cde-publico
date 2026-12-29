import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { AdminAuditLog } from "./admin/AdminAuditLog";
import { AdminOperationalReviewPanel } from "./admin/AdminOperationalReviewPanel";
import { GovernanceUsersPanel } from "./governance/GovernanceUsersPanel";

/** AdminDepartamentos del MVP: revisión operativa por departamento, usuarios y auditoría. */
export default function AdminDepartamentos() {
  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Administración interna"
        title="Revisión departamental"
        description="Seguimiento operativo de los departamentos, sus usuarios asignados y el trabajo activo en los expedientes. La gobernanza global se gestiona desde su portal independiente."
      />
      <AdminOperationalReviewPanel />
      <GovernanceUsersPanel variant="admin" />
      <AdminAuditLog />
    </PageContainer>
  );
}
