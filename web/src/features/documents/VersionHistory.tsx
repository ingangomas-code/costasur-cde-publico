import { buttonClasses, ErrorState, Icon, SkeletonText, StatusBadge } from "../../ui";
import { useDocument, versionDownloadUrl } from "./api";
import { CDE_STATE } from "./labels";
import {
  formatBytes,
  formatDateTime,
  shortHash,
  sortVersions,
  VERSION_OUTCOME,
  versionLabel,
  versionOutcome,
} from "./logic";

interface VersionHistoryProps {
  documentId: string;
  currentVersionId: string | null;
  onOpen: (versionId: string) => void;
}

/** Historial de versiones (v3, v2, v1…): estado, resultado, huella sha256 y descarga. */
export function VersionHistory({ documentId, currentVersionId, onOpen }: VersionHistoryProps) {
  const detail = useDocument(documentId);

  if (detail.isPending) return <SkeletonText lines={2} className="mt-3 pl-13" />;
  if (detail.isError) return <ErrorState compact error={detail.error} className="mt-3" />;

  const versions = sortVersions(detail.data.versions);
  return (
    <ol
      className="mt-3 flex flex-col gap-1.5 border-l-2 border-line pl-4 md:ml-13"
      aria-label="Historial de versiones"
    >
      {versions.map((version) => {
        const state = CDE_STATE[version.cde_state];
        const isCurrent = version.id === currentVersionId;
        const outcome = VERSION_OUTCOME[versionOutcome(version, isCurrent)];
        return (
          <li
            key={version.id}
            className="flex flex-col gap-2 rounded-xl bg-canvas-sunken px-3 py-2 sm:flex-row sm:items-center"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm text-ink-soft">
                <span className="font-semibold">{versionLabel(version)}</span>
                {isCurrent && (
                  <span className="ml-1.5 text-caption font-medium text-accent">vigente</span>
                )}
                <span className="text-muted">
                  {` · ${version.original_filename} · ${formatBytes(version.file_size_bytes)} · ${formatDateTime(version.created_at)}`}
                </span>
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-caption text-muted">
                <StatusBadge size="sm" tone={state.tone} icon={state.icon} label={state.label} />
                <StatusBadge
                  size="sm"
                  tone={outcome.tone}
                  icon={outcome.icon}
                  label={outcome.label}
                />
                <span title={version.checksum_sha256} className="font-mono">
                  sha256 {shortHash(version.checksum_sha256)}
                </span>
              </p>
              {version.rejection_reason && (
                <p className="mt-1 text-small text-danger">Motivo: {version.rejection_reason}</p>
              )}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                className={buttonClasses({ size: "sm", variant: "secondary" })}
                onClick={() => onOpen(version.id)}
              >
                <Icon name="visibility" size={16} />
                <span>Ver {versionLabel(version)}</span>
              </button>
              <a
                href={versionDownloadUrl(version.id)}
                className={buttonClasses({ size: "sm", variant: "ghost" })}
                download
              >
                <Icon name="download" size={16} />
                <span>Descargar</span>
              </a>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
