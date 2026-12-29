import type { AiAssistantProfile, AssistantTurn } from "@cde/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../../lib/api";
import { Icon, useToast } from "../../ui";
import { useAskAssistant } from "./api";
import { OwnerDrafts } from "./OwnerDrafts";

/** Lo que cada audiencia puede esperar del asistente (texto fijo, no lo decide el modelo). */
const SCOPE: Record<AiAssistantProfile["audience"], string> = {
  externo:
    "Responde con sus datos y la normativa de Costasur. No tiene información interna de Costasur; las decisiones son de Costasur.",
  interno:
    "Asistente interno de Costasur: ayuda a priorizar, encontrar y explicar. No decide ni firma: dictámenes, inspecciones y sanciones se registran en el CDE.",
};

interface AssistantChatProps {
  profile: AiAssistantProfile;
  simulated: boolean;
  turns: AssistantTurn[];
  onTurnsChange: (turns: AssistantTurn[]) => void;
}

/**
 * Conversación del asistente por rol (ADR 0013). El perfil y sus herramientas los decide el
 * servidor; la web solo muestra las sugerencias del perfil y guarda el historial en memoria.
 */
export function AssistantChat({ profile, simulated, turns, onTurnsChange }: AssistantChatProps) {
  const toast = useToast();
  const ask = useAskAssistant();
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    form.current?.querySelector("textarea")?.focus();
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [turns.length, ask.isPending]);

  const send = (message: string) => {
    const next: AssistantTurn[] = [...turns, { role: "user", text: message }];
    onTurnsChange(next);
    setText("");
    void ask.mutateAsync(next.slice(-20)).then(
      (reply) => onTurnsChange([...next, { role: "assistant", text: reply.reply }]),
      (error: unknown) => {
        onTurnsChange(turns);
        setText(message);
        toast.show({
          tone: "error",
          title: "El asistente no pudo responder",
          description: errorMessage(error),
        });
      },
    );
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) send(text.trim());
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 [scrollbar-color:rgb(100_116_139/0.35)_transparent] [scrollbar-width:thin]">
        <p className="cde-glass-pill rounded-panel px-4 py-2 text-xs text-ink-soft">
          {SCOPE[profile.audience]}
        </p>
        {simulated && (
          <p className="mt-2 rounded-panel border border-warning-line bg-warning-soft/90 px-4 py-2 text-xs text-ink">
            Modo de prueba: respuestas simuladas, sin IA real.
          </p>
        )}

        {turns.length === 0 ? (
          <div className="mt-4 flex flex-col items-start gap-2">
            {profile.suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={ask.isPending}
                onClick={() => send(s)}
                className="cde-glass-pill rounded-full px-4 py-2 text-left text-sm font-medium text-ink transition hover:-translate-y-px hover:bg-white/80 disabled:opacity-60"
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          <ol
            className="mt-4 space-y-3"
            aria-label="Conversación con el asistente"
            aria-live="polite"
          >
            {turns.map((t, i) => (
              <li
                key={i}
                className={
                  t.role === "user"
                    ? "cde-glass-pill-brand ml-auto w-fit max-w-[85%] rounded-panel rounded-br-lg px-4 py-2 text-sm text-ink"
                    : "cde-glass-pill w-fit max-w-[92%] rounded-panel rounded-bl-lg px-4 py-2.5 text-sm whitespace-pre-line text-ink"
                }
              >
                <span className="sr-only">{t.role === "user" ? "Usted: " : "Asistente: "}</span>
                {t.text}
              </li>
            ))}
            {ask.isPending && (
              <li className="cde-glass-pill w-fit rounded-panel rounded-bl-lg px-4 py-2 text-sm text-muted">
                Pensando…
              </li>
            )}
          </ol>
        )}

        {profile.key === "propietario" && <OwnerDrafts />}
        <div ref={end} />
      </div>

      <form
        ref={form}
        aria-label="Preguntar al asistente"
        className="border-t border-white/60 px-3 py-3"
        onSubmit={onSubmit}
      >
        <div className="cde-glass-pill flex items-end gap-2 rounded-panel py-1.5 pr-1.5 pl-4 focus-within:ring-3 focus-within:ring-brand-blue/25">
          <textarea
            aria-label="Su pregunta"
            rows={1}
            maxLength={4000}
            value={text}
            placeholder="Escriba su pregunta"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (text.trim() && !ask.isPending) send(text.trim());
              }
            }}
            className="max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent py-2 text-body leading-snug text-ink outline-none placeholder:text-muted"
          />
          <button
            type="submit"
            aria-label="Enviar"
            disabled={!text.trim() || ask.isPending}
            className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-strong text-white shadow-[0_6px_16px_-6px_rgb(0_107_33/0.7)] transition hover:bg-accent disabled:bg-line-strong disabled:shadow-none"
          >
            <Icon name="arrow_upward" size={20} />
          </button>
        </div>
      </form>
    </div>
  );
}
