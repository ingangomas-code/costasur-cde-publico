import type { NormDocument } from "@cde/shared";
import { useDeferredValue, useState } from "react";
import {
  excerptParts,
  normDocumentUrl,
  useNormDocuments,
  useNormSearch,
} from "../../features/normativa/api";
import { PageContainer, PageIntro, SectionTitle } from "../../features/portal/PageLayout";
import { EmptyState, ErrorState, FormField, Icon, Input, Skeleton, StatusBadge } from "../../ui";

/**
 * Biblioteca de normativa vigente (R1.5): los documentos de Costasur con su código y vigencia,
 * las plantillas en blanco y la búsqueda en el texto con cita de documento, sección y página.
 */
export default function NormativaPage() {
  const documents = useNormDocuments();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const rows = documents.data ?? [];

  return (
    <PageContainer>
      <PageIntro
        eyebrow="Base de conocimiento"
        title="Normativa de Costasur"
        description="Documentos vigentes, plantillas en blanco y búsqueda en el texto de la norma. Cuando dos documentos dicen cosas distintas, prevalece el Manual del Contratista 2026."
      />

      <section className="rounded-panel border border-line bg-surface p-6">
        <SectionTitle eyebrow="Documentos" title="Normativa y plantillas" />
        {documents.error ? (
          <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
        ) : documents.isLoading ? (
          <div className="mt-6 grid gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-panel" />
            ))}
          </div>
        ) : (
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <DocumentGroup title="Normativa" items={rows.filter((d) => d.kind === "normativa")} />
            <DocumentGroup
              title="Plantillas en blanco"
              items={rows.filter((d) => d.kind === "plantilla")}
            />
          </div>
        )}
      </section>

      <section className="rounded-panel border border-line bg-surface p-6">
        <SectionTitle eyebrow="Consulta" title="Buscar en la norma" />
        <FormField label="¿Qué quieres consultar?" className="mt-5 max-w-xl">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ej. cerco perimetral, paneles solares, retiros"
          />
        </FormField>
        <SearchResults query={deferred} />
      </section>
    </PageContainer>
  );
}

function DocumentGroup({ title, items }: { title: string; items: NormDocument[] }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      <ul className="mt-3 space-y-3">
        {items.map((doc) => (
          <li key={doc.code}>
            <a
              href={normDocumentUrl(doc.code)}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-3 rounded-panel bg-canvas-sunken p-4 transition-colors hover:bg-accent-soft"
            >
              <Icon
                name={doc.kind === "plantilla" ? "description" : "menu_book"}
                size={26}
                className="mt-0.5 shrink-0 text-accent"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{doc.title}</span>
                <span className="mt-1 block text-caption text-muted">
                  {doc.code} · {doc.version}
                  {doc.effective_from && ` · vigente desde ${formatDay(doc.effective_from)}`}
                </span>
              </span>
              {doc.prevails && (
                <StatusBadge tone="success" label="Prevalece" size="sm" className="shrink-0" />
              )}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SearchResults({ query }: { query: string }) {
  const search = useNormSearch(query);
  if (query.trim().length < 2) {
    return (
      <p className="mt-4 text-sm text-muted">
        Escribe al menos dos letras. Cada resultado indica documento, sección y página.
      </p>
    );
  }
  if (search.error)
    return <ErrorState error={search.error} onRetry={() => void search.refetch()} />;
  if (search.isLoading) return <Skeleton className="mt-5 h-24 rounded-panel" />;
  const hits = search.data ?? [];
  if (!hits.length) {
    return <EmptyState compact title="Sin resultados en la normativa para esa consulta." />;
  }
  return (
    <ol className="mt-5 space-y-3" aria-label="Resultados de la búsqueda">
      {hits.map((hit) => (
        <li key={hit.id} className="rounded-panel bg-canvas-sunken p-4">
          <p className="text-caption text-muted">
            {hit.document_code} · §{hit.section} · pág. {hit.page}
          </p>
          <p className="mt-1 text-sm font-semibold text-ink">{hit.title}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            …
            {excerptParts(hit.excerpt).map((part, index) =>
              part.mark ? (
                <mark key={index} className="rounded bg-warning-soft px-0.5 text-ink">
                  {part.text}
                </mark>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
            …
          </p>
        </li>
      ))}
    </ol>
  );
}

function formatDay(value: string): string {
  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
}
