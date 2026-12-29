import { Link } from "react-router-dom";
import { CostasurMark } from "../../brand/CostasurMark";
import { buttonClasses, Icon } from "../../ui";

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-4 px-6 py-20 text-center">
      <CostasurMark size={64} animate="waves" />
      <p className="text-caption text-muted">Error 404</p>
      <h1 className="font-display text-2xl font-semibold text-ink">Esta página no existe</h1>
      <p className="text-body text-muted">
        La dirección no corresponde a ninguna sección del CDE o el enlace ya no es válido.
      </p>
      <Link to="/" className={buttonClasses({ variant: "secondary" })}>
        <Icon name="home" size={18} />
        Ir a mi portada
      </Link>
    </div>
  );
}
