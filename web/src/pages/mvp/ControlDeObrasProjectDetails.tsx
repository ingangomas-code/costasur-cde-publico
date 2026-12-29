import { InterventionRequestCard } from "../../features/governance/InterventionRequestCard";
import { PermitsCard, showsPermits } from "../../features/phase2/Phase2Cards";
import { BoundaryCard } from "../../features/boundary/BoundaryCard";
import { ClosureCard } from "../../features/closure/ClosureCard";
import { SanctionsCard } from "../../features/sanctions/SanctionsCard";
import { ModificationCard } from "../../features/modification/ModificationCard";
import { SolicitudesCard } from "../../features/solicitudes/SolicitudesCard";
import { showsSurvey } from "../../features/survey/labels";
import { showsValidity } from "../../features/validity/labels";
import { LicenseValidityCard } from "../../features/validity/LicenseValidityCard";
import { PanelSpecCard } from "../../features/panels/PanelSpecCard";
import { showsPanelSpec } from "../../features/panels/labels";
import { SurveyCard } from "../../features/survey/SurveyCard";
import { showsWorksRegistration } from "../../features/works-registration/labels";
import { WorksRegistrationCard } from "../../features/works-registration/WorksRegistrationCard";
import { useState } from "react";
import { useParams, useLocation } from "react-router-dom";
import { activeMembers, detailParts } from "../../features/control/projectDetail";
import { PhaseRoute } from "../../features/projects/PhaseRoute";
import { ProjectDetailFrame, ProjectDetailHeader } from "../../features/portal/ProjectDetailFrame";
import type { ProjectDetail } from "../../features/projects/api";
import { Tabs } from "../../ui";
import { AgendaTab } from "./control/AgendaTab";
import { ControlRequestsPanel } from "./control/ControlRequestsPanel";
import { ExpedienteGeneralTab } from "./control/ExpedienteGeneralTab";
import { LicensesPanel } from "./control/LicensesPanel";
import { OperationalStatusPanel } from "./control/OperationalStatusPanel";
import { IncidentsReportTab } from "./control/IncidentsReportTab";
import { PlanosTab } from "./control/PlanosTab";
import { ExpedienteTabs } from "../../features/workspace/ExpedienteTabs";
import { ExpedienteWorkspace } from "../../features/workspace/ExpedienteWorkspace";
import { usesSlots } from "../../features/workspace/mode";

type TabId = "expediente" | "agenda" | "planos" | "reportes";

/** ControlDeObrasProjectDetails del MVP: expediente operativo con sus cuatro pestañas. */
export default function ControlDeObrasProjectDetails() {
  const { id } = useParams();
  const back = useBackLink(id);
  return (
    <ProjectDetailFrame
      projectId={id}
      backTo={back.to}
      backLabel={back.label}
      loadingLabel="Cargando expediente…"
    >
      {(detail) => <ControlWorkspace detail={detail} back={back} />}
    </ProjectDetailFrame>
  );
}

/**
 * Administración abre esta vista desde «Proyectos Generales» (/admin/proyectos/:id/documentos):
 * el regreso vuelve a su supervisión del expediente, no a Control de Obras.
 */
function useBackLink(id: string | undefined) {
  const { pathname } = useLocation();
  return pathname.startsWith("/admin/")
    ? { to: `/admin/proyectos/${id ?? ""}`, label: "Volver a la supervisión del expediente" }
    : { to: "/control-obras/proyectos", label: "Volver a Control de Obras" };
}

