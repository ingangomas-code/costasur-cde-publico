import { useNavigate, useSearchParams } from "react-router-dom";
import { NewProjectModal } from "../../features/owner/NewProjectModal";
import { OwnerPropertyCard } from "../../features/owner/OwnerPropertyCard";
import { PageContainer, PageIntro } from "../../features/portal/PageLayout";
import { useProperties } from "../../features/properties/api";
import { useSession } from "../../lib/session";
import { Button, ErrorState, Icon, Skeleton } from "../../ui";

const BASE = "/propietario/mis-propiedades";

/** OwnerDashboard del MVP: «Mis Propiedades» con los activos reales del propietario. */
export default function OwnerDashboard() {
  const { profile } = useSession();
  const properties = useProperties();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const newProjectOpen = params.get("nuevo") === "1";
  const search = params.get("search")?.toLowerCase() ?? "";
  const visible = properties.data?.filter(
    (property) =>
      !search ||
      `${property.name} ${property.property_code} ${property.projects
        .map((project) => `${project.title} ${project.project_code}`)
        .join(" ")}`
        .toLowerCase()
        .includes(search),
  );

  const openNew = (propertyId?: string) => {
    const next = new URLSearchParams(params);
    next.set("nuevo", "1");
    if (propertyId) next.set("activo", propertyId);
    setParams(next);
  };
  const closeNew = () => {
    const next = new URLSearchParams(params);
    next.delete("nuevo");
    next.delete("activo");
    setParams(next, { replace: true });
  };

  return (
    <PageContainer>
      <PageIntro
        eyebrow="Portal del propietario"
        title="Mis Propiedades"
        description="Historial, estado físico y documentos de tus propiedades autorizadas."
        aside={
          <div className="text-sm text-muted lg:text-right">
            <p>Sesión activa</p>
            <p className="font-semibold text-ink">{profile?.display_name ?? "Propietario"}</p>
          </div>
        }
      />

      {properties.isLoading && (
        <div
          className="grid grid-cols-1 gap-7 lg:grid-cols-2"
          role="status"
          aria-label="Cargando inventario persistente"
        >
          <Skeleton className="h-80 rounded-panel" />
          <Skeleton className="h-80 rounded-panel" />
        </div>
      )}
      {properties.error ? (
        <div className="rounded-panel border border-line bg-surface">
          <ErrorState error={properties.error} onRetry={() => void properties.refetch()} />
        </div>
      ) : null}
      {properties.data?.length === 0 && (
        <div className="rounded-panel border border-line bg-surface p-10 text-center">
          <Icon name="home_work" size={40} className="mx-auto mb-4 text-warning" />
          <h2 className="text-title text-ink">Aún no tienes propiedades autorizadas</h2>
          <p className="mt-3 text-muted">
            El Administrador General debe validar tu propiedad y activar tu membresía del CDE.
          </p>
        </div>
      )}
      {properties.data && properties.data.length > 0 && visible?.length === 0 && (
        <div className="rounded-panel border border-line bg-surface p-8 text-center text-muted">
          No hay propiedades que coincidan con la búsqueda.
        </div>
      )}
      {visible && visible.length > 0 && (
        <section className="grid grid-cols-1 gap-7 lg:grid-cols-2">
          {visible.map((property) => (
            <OwnerPropertyCard
              key={property.id}
              property={property}
              onOpenProject={(projectId) => navigate(`${BASE}/${projectId}`)}
              onNewProject={openNew}
            />
          ))}
        </section>
      )}

      {properties.data && properties.data.length > 0 && (
        <div className="flex justify-center">
          <Button variant="secondary" icon="add_home_work" onClick={() => openNew()}>
            Iniciar proyecto en mi propiedad
          </Button>
        </div>
      )}

      {newProjectOpen && properties.data && (
        <NewProjectModal
          open
          onClose={closeNew}
          properties={properties.data}
          defaultPropertyId={params.get("activo")}
        />
      )}
    </PageContainer>
  );
}
