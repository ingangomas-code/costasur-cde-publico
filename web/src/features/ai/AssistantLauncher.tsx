import type { AssistantTurn } from "@cde/shared";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "../../lib/session";
import { Icon, IconButton } from "../../ui";
import { AssistantChat } from "./AssistantChat";
import { useAiStatus } from "./api";
import { boardPlacement, useOrbPosition } from "./useOrbPosition";

/**
 * Asistente por rol en todas las pantallas (ADR 0013): un orbe verde y azul flota sobre la
 * aplicación (se puede arrastrar para no tapar nada) y al pulsarlo abre una pizarra de cristal
 * con el chat, superpuesta: no empuja ni bloquea la pantalla de debajo, que sigue usable.
 * Sin la IA activada o sin perfil para su rol, no se muestra.
 * La conversación se conserva al navegar y se pierde al recargar. Pertenece a la persona y a su
 * perfil: si cambia la sesión (otra persona u otro rol), el panel se cierra y empieza de cero.
 */
export function AssistantLauncher() {
  const status = useAiStatus();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<AssistantTurn[]>([]);

  const profile = status.data?.enabled ? status.data.profile : null;
  // Ajuste durante el render (sin efecto): otra persona u otro perfil, otra conversación.
  const owner = `${session.profile?.id ?? ""}:${profile?.key ?? ""}`;
  const [lastOwner, setLastOwner] = useState(owner);
  if (owner !== lastOwner) {
    setLastOwner(owner);
    setTurns([]);
    setOpen(false);
  }

  const toggle = useCallback(() => setOpen((v) => !v), []);
  const orb = useOrbPosition(toggle);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!profile) return null;

  const board = boardPlacement(orb.orb, orb.view);

  return (
    <>
      {open && (
        <section
          role="dialog"
          aria-label={`Asistente de ${profile.label}`}
          style={{ ...board.style, transformOrigin: board.origin }}
          className="cde-glass cde-pizarra-entra fixed z-40 flex flex-col overflow-hidden rounded-panel"
        >
          <header className="flex items-center justify-between gap-3 border-b border-white/60 px-5 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className="cde-orb relative h-8 w-8 shrink-0 rounded-full" />
              <div className="min-w-0">
                <p className="text-caption text-muted">Asistente</p>
                <h2 className="truncate text-heading text-ink">{profile.label}</h2>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {turns.length > 0 && (
                <IconButton
                  icon="restart_alt"
                  label="Nueva conversación"
                  size="sm"
                  onClick={() => setTurns([])}
                />
              )}
              <IconButton
                icon="close"
                label="Cerrar el asistente"
                size="sm"
                onClick={() => setOpen(false)}
              />
            </div>
          </header>
          <AssistantChat
            profile={profile}
            simulated={status.data!.simulated}
            turns={turns}
            onTurnsChange={setTurns}
          />
        </section>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? "Ocultar el asistente" : `Abrir el asistente de ${profile.label}`}
        title="Asistente · arrástrelo para moverlo"
        style={orb.style}
        {...orb.handlers}
        className="cde-orb fixed z-40 grid cursor-grab place-items-center rounded-full text-white select-none active:cursor-grabbing"
      >
        {open && <Icon name="close" size={22} className="relative z-10" />}
      </button>
    </>
  );
}