function ControlWorkspace({
  detail,
  back,
}: {
  detail: ProjectDetail;
  back: { to: string; label: string };
}) {
  const { project, property, members, summary } = detailParts(detail);
  const [tab, setTab] = useState<TabId>("expediente");
  const [documentId, setDocumentId] = useState<string | null>(null);
  const team = activeMembers(members);

  const slotsView = usesSlots(project.project_type);
  const sanctions = showsSurvey(project) && (
    <SanctionsCard
      projectId={project.id}
      canIssue
      recipients={team
        .filter((m) => m.membership_role === "contratista" || m.membership_role === "arquitecto")
        .map((m) => ({
          user_id: m.user_id,
          label: `${m.display_name ?? m.email ?? "Sin nombre"} · ${m.membership_role === "contratista" ? "Contratista" : "Arquitecto"}`,
        }))}
    />
  );
  // Trámite: lo mismo con visor o sin él.
  const tramite = (
    <>
      {/* En inicio de obra el registro es la tarea; después queda más abajo, de consulta. */}
      {project.phase === "inicio_obra" && (
        <WorksRegistrationCard projectId={project.id} phase={project.phase} audience="control" />
      )}
      <ControlRequestsPanel projectId={project.id} />
      <ModificationCard projectId={project.id} audience="control" />
      <SolicitudesCard projectId={project.id} projectCode={project.project_code} />
      <BoundaryCard projectId={project.id} />
      {showsPanelSpec(project) && <PanelSpecCard projectId={project.id} />}
      <ClosureCard projectId={project.id} audience="control" />
      {project.phase !== "inicio_obra" && showsWorksRegistration(project) && (
        <WorksRegistrationCard projectId={project.id} phase={project.phase} audience="control" />
      )}
      {showsPermits(project) && <PermitsCard projectId={project.id} canEdit={false} />}
      <InterventionRequestCard projectId={project.id} />
    </>
  );

  return (
    <>
      <ProjectDetailHeader
        backTo={back.to}
        backLabel={back.label}
        eyebrow="Control de Obras"
        detail={{ ...detail, property: property as ProjectDetail["property"] }}
      />
      {slotsView ? (
        // [ADR 0019, 0021] El visor arriba (Administración lo consulta en supervisión) y, en sus
        // pestañas, la agenda, los reportes y el trámite. «Expediente General» y «Planos y Visor»
        // repetían el visor: de la primera quedan el estado operativo y las licencias.
        <ExpedienteTabs
          aside={<PhaseRoute phase={project.phase} track={project.procedure_track} />}
          viewer={
            <ExpedienteWorkspace
              projectId={project.id}
              audience={back.to.startsWith("/admin/") ? "supervision" : "inspeccion"}
            />
          }
          sections={[
            {
              id: "agenda",
              count: summary.open_inspections,
              content: (
                <>
                  <AgendaTab projectId={project.id} phase={project.phase} members={team} />
                  <OperationalStatusPanel project={project} />
                  <LicensesPanel projectId={project.id} phase={project.phase} />
                  {showsValidity(project) && (
                    <LicenseValidityCard projectId={project.id} audience="control" />
                  )}
                  {showsSurvey(project) && <SurveyCard projectId={project.id} audience="control" />}
                </>
              ),
            },
            {
              id: "reportes",
              count: summary.open_incidents,
              content: (
                <>
                  <IncidentsReportTab projectId={project.id} members={team} />
                  {sanctions}
                </>
              ),
            },
            { id: "tramite", content: tramite },
          ]}
        />
      ) : (
        // Trámites sin espacios documentales: sus pestañas de siempre, con la lista y el visor.
        <div className="mx-auto w-full max-w-[1120px] space-y-8 px-4 py-5 md:px-8 md:py-8">
          <PhaseRoute phase={project.phase} track={project.procedure_track} />
          <div>
            <Tabs
              label="Secciones del expediente"
              value={tab}
              onChange={(next) => setTab(next as TabId)}
              items={[
                {
                  id: "expediente",
                  label: "Expediente General",
                  count: summary.documents,
                  content: (
                    <ExpedienteGeneralTab
                      project={project}
                      onOpenDocument={(next) => {
                        setDocumentId(next);
                        setTab("planos");
                      }}
                    />
                  ),
                },
                {
                  id: "agenda",
                  label: "Agenda y Supervisión",
                  count: summary.open_inspections,
                  content: (
                    <AgendaTab projectId={project.id} phase={project.phase} members={team} />
                  ),
                },
                {
                  id: "planos",
                  label: "Planos y Visor",
                  content: <PlanosTab projectId={project.id} documentId={documentId} />,
                },
                {
                  id: "reportes",
                  label: "Reportes e Incidencias",
                  count: summary.open_incidents,
                  content: <IncidentsReportTab projectId={project.id} members={team} />,
                },
              ]}
            />
          </div>
          {showsValidity(project) && (
            <LicenseValidityCard projectId={project.id} audience="control" />
          )}
          {showsSurvey(project) && <SurveyCard projectId={project.id} audience="control" />}
          {sanctions}
          {tramite}
        </div>
      )}
    </>
  );
}
