import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  GitCompareArrows,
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
  formatGameVersionsPill,
  formatLoaderLabel,
  getDirectoryUrl,
  getHtmlRepoRootUrl,
  getProviderDisplayInfo,
  getRawRepoRootUrl,
  getReleaseMarkdownUrls,
  getRepoWebUrl,
  isMinecraftProvider,
  releaseMatchesModFilters,
} from "../utils/providers";
import { AssetRow, type AssetScanState } from "./AssetRow";
import { MarkdownViewer } from "./MarkdownViewer";
import { ReleaseCompareModal } from "./ReleaseCompareModal";

type DetailTab = "release" | "readme" | "history";

interface RepoDetailProps {
  repo: TrackedRepo;
  isChecking: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  activeDownload: DownloadProgressEvent | null;
  isMobile?: boolean;
  isAndroid?: boolean;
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
  completedModpack?: {
    filePath: string;
    assetName: string;
    releaseTag: string;
  } | null;
  onDismissModpackBanner?: () => void;
  onOpenDownloadedFile?: (path: string) => void;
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

function isApkAsset(name: string): boolean {
  return name.trim().toLowerCase().endsWith(".apk");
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
  isMobile = false,
  isAndroid = false,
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
  completedModpack = null,
  onDismissModpackBanner,
  onOpenDownloadedFile,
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
  const [filterUpdating, setFilterUpdating] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);

