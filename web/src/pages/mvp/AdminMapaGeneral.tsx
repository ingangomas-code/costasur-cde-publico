import { Link } from "react-router-dom";
import { BoardAgendaCard } from "../../features/board/BoardAgendaCard";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { buttonClasses, Icon } from "../../ui";
import { AdminPropertyMap } from "./admin/AdminPropertyMap";

/** Mapa de Administración General (/admin/mapa). La portada es AdminSupervision. */
export default function AdminMapaGeneral() {
  return (
    <PageContainer width="full">
      <PageIntro
        eyebrow="Administración"
        title="Mapa de Casa de Campo"
        description="Ubicación de las propiedades y de sus expedientes. Las ubicaciones son provisionales hasta contar con la capa catastral de Costasur."
        aside={
          <>
            <Link
              to="/admin/proyectos"
              className={buttonClasses({ variant: "secondary", className: "rounded-full" })}
            >
              <Icon name="folder_open" size={18} />
              Ver expedientes
            </Link>
            <Link
              to="/admin/departamentos"
              className={buttonClasses({ className: "rounded-full" })}
            >
              <Icon name="corporate_fare" size={18} />
              Departamentos
            </Link>
          </>
        }
      />
      <AdminPropertyMap
        aside={<BoardAgendaCard bare projectHref={(id) => `/admin/proyectos/${id}`} />}
      />
    </PageContainer>
  );
}
