import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Package,
  Pencil,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import type {
  AssetInfo,
  DownloadProgressEvent,
  ReleaseInfo,
  TrackedRepo,
  VirusTotalError,
} from "../types";
import {
  getDirectoryUrl,
  getHtmlRepoRootUrl,
  getProviderDisplayInfo,
  getRawRepoRootUrl,
  getReleaseMarkdownUrls,
  getRepoWebUrl,
} from "../utils/providers";
import { AssetRow, type AssetScanState } from "./AssetRow";
import { MarkdownViewer } from "./MarkdownViewer";

type DetailTab = "release" | "readme" | "history";

interface RepoDetailProps {
  repo: TrackedRepo;
  isChecking: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  activeDownload: DownloadProgressEvent | null;
  onCheckUpdates: (id: string) => void;
  onEditRepo: (repo: TrackedRepo) => void;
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
  onRepoUpdated: (repo: TrackedRepo) => void;
  hasVirusTotalApiKey: boolean;
  onOpenSettings: () => void;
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

function normalizeVersion(v: string | null | undefined): string {
  return (v ?? "").trim().replace(/^v/, "");
}

function findDefaultRelease(releases: ReleaseInfo[]): ReleaseInfo | null {
  if (releases.length === 0) return null;
  return (
    releases.find((r) => !r.draft && !r.prerelease) ??
    releases.find((r) => !r.draft) ??
    releases[0]
  );
}

function summarizeReleaseBody(body: string | null): string | null {
  if (!body) return null;
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return null;
  return plain.length > 180 ? `${plain.slice(0, 180)}…` : plain;
}

export function RepoDetail({
  repo,
  isChecking,
  statusMessage,
  errorMessage,
  activeDownload,
  onCheckUpdates,
  onEditRepo,
  onRemoveRepo,
  onSetInstalledVersion,
  onDownloadAsset,
  onCancelDownload,
  onOpenFolder,
  onLaunchPort,
  onConfigureExecutable,
  onRepoUpdated,
  hasVirusTotalApiKey,
  onOpenSettings,
}: RepoDetailProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>("release");
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(
    null,
  );
  const [readmeLoading, setReadmeLoading] = useState(false);
  const [readmeError, setReadmeError] = useState<string | null>(null);
  const [readmeStatus, setReadmeStatus] = useState<string | null>(null);
  const [scanByAsset, setScanByAsset] = useState<Record<string, AssetScanState>>(
    {},
  );

  // Reset tab and transient states when switching to another repository.
  useEffect(() => {
    setActiveTab("release");
    setSelectedReleaseId(null);
    setReadmeError(null);
    setReadmeStatus(null);
    setScanByAsset({});
  }, [repo.id]);

  // Load README automatically when opening the README tab (uses local cache first).
  useEffect(() => {
    if (activeTab !== "readme") return;
    if (repo.cachedReadme || repo.readmeMissing) return;

    let cancelled = false;
    setReadmeLoading(true);
    setReadmeError(null);
    setReadmeStatus(null);

    api
      .fetchRepoReadme(repo.id, false)
      .then((res) => {
        if (cancelled) return;
        onRepoUpdated(res.repo);
        if (res.fromCache) {
          setReadmeStatus("Cargado desde caché local.");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setReadmeError(
          typeof err === "string"
            ? err
            : "No se pudo obtener el README del repositorio.",
        );
      })
      .finally(() => {
        if (!cancelled) setReadmeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, repo.id, repo.cachedReadme, repo.readmeMissing, onRepoUpdated]);

  async function handleRefreshReadme() {
    setReadmeLoading(true);
    setReadmeError(null);
    setReadmeStatus(null);
    try {
      const res = await api.fetchRepoReadme(repo.id, true);
      onRepoUpdated(res.repo);
      if (res.notModified) {
        setReadmeStatus("Sin cambios (304 Not Modified — caché ETag).");
      } else if (res.readme) {
        setReadmeStatus("README actualizado y guardado en caché local.");
      } else {
        setReadmeStatus("Este repositorio no tiene README.");
      }
    } catch (err) {
      setReadmeError(
        typeof err === "string"
          ? err
          : "No se pudo actualizar el README del repositorio.",
      );
    } finally {
      setReadmeLoading(false);
    }
  }

  function handleOpenExternal(url: string | null | undefined) {
    if (!url) return;
    void api.openExternalUrl(url);
  }

  async function handleScanAsset(asset: AssetInfo) {
    if (!hasVirusTotalApiKey) {
      setScanByAsset((prev) => ({
        ...prev,
        [asset.downloadUrl]: { kind: "missing_key" },
      }));
      return;
    }

    setScanByAsset((prev) => ({
      ...prev,
      [asset.downloadUrl]: { kind: "scanning" },
    }));

    try {
      const result = await api.scanAssetVirusTotal(
        asset.downloadUrl,
        asset.digest ?? null,
      );
      setScanByAsset((prev) => ({
        ...prev,
        [asset.downloadUrl]: { kind: "done", result },
      }));
    } catch (err) {
      const vtErr = err as Partial<VirusTotalError> | string;
      if (typeof vtErr === "object" && vtErr !== null && vtErr.code) {
        if (vtErr.code === "MissingApiKey") {
          setScanByAsset((prev) => ({
            ...prev,
            [asset.downloadUrl]: { kind: "missing_key" },
          }));
          return;
        }
        if (vtErr.code === "RateLimited") {
          setScanByAsset((prev) => ({
            ...prev,
            [asset.downloadUrl]: {
              kind: "rate_limited",
              message:
                vtErr.message ||
                "Límite de la API gratuita de VirusTotal (4 req/min) alcanzado. Espera unos segundos.",
            },
          }));
          return;
        }
        setScanByAsset((prev) => ({
          ...prev,
          [asset.downloadUrl]: {
            kind: "error",
            code: vtErr.code,
            message:
              vtErr.message || "No se pudo completar el análisis en VirusTotal.",
          },
        }));
        return;
      }

      setScanByAsset((prev) => ({
        ...prev,
        [asset.downloadUrl]: {
          kind: "error",
          message:
            typeof vtErr === "string"
              ? vtErr
              : "No se pudo completar el análisis en VirusTotal.",
        },
      }));
    }
  }

  function handleDismissScan(downloadUrl: string) {
    setScanByAsset((prev) => {
      const next = { ...prev };
      delete next[downloadUrl];
      return next;
    });
  }

  const isDownloading =
    activeDownload !== null &&
    (activeDownload.stage === "downloading" ||
      activeDownload.stage === "backingUp" ||
      activeDownload.stage === "extracting");

  const isDownloadComplete = activeDownload?.stage === "completed";

  const defaultRelease = findDefaultRelease(repo.cachedReleases);
  const activeRelease =
    (selectedReleaseId
      ? repo.cachedReleases.find((r) => r.id === selectedReleaseId)
      : null) ?? defaultRelease;
  const isViewingHistorical =
    activeRelease !== null &&
    defaultRelease !== null &&
    activeRelease.id !== defaultRelease.id;

  const activeIsInstalled =
    activeRelease !== null &&
    repo.installedVersion !== null &&
    normalizeVersion(repo.installedVersion) ===
      normalizeVersion(activeRelease.tagName);

  const readme = repo.cachedReadme;
  const providerInfo = getProviderDisplayInfo(repo);
  const repoWebUrl = getRepoWebUrl(repo);
  const readmeRawRoot = getRawRepoRootUrl(repo, readme?.downloadUrl);
  const readmeRawBase =
    getDirectoryUrl(readme?.downloadUrl) ?? readmeRawRoot;
  const readmeHtmlRoot = getHtmlRepoRootUrl(repo, readme?.htmlUrl);
  const readmeHtmlBase =
    getDirectoryUrl(readme?.htmlUrl) ?? readmeHtmlRoot;
  const releaseMarkdownUrls = activeRelease
    ? getReleaseMarkdownUrls(repo, activeRelease.tagName)
    : null;

  return (
    <section className="detail-panel anim-switch-port">
      <header className="detail-header">
        <div>
          <div className="detail-title-row">
            <h1>{repo.alias}</h1>
            <span className="badge badge-provider" title={repo.baseUrl}>
              {providerInfo.fullLabel}
            </span>
            {repo.hasUpdate && (
              <span className="badge badge-update">
                Nueva actualización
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
            onClick={() => handleOpenExternal(repoWebUrl)}
            title={repoWebUrl}
          >
            <ExternalLink size={15} />
            Abrir en web
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => onEditRepo(repo)}
            title="Editar repositorio"
            aria-label="Editar repositorio"
          >
            <Pencil size={15} />
          </button>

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
            className="btn btn-primary"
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
            className="btn btn-secondary"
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

      {activeDownload && (
        <div
          className={`download-card ${isDownloadComplete ? "is-complete" : ""}`}
        >
          <div className="download-card-top">
            <div className="download-title">
              {isDownloadComplete && (
                <span className="download-complete-icon" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
              )}
              <strong>
                {getStageLabel(activeDownload.stage)}: {activeDownload.assetName}
              </strong>
              <span className="badge badge-tag">
                {activeDownload.releaseTag}
              </span>
            </div>
            {!isDownloadComplete && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onCancelDownload(activeDownload.downloadId)}
              >
                <X size={14} />
                Cancelar
              </button>
            )}
          </div>

          <div className="progress-track">
            <div
              className="progress-fill"
              style={
                {
                  "--progress": Math.max(
                    0,
                    Math.min(1, activeDownload.percentage / 100),
                  ),
                } as CSSProperties
              }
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

      <nav className="detail-tabs" aria-label="Secciones del repositorio">
        <button
          type="button"
          className={`tab-btn ${activeTab === "release" ? "active" : ""}`}
          onClick={() => setActiveTab("release")}
        >
          <Package size={15} />
          Release actual y descargas
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "readme" ? "active" : ""}`}
          onClick={() => setActiveTab("readme")}
        >
          <BookOpen size={15} />
          README
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <History size={15} />
          Historial de releases
          <span className="tab-count">{repo.cachedReleases.length}</span>
        </button>
      </nav>

      {/* TAB 1: Release actual (o seleccionada) y descargas */}
      {activeTab === "release" && (
        <div className="tab-panel">
          {!activeRelease ? (
            <div className="empty-state">
              <Package size={28} />
              <p>
                {repo.lastCheckedAt
                  ? "Este repositorio no tiene releases publicadas todavía."
                  : (
                    <>
                      Aún no hay releases cacheadas para este repositorio. Pulsa{" "}
                      <strong>Buscar actualizaciones</strong> para consultar la
                      API.
                    </>
                  )}
              </p>
            </div>
          ) : (
            <article className="release-card release-card-featured">
              {isViewingHistorical && (
                <div className="history-banner">
                  <span>
                    Viendo una versión anterior:{" "}
                    <strong>{activeRelease.tagName}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedReleaseId(null)}
                  >
                    <ArrowLeft size={13} />
                    Volver a la más reciente ({defaultRelease?.tagName})
                  </button>
                </div>
              )}

              <div className="release-header">
                <div>
                  <div className="release-title-row">
                    <h2>{activeRelease.name}</h2>
                    <span className="badge badge-tag">
                      {activeRelease.tagName}
                    </span>
                    {defaultRelease?.id === activeRelease.id && (
                      <span className="badge badge-latest">Más reciente</span>
                    )}
                    {activeRelease.prerelease && (
                      <span className="badge badge-prerelease">
                        Pre-release
                      </span>
                    )}
                    {activeRelease.draft && (
                      <span className="badge badge-prerelease">Draft</span>
                    )}
                    {activeIsInstalled && (
                      <span className="badge badge-installed">Instalada</span>
                    )}
                  </div>
                  <span className="release-date">
                    Publicado: {formatDate(activeRelease.publishedAt)}
                  </span>
                </div>

                <div className="release-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onSetInstalledVersion(
                        repo.id,
                        activeIsInstalled ? null : activeRelease.tagName,
                      )
                    }
                  >
                    <Check size={14} />
                    {activeIsInstalled
                      ? "Quitar instalada"
                      : "Marcar como instalada"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleOpenExternal(activeRelease.htmlUrl)}
                  >
                    <ExternalLink size={14} />
                    Ver en {providerInfo.label}
                  </button>
                </div>
              </div>

              <div className="assets-block assets-featured">
                <h3>Descargas ({activeRelease.assets.length})</h3>
                {activeRelease.assets.length === 0 ? (
                  <p className="assets-empty">
                    Esta release no incluye archivos adjuntos descargables.
                  </p>
                ) : (
                  <ul className="assets-list">
                    {activeRelease.assets.map((asset) => (
                      <AssetRow
                        key={asset.id}
                        asset={asset}
                        isDownloading={isDownloading}
                        hasVirusTotalApiKey={hasVirusTotalApiKey}
                        scanState={
                          scanByAsset[asset.downloadUrl] ?? { kind: "idle" }
                        }
                        onScan={(a) => void handleScanAsset(a)}
                        onDismissScan={handleDismissScan}
                        onDownload={(a) =>
                          onDownloadAsset(repo, activeRelease.tagName, a)
                        }
                        onOpenSettings={onOpenSettings}
                        onOpenExternal={(url) => handleOpenExternal(url)}
                        formatBytes={formatBytes}
                      />
                    ))}
                  </ul>
                )}
              </div>

              <div className="release-notes-section">
                <h3>Notas de la versión</h3>
                {activeRelease.body && activeRelease.body.trim().length > 0 ? (
                  <div className="markdown-surface">
                    <MarkdownViewer
                      content={activeRelease.body}
                      rawBaseUrl={releaseMarkdownUrls?.rawBaseUrl}
                      rawRootUrl={releaseMarkdownUrls?.rawBaseUrl}
                      htmlBaseUrl={releaseMarkdownUrls?.htmlBaseUrl}
                      htmlRootUrl={releaseMarkdownUrls?.htmlBaseUrl}
                    />
                  </div>
                ) : (
                  <p className="assets-empty">
                    Esta release no incluye notas de cambios.
                  </p>
                )}
              </div>
            </article>
          )}
        </div>
      )}

      {/* TAB 2: README del repositorio */}
      {activeTab === "readme" && (
        <div className="tab-panel">
          <div className="readme-toolbar">
            <div className="readme-meta">
              <FileText size={15} />
              <strong>{readme?.path ?? "README"}</strong>
              {repo.readmeFetchedAt && (
                <span className="release-date">
                  Actualizado: {formatDate(repo.readmeFetchedAt)}
                </span>
              )}
            </div>
            <div className="readme-actions">
              {readme?.htmlUrl && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleOpenExternal(readme.htmlUrl)}
                >
                  <ExternalLink size={14} />
                  Abrir en {providerInfo.label}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleRefreshReadme()}
                disabled={readmeLoading}
              >
                <RefreshCw
                  size={14}
                  className={readmeLoading ? "spin" : ""}
                />
                {readmeLoading ? "Actualizando..." : "Actualizar README"}
              </button>
            </div>
          </div>

          {readmeStatus && <p className="alert alert-info">{readmeStatus}</p>}
          {readmeError && <p className="alert alert-error">{readmeError}</p>}

          {readmeLoading && !readme ? (
            <div className="empty-state">
              <Loader2 size={28} className="spin" />
              <p>Cargando README del repositorio...</p>
            </div>
          ) : repo.readmeMissing || !readme ? (
            <div className="empty-state">
              <BookOpen size={28} />
              <p>
                {repo.readmeMissing
                  ? "Este repositorio no tiene un archivo README disponible."
                  : "No se pudo cargar el README en este momento."}
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleRefreshReadme()}
                disabled={readmeLoading}
              >
                <RefreshCw size={14} />
                Reintentar
              </button>
            </div>
          ) : (
            <div className="markdown-surface readme-surface">
              <MarkdownViewer
                content={readme.content}
                rawBaseUrl={readmeRawBase}
                rawRootUrl={readmeRawRoot}
                htmlBaseUrl={readmeHtmlBase}
                htmlRootUrl={readmeHtmlRoot}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Historial de releases */}
      {activeTab === "history" && (
        <div className="tab-panel">
          {repo.cachedReleases.length === 0 ? (
            <div className="empty-state">
              <History size={28} />
              <p>
                {repo.lastCheckedAt
                  ? "Este repositorio no tiene releases en su historial."
                  : (
                    <>
                      Aún no hay releases cacheadas. Pulsa{" "}
                      <strong>Buscar actualizaciones</strong> para consultar el
                      historial.
                    </>
                  )}
              </p>
            </div>
          ) : (
            <div className="releases-list">
              {repo.cachedReleases.map((release) => {
                const isInstalled =
                  repo.installedVersion !== null &&
                  normalizeVersion(repo.installedVersion) ===
                    normalizeVersion(release.tagName);
                const isSelected = activeRelease?.id === release.id;
                const isLatest = defaultRelease?.id === release.id;
                const preview = summarizeReleaseBody(release.body);

                return (
                  <article
                    key={release.id}
                    className={`release-card history-card ${isSelected ? "selected" : ""}`}
                  >
                    <div className="release-header">
                      <div>
                        <div className="release-title-row">
                          <h3>{release.name}</h3>
                          <span className="badge badge-tag">
                            {release.tagName}
                          </span>
                          {isLatest && (
                            <span className="badge badge-latest">
                              Más reciente
                            </span>
                          )}
                          {release.prerelease && (
                            <span className="badge badge-prerelease">
                              Pre-release
                            </span>
                          )}
                          {release.draft && (
                            <span className="badge badge-prerelease">
                              Draft
                            </span>
                          )}
                          {isInstalled && (
                            <span className="badge badge-installed">
                              Instalada
                            </span>
                          )}
                        </div>
                        <span className="release-date">
                          Publicado: {formatDate(release.publishedAt)} ·{" "}
                          {release.assets.length} archivo(s)
                        </span>
                      </div>

                      <div className="release-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setSelectedReleaseId(release.id);
                            setActiveTab("release");
                          }}
                        >
                          <Package size={13} />
                          Ver notas y descargas
                        </button>
                        {isInstalled ? (
                          <span
                            className="badge badge-installed-active"
                            title="Esta versión está marcada como instalada"
                          >
                            <Check size={13} />
                            Instalada
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              onSetInstalledVersion(repo.id, release.tagName)
                            }
                          >
                            Marcar instalada
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleOpenExternal(release.htmlUrl)}
                          title={`Abrir release en ${providerInfo.label}`}
                          aria-label={`Abrir release en ${providerInfo.label}`}
                        >
                          <ExternalLink size={14} />
                        </button>
                      </div>
                    </div>

                    {preview && <p className="history-preview">{preview}</p>}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
