import { Link } from "react-router-dom";
import { CostasurLogo } from "../../brand/CostasurLogo";
import { useSession } from "../../lib/session";
import { buttonClasses, Icon } from "../../ui";
import { ActionsSection } from "./ActionsSection";
import { BrandSection } from "./BrandSection";
import { ChartsSection } from "./ChartsSection";
import { ColorSection } from "./ColorSection";
import { DashboardExample } from "./DashboardExample";
import { DataSection } from "./DataSection";
import { FeedbackSection } from "./FeedbackSection";
import { FormsSection } from "./FormsSection";
import { ProjectExample } from "./ProjectExample";
import { RoutesSection } from "./RoutesSection";
import { TypographySection } from "./TypographySection";

const INDEX = [
  { id: "rutas", label: "Rutas del MVP" },
  { id: "marca", label: "Marca" },
  { id: "color", label: "Color" },
  { id: "tipografia", label: "Tipografía" },
  { id: "acciones", label: "Acciones y estado" },
  { id: "formularios", label: "Formularios" },
  { id: "datos", label: "Pestañas y tablas" },
  { id: "feedback", label: "Diálogos y estados" },
  { id: "graficos", label: "Gráficos (ECharts)" },
  { id: "dashboard", label: "Ejemplo · Dashboard" },
  { id: "expediente", label: "Ejemplo · Expediente" },
];

/**
 * /_ui — Vista previa del sistema de diseño (solo modo persona). Dirección visual para revisión
 * del autor: marca animada, tokens, componentes y dos pantallas de ejemplo con datos ilustrativos.
 */
export default function UiPreviewPage() {
  const { profile } = useSession();
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <CostasurLogo variant="horizontal" tone="white" height={40} />
          <span className="hidden h-6 w-px bg-white/15 sm:block" aria-hidden />
          <span className="hidden text-sm font-medium text-white/80 sm:block">
            Sistema de diseño
          </span>
          <div className="flex-1" />
          <Link
            to="/"
            className={buttonClasses({
              variant: "ghost",
              size: "sm",
              className: "text-white hover:bg-white/10",
            })}
          >
            <Icon name="arrow_back" size={16} />
            {profile ? "Volver al CDE" : "Ir a la entrada"}
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Índice del sistema de diseño" className="hidden lg:block">
          <ul className="sticky top-24 space-y-0.5 pt-10 text-sm">
            {INDEX.map((entry) => (
              <li key={entry.id}>
                <a
                  href={`#${entry.id}`}
                  className="block rounded-lg px-3 py-1.5 text-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
                >
                  {entry.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <main className="min-w-0 pt-8">
          <div className="rounded-panel border border-line bg-surface p-6 sm:p-8">
            <p className="text-xs font-semibold text-accent">Costasur CDE · Ola 1</p>
            <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink">
              Dirección visual
            </h1>
            <p className="mt-2 max-w-3xl text-body text-muted">
              Se conservan las rutas, la navegación y la estructura de pantallas del MVP; solo se
              aplica la identidad oficial Costasur (verde, azul y grafito, logotipos en SVG) y se
              pule el acabado. Componentes accesibles por teclado, estados con icono y texto, y
              animación de marca solo en carga y estados vacíos. Visible únicamente en modo persona;
              los datos de los ejemplos son ilustrativos.
            </p>
          </div>
          <div className="divide-y divide-line">
            <RoutesSection />
            <BrandSection />
            <ColorSection />
            <TypographySection />
            <ActionsSection />
            <FormsSection />
            <DataSection />
            <FeedbackSection />
            <ChartsSection />
            <DashboardExample />
            <ProjectExample />
          </div>
        </main>
      </div>
    </div>
  );
}
