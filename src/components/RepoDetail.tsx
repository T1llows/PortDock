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
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useI18n, type TranslationKey } from "../i18n";
import { localizeBackendError, localizeVirusTotalError } from "../i18n/errors";
import type {
  AssetInfo,
  ChecksumVerification,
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
  checksumByAsset: Record<string, ChecksumVerification>;
  onOpenSettings: () => void;
}

const STAGE_KEYS: Record<DownloadProgressEvent["stage"], TranslationKey> = {
  downloading: "detail.stage.downloading",
  verifying: "detail.stage.verifying",
  checksumMismatch: "detail.stage.checksumMismatch",
  backingUp: "detail.stage.backingUp",
  extracting: "detail.stage.extracting",
  completed: "detail.stage.completed",
  cancelled: "detail.stage.cancelled",
  error: "detail.stage.error",
};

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
  checksumByAsset,
  onOpenSettings,
}: RepoDetailProps) {
  const { t, formatDate, formatBytes, formatMb } = useI18n();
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
          setReadmeStatus(t("detail.readmeFromCache"));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setReadmeError(
          localizeBackendError(err, t, "detail.readmeLoadError"),
        );
      })
      .finally(() => {
        if (!cancelled) setReadmeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, repo.id, repo.cachedReadme, repo.readmeMissing, onRepoUpdated, t]);

  async function handleRefreshReadme() {
    setReadmeLoading(true);
    setReadmeError(null);
    setReadmeStatus(null);
    try {
      const res = await api.fetchRepoReadme(repo.id, true);
      onRepoUpdated(res.repo);
      if (res.notModified) {
        setReadmeStatus(t("detail.readmeNotModified"));
      } else if (res.readme) {
        setReadmeStatus(t("detail.readmeRefreshed"));
      } else {
        setReadmeStatus(t("detail.readmeMissingShort"));
      }
    } catch (err) {
      setReadmeError(
        localizeBackendError(err, t, "detail.readmeRefreshError"),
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
              message: localizeVirusTotalError(vtErr.code, vtErr.message, t),
            },
          }));
          return;
        }
        setScanByAsset((prev) => ({
          ...prev,
          [asset.downloadUrl]: {
            kind: "error",
            code: vtErr.code,
            message: localizeVirusTotalError(vtErr.code, vtErr.message, t),
          },
        }));
        return;
      }

      setScanByAsset((prev) => ({
        ...prev,
        [asset.downloadUrl]: {
          kind: "error",
          message: localizeBackendError(vtErr, t, "asset.vtErrorFallback"),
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
      activeDownload.stage === "verifying" ||
      activeDownload.stage === "backingUp" ||
      activeDownload.stage === "extracting");

  const isVerifying = activeDownload?.stage === "verifying";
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
  const readmeRawBase = getDirectoryUrl(readme?.downloadUrl) ?? readmeRawRoot;
  const readmeHtmlRoot = getHtmlRepoRootUrl(repo, readme?.htmlUrl);
  const readmeHtmlBase = getDirectoryUrl(readme?.htmlUrl) ?? readmeHtmlRoot;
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
              <span className="badge badge-update">{t("detail.newUpdate")}</span>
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
            {t("detail.openWeb")}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => onEditRepo(repo)}
            title={t("detail.editRepo")}
            aria-label={t("detail.editRepo")}
          >
            <Pencil size={15} />
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onOpenFolder(repo.id)}
            title={repo.installPath ?? t("detail.openFolderDefaultTitle")}
          >
            <FolderOpen size={15} />
            {t("detail.openFolder")}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onLaunchPort(repo)}
            title={
              repo.executablePath
                ? t("detail.launchExecTitle", { path: repo.executablePath })
                : t("detail.launchPickTitle")
            }
          >
            <Play size={15} />
            {t("detail.launchPort")}
          </button>

          {repo.executablePath && (
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => onConfigureExecutable(repo)}
              title={t("detail.changeExecutable")}
              aria-label={t("detail.changeExecutable")}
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
            {isChecking ? t("detail.checking") : t("detail.checkUpdates")}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-icon"
            onClick={() => onRemoveRepo(repo.id)}
            title={t("detail.removeRepo")}
            aria-label={t("detail.removeRepo")}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </header>

      <div className="version-summary">
        <div className="stat-card">
          <span className="stat-label">{t("detail.installedVersion")}</span>
          <strong className="stat-value">
            {repo.installedVersion ?? t("detail.notDefined")}
          </strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t("detail.latestVersion")}</span>
          <strong className="stat-value">
            {repo.latestVersion ?? t("detail.notChecked")}
          </strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t("detail.lastChecked")}</span>
          <strong className="stat-value stat-small">
            {formatDate(repo.lastCheckedAt)}
          </strong>
        </div>
      </div>

      {activeDownload && (
        <div
          className={`download-card ${isDownloadComplete ? "is-complete" : ""} ${isVerifying ? "is-verifying" : ""}`}
        >
          <div className="download-card-top">
            <div className="download-title">
              {isDownloadComplete && (
                <span className="download-complete-icon" aria-hidden="true">
                  <CheckCircle2 size={18} />
                </span>
              )}
              {isVerifying && (
                <span className="sha-verify-icon sha-verify-pulse" aria-hidden="true">
                  <ShieldCheck size={17} />
                </span>
              )}
              <strong>
                {t(STAGE_KEYS[activeDownload.stage])}: {activeDownload.assetName}
              </strong>
              <span className="badge badge-tag">
                {activeDownload.releaseTag}
              </span>
              {isDownloadComplete &&
                activeDownload.checksum?.status === "verified" && (
                  <span
                    className="sha-pill sha-verified"
                    title={t("asset.shaVerifiedTitle", {
                      hash: `${activeDownload.checksum.sha256.slice(0, 12)}…`,
                    })}
                  >
                    <ShieldCheck size={12} aria-hidden="true" />
                    {t("asset.shaVerified")}
                  </span>
                )}
              {isDownloadComplete &&
                activeDownload.checksum?.status === "unavailable" && (
                  <span
                    className="sha-pill sha-unavailable"
                    title={t("asset.shaUnavailableTitle", {
                      hash: `${activeDownload.checksum.actual.slice(0, 12)}…`,
                    })}
                  >
                    {t("asset.shaUnavailable")}
                  </span>
                )}
            </div>
            {!isDownloadComplete && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onCancelDownload(activeDownload.downloadId)}
              >
                <X size={14} />
                {t("common.cancel")}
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
                : isVerifying
                  ? t("detail.verifyingSha256")
                  : activeDownload.message ?? ""}
            </span>
          </div>
        </div>
      )}

      {statusMessage && <p className="alert alert-info">{statusMessage}</p>}
      {errorMessage && <p className="alert alert-error">{errorMessage}</p>}

      <nav className="detail-tabs" aria-label={t("detail.tabsAria")}>
        <button
          type="button"
          className={`tab-btn ${activeTab === "release" ? "active" : ""}`}
          onClick={() => setActiveTab("release")}
        >
          <Package size={15} />
          {t("detail.tabRelease")}
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "readme" ? "active" : ""}`}
          onClick={() => setActiveTab("readme")}
        >
          <BookOpen size={15} />
          {t("detail.tabReadme")}
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === "history" ? "active" : ""}`}
          onClick={() => setActiveTab("history")}
        >
          <History size={15} />
          {t("detail.tabHistory")}
          <span className="tab-count">{repo.cachedReleases.length}</span>
        </button>
      </nav>

      {/* TAB 1: Current or selected release and downloads */}
      {activeTab === "release" && (
        <div className="tab-panel">
          {!activeRelease ? (
            <div className="empty-state">
              <Package size={28} />
              <p>
                {repo.lastCheckedAt ? (
                  t("detail.noPublishedReleases")
                ) : (
                  <>
                    {t("detail.noCachedReleasesBefore")}
                    <strong>{t("detail.checkUpdates")}</strong>
                    {t("detail.noCachedReleasesAfter")}
                  </>
                )}
              </p>
            </div>
          ) : (
            <article className="release-card release-card-featured">
              {isViewingHistorical && (
                <div className="history-banner">
                  <span>
                    {t("detail.viewingOlderVersion")}{" "}
                    <strong>{activeRelease.tagName}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedReleaseId(null)}
                  >
                    <ArrowLeft size={13} />
                    {t("detail.backToLatest", {
                      version: defaultRelease?.tagName ?? "",
                    })}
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
                      <span className="badge badge-latest">
                        {t("detail.badgeLatest")}
                      </span>
                    )}
                    {activeRelease.prerelease && (
                      <span className="badge badge-prerelease">
                        {t("detail.badgePrerelease")}
                      </span>
                    )}
                    {activeRelease.draft && (
                      <span className="badge badge-prerelease">
                        {t("detail.badgeDraft")}
                      </span>
                    )}
                    {activeIsInstalled && (
                      <span className="badge badge-installed">
                        {t("detail.badgeInstalled")}
                      </span>
                    )}
                  </div>
                  <span className="release-date">
                    {t("detail.published", {
                      date: formatDate(activeRelease.publishedAt),
                    })}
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
                      ? t("detail.removeInstalled")
                      : t("detail.markAsInstalled")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleOpenExternal(activeRelease.htmlUrl)}
                  >
                    <ExternalLink size={14} />
                    {t("detail.viewOnProvider", {
                      provider: providerInfo.label,
                    })}
                  </button>
                </div>
              </div>

              <div className="assets-block assets-featured">
                <h3>
                  {t("detail.downloadsTitle", {
                    count: activeRelease.assets.length,
                  })}
                </h3>
                {activeRelease.assets.length === 0 ? (
                  <p className="assets-empty">{t("detail.noAssets")}</p>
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
                        checksum={checksumByAsset[asset.downloadUrl] ?? null}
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
                <h3>{t("detail.releaseNotesTitle")}</h3>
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
                  <p className="assets-empty">{t("detail.noReleaseNotes")}</p>
                )}
              </div>
            </article>
          )}
        </div>
      )}

      {/* TAB 2: Repository README */}
      {activeTab === "readme" && (
        <div className="tab-panel">
          <div className="readme-toolbar">
            <div className="readme-meta">
              <FileText size={15} />
              <strong>{readme?.path ?? "README"}</strong>
              {repo.readmeFetchedAt && (
                <span className="release-date">
                  {t("detail.readmeUpdated", {
                    date: formatDate(repo.readmeFetchedAt),
                  })}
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
                  {t("detail.openOnProvider", {
                    provider: providerInfo.label,
                  })}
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
                {readmeLoading
                  ? t("detail.updatingReadme")
                  : t("detail.refreshReadme")}
              </button>
            </div>
          </div>

          {readmeStatus && <p className="alert alert-info">{readmeStatus}</p>}
          {readmeError && <p className="alert alert-error">{readmeError}</p>}

          {readmeLoading && !readme ? (
            <div className="empty-state">
              <Loader2 size={28} className="spin" />
              <p>{t("detail.readmeLoading")}</p>
            </div>
          ) : repo.readmeMissing || !readme ? (
            <div className="empty-state">
              <BookOpen size={28} />
              <p>
                {repo.readmeMissing
                  ? t("detail.readmeMissingLong")
                  : t("detail.readmeUnavailable")}
              </p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleRefreshReadme()}
                disabled={readmeLoading}
              >
                <RefreshCw size={14} />
                {t("common.retry")}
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

      {/* TAB 3: Release history */}
      {activeTab === "history" && (
        <div className="tab-panel">
          {repo.cachedReleases.length === 0 ? (
            <div className="empty-state">
              <History size={28} />
              <p>
                {repo.lastCheckedAt ? (
                  t("detail.historyEmptyChecked")
                ) : (
                  <>
                    {t("detail.historyEmptyUncheckedBefore")}
                    <strong>{t("detail.checkUpdates")}</strong>
                    {t("detail.historyEmptyUncheckedAfter")}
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
                              {t("detail.badgeLatest")}
                            </span>
                          )}
                          {release.prerelease && (
                            <span className="badge badge-prerelease">
                              {t("detail.badgePrerelease")}
                            </span>
                          )}
                          {release.draft && (
                            <span className="badge badge-prerelease">
                              {t("detail.badgeDraft")}
                            </span>
                          )}
                          {isInstalled && (
                            <span className="badge badge-installed">
                              {t("detail.badgeInstalled")}
                            </span>
                          )}
                        </div>
                        <span className="release-date">
                          {t("detail.published", {
                            date: formatDate(release.publishedAt),
                          })}{" "}
                          ·{" "}
                          {release.assets.length === 1
                            ? t("detail.assetsCountOne")
                            : t("detail.assetsCountMany", {
                                count: release.assets.length,
                              })}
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
                          {t("detail.viewNotesAndDownloads")}
                        </button>
                        {isInstalled ? (
                          <span
                            className="badge badge-installed-active"
                            title={t("detail.installedBadgeTitle")}
                          >
                            <Check size={13} />
                            {t("detail.badgeInstalled")}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              onSetInstalledVersion(repo.id, release.tagName)
                            }
                          >
                            {t("detail.markInstalled")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleOpenExternal(release.htmlUrl)}
                          title={t("detail.openReleaseOnProvider", {
                            provider: providerInfo.label,
                          })}
                          aria-label={t("detail.openReleaseOnProvider", {
                            provider: providerInfo.label,
                          })}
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
