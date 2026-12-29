import { useState } from "react";
import { CostasurLogo } from "../../brand/CostasurLogo";
import { CostasurMark } from "../../brand/CostasurMark";
import { Button, Card } from "../../ui";
import { Section, Specimen } from "./Section";

/** Variantes oficiales del logotipo y la marca animada (trazo del domo-ave y olas). */
export function BrandSection() {
  const [replay, setReplay] = useState(0);
  return (
    <Section
      id="marca"
      title="Marca"
      description="Logotipo oficial en línea (SVG) para poder animar el domo-ave y las olas. La animación es sobria y se desactiva con «reducir movimiento»."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="grid place-items-center py-10">
          <CostasurLogo variant="horizontal" height={64} />
        </Card>
        <Card className="grid place-items-center border-ink !bg-ink py-10">
          <CostasurLogo variant="horizontal" tone="white" height={64} />
        </Card>
        <Card className="grid place-items-center py-10">
          <CostasurLogo variant="horizontal" tone="mono" height={64} />
        </Card>
        <Card className="flex items-center justify-around py-8">
          <CostasurLogo variant="vertical" height={120} />
          <CostasurMark size={72} title="Isotipo Costasur" />
        </Card>
      </div>

      <Card className="mt-4">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Animaciones de referencia del paquete de marca, aplicadas a los ids oficiales.
          </p>
          <Button
            variant="secondary"
            size="sm"
            icon="replay"
            onClick={() => setReplay((n) => n + 1)}
          >
            Repetir
          </Button>
        </div>
        <div key={replay} className="grid grid-cols-1 gap-8 sm:grid-cols-3">
          <Specimen label="Trazo · entrada">
            <div className="grid h-36 place-items-center rounded-xl bg-canvas">
              <CostasurMark size={92} animate="draw" />
            </div>
          </Specimen>
          <Specimen label="Olas · estados vacíos">
            <div className="grid h-36 place-items-center rounded-xl bg-canvas">
              <CostasurMark size={92} animate="waves" />
            </div>
          </Specimen>
          <Specimen label="Splash · carga">
            <div className="grid h-36 place-items-center rounded-xl bg-ink">
              <CostasurMark size={92} animate="splash" tone="white" />
            </div>
          </Specimen>
        </div>
      </Card>
    </Section>
  );
}
