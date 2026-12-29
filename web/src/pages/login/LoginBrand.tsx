import { CostasurLogo } from "../../brand/CostasurLogo";
import { SeaWaves } from "../../brand/SeaWaves";

/**
 * Lado de marca de la entrada: logotipo, «Proceso de Registro de Obras en Nuestra Comunidad»
 * (la franja inferior del MVP) y el mar de Costasur. En el teléfono queda como una franja corta.
 */
export function LoginBrand() {
  return (
    <div className="relative isolate flex min-h-44 flex-col justify-end overflow-hidden rounded-dialog bg-linear-to-b from-accent-soft via-brand-blue-soft to-info-line p-6 md:min-h-52 lg:min-h-0 lg:justify-between lg:p-10">
      <CostasurLogo variant="horizontal" height={68} className="hidden lg:block" />
      <div className="pb-12 lg:pb-52">
        <p className="text-body text-muted">Common Data Environment</p>
        <p className="mt-2 font-title text-2xl leading-tight font-semibold tracking-tight text-ink lg:mt-3 lg:text-4xl">
          <span className="block">Proceso de</span>
          <span className="block">Registro de Obras</span>
        </p>
        <p className="mt-2 text-body text-muted lg:mt-4">En Nuestra Comunidad</p>
      </div>
      <SeaWaves className="absolute inset-x-0 bottom-0 -z-10 h-24 w-full lg:h-52" />
    </div>
  );
}
