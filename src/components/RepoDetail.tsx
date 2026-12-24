import {
  Check,
  Download,
  ExternalLink,
  FolderOpen,
  Package,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type { AssetInfo, DownloadProgressEvent, TrackedRepo } from "../types";

interface RepoDetailProps {
  repo: TrackedRepo;
  isChecking: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  activeDownload: DownloadProgressEvent | null;
  onCheckUpdates: (id: string) => void;
  onRemoveRepo: (id: string) => void;
  onSetInstalledVersion: (id: string, version: string | null) => void;
  onDownloadAsset: (
    repo: TrackedRepo,
    releaseTag: string,
    asset: AssetInfo,
  ) => void;
  onCancelDownload: (downloadId: string) => void;
  onOpenFolder: (id: string) => void;
  onLaunchPort: (repo: TrackedRepo) => void;
  onConfigureExecutable: (repo: TrackedRepo) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1024, idx);
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("es-ES", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getStageLabel(stage: DownloadProgressEvent["stage"]): string {
  switch (stage) {
    case "downloading":
      return "Descargando";
    case "backingUp":
      return "Guardando backup";
    case "extracting":
      return "Descomprimiendo";
    case "completed":
      return "Completado";
    case "cancelled":
      return "Cancelado";
    case "error":
      return "Error";
  }
}

export function RepoDetail({
  repo,
  isChecking,
  statusMessage,
  errorMessage,
  activeDownload,
  onCheckUpdates,
  onRemoveRepo,
  onSetInstalledVersion,
  onDownloadAsset,
  onCancelDownload,
  onOpenFolder,
  onLaunchPort,
  onConfigureExecutable,
}: RepoDetailProps) {
  const isDownloading =
    activeDownload !== null &&
    (activeDownload.stage === "downloading" ||
      activeDownload.stage === "backingUp" ||
      activeDownload.stage === "extracting");

  return (
    <section className="detail-panel">
      <header className="detail-header">
        <div>
          <div className="detail-title-row">
            <h1>{repo.alias}</h1>
            <span className="badge badge-provider">{repo.provider}</span>
            {repo.hasUpdate && (
              <span className="badge badge-update">
                Actualización pendiente
              </span>
            )}
          </div>
          <p className="detail-slug">
            {repo.owner}/{repo.repo}
          </p>
        </div>

        <div className="detail-header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onOpenFolder(repo.id)}
            title={repo.installPath ?? "Abrir carpeta de instalación"}
          >
            <FolderOpen size={15} />
            Abrir carpeta
          </button>

          <button
            type="button"
            className="btn btn-success"
            onClick={() => onLaunchPort(repo)}
            title={
              repo.executablePath
                ? `Ejecutar ${repo.executablePath}`
                : "Elegir ejecutable y lanzar port"
            }
          >
            <Play size={15} />
            Ejecutar Port
          </button>

          {repo.executablePath && (
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => onConfigureExecutable(repo)}
              title="Cambiar ejecutable principal"
              aria-label="Cambiar ejecutable principal"
            >
              <SlidersHorizontal size={15} />
            </button>
          )}

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onCheckUpdates(repo.id)}
            disabled={isChecking}
          >
            <RefreshCw size={15} className={isChecking ? "spin" : ""} />
            {isChecking ? "Consultando..." : "Buscar actualizaciones"}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-icon"
            onClick={() => onRemoveRepo(repo.id)}
            title="Eliminar repositorio"
            aria-label="Eliminar repositorio"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </header>

      <div className="version-summary">
        <div className="stat-card">
          <span className="stat-label">Versión instalada</span>
          <strong className="stat-value">
            {repo.installedVersion ?? "No definida"}
          </strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Última versión</span>
          <strong className="stat-value">
            {repo.latestVersion ?? "Sin consultar"}
          </strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Última comprobación</span>
          <strong className="stat-value stat-small">
            {formatDate(repo.lastCheckedAt)}
          </strong>
        </div>
      </div>

      {isDownloading && activeDownload && (
        <div className="download-card">
          <div className="download-card-top">
            <div className="download-title">
              <strong>
                {getStageLabel(activeDownload.stage)}: {activeDownload.assetName}
              </strong>
              <span className="badge badge-tag">
                {activeDownload.releaseTag}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => onCancelDownload(activeDownload.downloadId)}
            >
              <X size={14} />
              Cancelar
            </button>
          </div>

          <div className="progress-track">
            <div
              className="progress-fill"
              style={{
                width: `${Math.max(0, Math.min(100, activeDownload.percentage))}%`,
              }}
            />
          </div>

          <div className="download-meta">
            <span>{activeDownload.percentage.toFixed(1)}%</span>
            <span>
              {formatMb(activeDownload.downloadedBytes)}
              {activeDownload.totalBytes
                ? ` / ${formatMb(activeDownload.totalBytes)}`
                : ""}
            </span>
            <span>
              {activeDownload.stage === "downloading"
                ? `${formatMb(activeDownload.speedBytesPerSec)}/s`
                : activeDownload.message ?? ""}
            </span>
          </div>
        </div>
      )}

      {statusMessage && <p className="alert alert-info">{statusMessage}</p>}
      {errorMessage && <p className="alert alert-error">{errorMessage}</p>}

      <div className="releases-section">
        <h2>Releases ({repo.cachedReleases.length})</h2>

        {repo.cachedReleases.length === 0 ? (
          <div className="empty-state">
            <Package size={28} />
            <p>
              Aún no hay releases cacheadas para este repositorio. Pulsa{" "}
              <strong>Buscar actualizaciones</strong> para consultar la API.
            </p>
          </div>
        ) : (
          <div className="releases-list">
            {repo.cachedReleases.map((release) => {
              const isInstalled =
                repo.installedVersion !== null &&
                repo.installedVersion.replace(/^v/, "") ===
                  release.tagName.replace(/^v/, "");

              return (
                <article key={release.id} className="release-card">
                  <div className="release-header">
                    <div>
                      <div className="release-title-row">
                        <h3>{release.name}</h3>
                        <span className="badge badge-tag">
                          {release.tagName}
                        </span>
                        {release.prerelease && (
                          <span className="badge badge-prerelease">
                            Pre-release
                          </span>
                        )}
                        {release.draft && (
                          <span className="badge badge-prerelease">Draft</span>
                        )}
                        {isInstalled && (
                          <span className="badge badge-installed">
                            Instalada
                          </span>
                        )}
                      </div>
                      <span className="release-date">
                        Publicado: {formatDate(release.publishedAt)}
                      </span>
                    </div>

                    <div className="release-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onSetInstalledVersion(
                            repo.id,
                            isInstalled ? null : release.tagName,
                          )
                        }
                      >
                        <Check size={14} />
                        {isInstalled
                          ? "Quitar instalada"
                          : "Marcar como instalada"}
                      </button>
                      <a
                        href={release.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        <ExternalLink size={14} />
                        Ver
                      </a>
                    </div>
                  </div>

                  {release.body && (
                    <pre className="release-notes">
                      {release.body.length > 600
                        ? `${release.body.slice(0, 600)}…`
                        : release.body}
                    </pre>
                  )}

                  <div className="assets-block">
                    <h4>Assets ({release.assets.length})</h4>
                    {release.assets.length === 0 ? (
                      <p className="assets-empty">
                        Esta release no incluye archivos adjuntos.
                      </p>
                    ) : (
                      <ul className="assets-list">
                        {release.assets.map((asset) => (
                          <li key={asset.id} className="asset-item">
                            <span className="asset-name">{asset.name}</span>
                            <div className="asset-meta">
                              <span>{formatBytes(asset.size)}</span>
                              {asset.downloadCount !== null && (
                                <span>{asset.downloadCount} desc.</span>
                              )}
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={isDownloading}
                                onClick={() =>
                                  onDownloadAsset(repo, release.tagName, asset)
                                }
                              >
                                <Download size={13} />
                                Descargar
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