  // Reset tab and transient states when switching to another repository.
  useEffect(() => {
    setActiveTab("release");
    setSelectedReleaseId(null);
    setReadmeError(null);
    setReadmeStatus(null);
    setScanByAsset({});
    setCompareOpen(false);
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

  const isMc = isMinecraftProvider(repo.provider);
  const isModpack =
    repo.projectType?.toLowerCase() === "modpack" ||
    Boolean(repo.installedFileName?.toLowerCase().endsWith(".mrpack")) ||
    Boolean(completedModpack?.filePath?.toLowerCase().endsWith(".mrpack")) ||
    Boolean(activeDownload?.savedFilePath?.toLowerCase().endsWith(".mrpack"));

  const isMinecraftNonExecutable =
    !isModpack &&
    (isMc ||
      Boolean(repo.installedFileName?.toLowerCase().endsWith(".jar")) ||
      repo.projectType === "mod" ||
      repo.projectType === "shader" ||
      repo.projectType === "resourcepack" ||
      repo.projectType === "plugin" ||
      repo.projectType === "datapack");

  const modpackFilePath = useMemo(() => {
    if (!isModpack) return null;
    if (completedModpack?.filePath) return completedModpack.filePath;
    if (
      activeDownload?.stage === "completed" &&
      activeDownload.savedFilePath &&
      (activeDownload.savedFilePath.toLowerCase().endsWith(".mrpack") ||
        activeDownload.savedFilePath.toLowerCase().endsWith(".zip"))
    ) {
      return activeDownload.savedFilePath;
    }
    if (
      repo.installPath &&
      repo.installedFileName &&
      (repo.installedFileName.toLowerCase().endsWith(".mrpack") ||
        repo.installedFileName.toLowerCase().endsWith(".zip"))
    ) {
      const sep = repo.installPath.includes("\\") ? "\\" : "/";
      const base = repo.installPath.replace(/[\\/]+$/, "");
      return `${base}${sep}${repo.installedFileName}`;
    }
    return null;
  }, [
    isModpack,
    completedModpack,
    activeDownload,
    repo.installPath,
    repo.installedFileName,
  ]);

  const modpackFileName = useMemo(() => {
    if (!modpackFilePath) return null;
    if (completedModpack?.assetName) return completedModpack.assetName;
    const parts = modpackFilePath.split(/[\\/]/);
    return parts[parts.length - 1] || modpackFilePath;
  }, [modpackFilePath, completedModpack]);

  const showLaunchButton = !isModpack && !isMinecraftNonExecutable;
  const prioritizeApk = Boolean(isAndroid || isMobile);
  const prefLoader = repo.preferredLoader ?? "";
  const prefVersion = repo.preferredGameVersion ?? "";
  const includePrereleases = Boolean(repo.includePrereleases);
  const hasActiveModFilters = Boolean(
    prefLoader || prefVersion || includePrereleases,
  );

  const availableLoaders = useMemo(() => {
    const set = new Set<string>();
    for (const rel of repo.cachedReleases) {
      for (const l of rel.loaders ?? []) {
        if (l.trim()) set.add(l.trim().toLowerCase());
      }
    }
    if (prefLoader.trim()) set.add(prefLoader.trim().toLowerCase());
    return Array.from(set).sort();
  }, [repo.cachedReleases, prefLoader]);

  const availableGameVersions = useMemo(() => {
    const set = new Set<string>();
    for (const rel of repo.cachedReleases) {
      for (const v of rel.gameVersions ?? []) {
        if (v.trim()) set.add(v.trim());
      }
    }
    if (prefVersion.trim()) set.add(prefVersion.trim());
    return Array.from(set).sort((a, b) => {
      const pa = a.split(".").map((n) => parseInt(n, 10));
      const pb = b.split(".").map((n) => parseInt(n, 10));
      const len = Math.max(pa.length, pb.length);
      for (let i = 0; i < len; i++) {
        const na = Number.isFinite(pa[i]) ? pa[i] : -1;
        const nb = Number.isFinite(pb[i]) ? pb[i] : -1;
        if (na !== nb) return nb - na;
      }
      return b.localeCompare(a);
    });
  }, [repo.cachedReleases, prefVersion]);

  const visibleReleases = useMemo(() => {
    if (!isMc) return repo.cachedReleases;
    if (!prefLoader && !prefVersion && includePrereleases) {
      return repo.cachedReleases;
    }
    return repo.cachedReleases.filter((r) =>
      releaseMatchesModFilters(
        r,
        prefLoader || null,
        prefVersion || null,
        includePrereleases,
      ),
    );
  }, [isMc, repo.cachedReleases, prefLoader, prefVersion, includePrereleases]);

  const filterKey = `${prefLoader}|${prefVersion}|${includePrereleases ? "1" : "0"}`;

  async function handleQuickFilterChange(
    nextLoader: string,
    nextVersion: string,
    nextIncludePrereleases: boolean,
  ) {
    setFilterUpdating(true);
    try {
      const updated = await api.setRepoModFilters(
        repo.id,
        nextLoader || null,
        nextVersion || null,
        nextIncludePrereleases,
      );
      onRepoUpdated(updated);
      setSelectedReleaseId(null);
    } catch {
      // Keep previous filters on transient failure.
    } finally {
      setFilterUpdating(false);
    }
  }

  function renderReleaseMetaPills(release: ReleaseInfo) {
    const channelLower = release.channel?.toLowerCase();
    const mcPill = formatGameVersionsPill(release.gameVersions);
    const loaders = release.loaders ?? [];

    return (
      <>
        {channelLower === "beta" && (
          <span className="badge badge-beta">{t("detail.badgeBeta")}</span>
        )}
        {channelLower === "alpha" && (
          <span className="badge badge-alpha">{t("detail.badgeAlpha")}</span>
        )}
        {!channelLower && release.prerelease && (
          <span className="badge badge-prerelease">
            {t("detail.badgePrerelease")}
          </span>
        )}
        {release.draft && (
          <span className="badge badge-prerelease">
            {t("detail.badgeDraft")}
          </span>
        )}
        {mcPill && (
          <span className="mod-pill mod-pill-mc" title={mcPill.full}>
            {mcPill.short}
          </span>
        )}
        {loaders.map((loader) => (
          <span key={loader} className="mod-pill mod-pill-loader">
            {formatLoaderLabel(loader)}
          </span>
        ))}
      </>
    );
  }

  const defaultRelease = findDefaultRelease(visibleReleases);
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
  const canCompare = repo.cachedReleases.length >= 2;
  const orderedAssets = useMemo(() => {
    if (!activeRelease) return [];
    if (!prioritizeApk) return activeRelease.assets;
    return [...activeRelease.assets].sort((a, b) => {
      const aApk = isApkAsset(a.name) ? 0 : 1;
      const bApk = isApkAsset(b.name) ? 0 : 1;
      return aApk - bApk;
    });
  }, [activeRelease, prioritizeApk]);

  return (
    <section className="detail-panel anim-switch-port">
      <header className="detail-header">
        <div>
          <div className="detail-title-row">
            <h1>{repo.alias}</h1>
            <span
              className={`badge badge-provider ${providerInfo.variant !== "default" ? `badge-provider-${providerInfo.variant}` : ""}`}
              title={repo.baseUrl}
            >
              {providerInfo.fullLabel}
            </span>
            {repo.hasUpdate && (
              <span className="badge badge-update">{t("detail.newUpdate")}</span>
            )}
            {repo.hasUpdate && repo.installedVersion && canCompare && (
              <button
                type="button"
                className="btn-compare-inline"
                onClick={() => setCompareOpen(true)}
                title={t("compare.viewChangesTitle")}
              >
                <GitCompareArrows size={13} aria-hidden="true" />
                {t("compare.viewChanges")}
              </button>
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

          {!isMobile && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onOpenFolder(repo.id)}
              title={repo.installPath ?? t("detail.openFolderDefaultTitle")}
            >
              <FolderOpen size={15} />
              {t("detail.openFolder")}
            </button>
          )}

          {isModpack ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!modpackFilePath || !onOpenDownloadedFile}
              onClick={() => {
                if (modpackFilePath && onOpenDownloadedFile) {
                  onOpenDownloadedFile(modpackFilePath);
                }
              }}
              title={
                modpackFilePath && modpackFileName
                  ? t("detail.openModpackTitle", { asset: modpackFileName })
                  : t("detail.openModpackDisabledTitle")
              }
            >
              <ExternalLink size={15} />
              {t("detail.openModpack")}
            </button>
          ) : (
            showLaunchButton && !isMobile && (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onLaunchPort(repo)}
                  title={
                    repo.executablePath
                      ? t("detail.launchExecTitle", {
                          path: repo.executablePath,
                        })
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
              </>
            )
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
                    title={t(
                      activeDownload.checksum.algorithm === "sha512"
                        ? "asset.sha512VerifiedTitle"
                        : "asset.shaVerifiedTitle",
                      {
                        hash: `${activeDownload.checksum.sha256.slice(0, 12)}…`,
                      },
                    )}
                  >
                    <ShieldCheck size={12} aria-hidden="true" />
                    {activeDownload.checksum.algorithm === "sha512"
                      ? t("asset.sha512Verified")
                      : t("asset.shaVerified")}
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
            {!isDownloadComplete ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onCancelDownload(activeDownload.downloadId)}
              >
                <X size={14} />
                {t("common.cancel")}
              </button>
            ) : (
              activeDownload.savedFilePath
                ?.toLowerCase()
                .endsWith(".mrpack") &&
              onOpenDownloadedFile && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm btn-external-only"
                  onClick={() =>
                    onOpenDownloadedFile(activeDownload.savedFilePath!)
                  }
                >
                  <ExternalLink size={14} />
                  {t("detail.openWithLauncher")}
                </button>
              )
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
                  ? t("detail.verifyingChecksum")
                  : activeDownload.message ?? ""}
            </span>
          </div>
        </div>
      )}

      {completedModpack && onOpenDownloadedFile && (
        <div className="modpack-ready-banner" role="status">
          <div className="modpack-ready-info">
            <CheckCircle2 size={16} aria-hidden="true" />
            <div className="modpack-ready-text">
              <strong>{t("detail.modpackReadyTitle")}</strong>
              <span className="field-hint">
                {t("detail.modpackReadyDesc", {
                  asset: completedModpack.assetName,
                })}
              </span>
            </div>
          </div>
          <div className="modpack-ready-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm btn-external-only"
              onClick={() => onOpenDownloadedFile(completedModpack.filePath)}
            >
              <ExternalLink size={14} aria-hidden="true" />
              {t("detail.openWithLauncher")}
            </button>
            {!isMobile && (
              <button
                type="button"
                className="btn btn-secondary btn-sm btn-external-only"
                onClick={() => onOpenFolder(repo.id)}
              >
                <FolderOpen size={14} aria-hidden="true" />
                {t("detail.openFolder")}
              </button>
            )}
            {onDismissModpackBanner && (
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                onClick={onDismissModpackBanner}
                aria-label={t("asset.dismissAria")}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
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

      {/* Quick filter bar for Minecraft projects */}
      {isMc &&
        (activeTab === "release" || activeTab === "history") &&
        repo.cachedReleases.length > 0 && (
          <div
            className="mc-filter-bar"
            role="group"
            aria-label={t("detail.modFilterBarAria")}
          >
            <div className="mc-filter-controls">
              <SlidersHorizontal
                size={13}
                className="mc-filter-icon"
                aria-hidden="true"
              />
              <select
                className="mc-filter-select"
                value={prefLoader}
                disabled={filterUpdating}
                aria-label={t("detail.modFilterLoaderAria")}
                onChange={(e) =>
                  void handleQuickFilterChange(
                    e.target.value,
                    prefVersion,
                    includePrereleases,
                  )
                }
              >
                <option value="">{t("detail.modFilterAllLoaders")}</option>
                {availableLoaders.map((loader) => (
                  <option key={loader} value={loader}>
                    {formatLoaderLabel(loader)}
                  </option>
                ))}
              </select>

              <select
                className="mc-filter-select"
                value={prefVersion}
                disabled={filterUpdating}
                aria-label={t("detail.modFilterVersionAria")}
                onChange={(e) =>
                  void handleQuickFilterChange(
                    prefLoader,
                    e.target.value,
                    includePrereleases,
                  )
                }
              >
                <option value="">{t("detail.modFilterAllVersions")}</option>
                {availableGameVersions.map((ver) => (
                  <option key={ver} value={ver}>
                    MC {ver}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`mc-filter-toggle ${includePrereleases ? "is-active" : ""}`}
                disabled={filterUpdating}
                aria-pressed={includePrereleases}
                onClick={() =>
                  void handleQuickFilterChange(
                    prefLoader,
                    prefVersion,
                    !includePrereleases,
                  )
                }
              >
                {t("detail.modFilterIncludeBeta")}
              </button>

              {hasActiveModFilters && (
                <button
                  type="button"
                  className="mc-filter-clear"
                  disabled={filterUpdating}
                  onClick={() => void handleQuickFilterChange("", "", false)}
                >
                  <X size={12} aria-hidden="true" />
                  {t("detail.modFilterClear")}
                </button>
              )}
            </div>

            <span className="mc-filter-count mono">
              {t("detail.modFilterCount", {
                shown: visibleReleases.length,
                total: repo.cachedReleases.length,
              })}
            </span>
          </div>
        )}

      {/* TAB 1: Current or selected release and downloads */}
      {activeTab === "release" && (
        <div
          key={`release-${filterKey}`}
          className={`tab-panel ${isMc ? "anim-filter-update" : ""}`}
        >
          {!activeRelease ? (
            <div className="empty-state">
              <Package size={28} />
              <p>
                {isMc && repo.cachedReleases.length > 0 ? (
                  t("detail.modFilterNoMatches")
                ) : repo.lastCheckedAt ? (
                  t("detail.noPublishedReleases")
                ) : (
                  <>
                    {t("detail.noCachedReleasesBefore")}
                    <strong>{t("detail.checkUpdates")}</strong>
                    {t("detail.noCachedReleasesAfter")}
                  </>
                )}
              </p>
              {isMc && hasActiveModFilters && repo.cachedReleases.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleQuickFilterChange("", "", false)}
                >
                  <X size={13} aria-hidden="true" />
                  {t("detail.modFilterClear")}
                </button>
              )}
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
                    {renderReleaseMetaPills(activeRelease)}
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
                    {orderedAssets.map((asset) => (
                      <AssetRow
                        key={asset.id}
                        asset={asset}
                        providerLabel={providerInfo.label}
                        isDownloading={isDownloading}
                        hasVirusTotalApiKey={hasVirusTotalApiKey}
                        scanState={
                          scanByAsset[asset.downloadUrl] ?? { kind: "idle" }
                        }
                        checksum={checksumByAsset[asset.downloadUrl] ?? null}
                        isApk={isApkAsset(asset.name)}
                        highlightApk={prioritizeApk}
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
        <div
          key={`history-${filterKey}`}
          className={`tab-panel ${isMc ? "anim-filter-update" : ""}`}
        >
          {visibleReleases.length === 0 ? (
            <div className="empty-state">
              <History size={28} />
              <p>
                {isMc && repo.cachedReleases.length > 0 ? (
                  t("detail.modFilterNoMatches")
                ) : repo.lastCheckedAt ? (
                  t("detail.historyEmptyChecked")
                ) : (
                  <>
                    {t("detail.historyEmptyUncheckedBefore")}
                    <strong>{t("detail.checkUpdates")}</strong>
                    {t("detail.historyEmptyUncheckedAfter")}
                  </>
                )}
              </p>
              {isMc && hasActiveModFilters && repo.cachedReleases.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleQuickFilterChange("", "", false)}
                >
                  <X size={13} aria-hidden="true" />
                  {t("detail.modFilterClear")}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="history-toolbar">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!canCompare}
                  onClick={() => setCompareOpen(true)}
                  title={!canCompare ? t("compare.compareNeedTwo") : undefined}
                >
                  <GitCompareArrows size={14} aria-hidden="true" />
                  {t("compare.compareVersions")}
                </button>
              </div>
              <div className="releases-list">
              {visibleReleases.map((release) => {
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
                          {renderReleaseMetaPills(release)}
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
            </>
          )}
        </div>
      )}

      {compareOpen && canCompare && (
        <ReleaseCompareModal
          repo={repo}
          releases={repo.cachedReleases}
          onClose={() => setCompareOpen(false)}
        />
      )}
    </section>
  );
}
