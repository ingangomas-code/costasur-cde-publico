import { Card } from "../../ui";
import { Section } from "./Section";

export function TypographySection() {
  return (
    <Section
      id="tipografia"
      title="Tipografía"
      description="Montserrat (la del logotipo) para títulos; Inter para la interfaz y los datos, con cifras tabulares."
    >
      <Card className="space-y-5">
        <div>
          <p className="text-xs font-semibold text-accent">Antetítulo · Inter 12 semibold</p>
          <p className="mt-1 font-display text-display font-semibold tracking-tight text-ink">
            Título de página · Montserrat 28 bold
          </p>
        </div>
        <p className="font-display text-xl font-semibold text-ink">
          Título de sección · Montserrat 20
        </p>
        <p className="text-body font-semibold text-ink">Título de tarjeta · Inter 15 semibold</p>
        <p className="max-w-2xl text-body text-ink-soft">
          Texto de lectura · Inter 15. El activo es la entidad permanente: los expedientes,
          propietarios, arquitectos y contratistas son procesos o actores temporales ligados a él.
        </p>
        <p className="text-sm text-muted">Texto secundario · Inter 14, color muted.</p>
        <p className="font-display text-display font-semibold text-ink tabular-nums">
          1 234 · 38,5 %
        </p>
      </Card>
    </Section>
  );
}
