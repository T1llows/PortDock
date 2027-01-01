import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Compass,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import portdockLogo from "../assets/portdock-icon.svg";
import { useI18n } from "../i18n";
import type { SyncStatus, TrackedRepo } from "../types";
import {
  getProviderDisplayInfo,
  groupReposByPlatform,
} from "../utils/providers";

const HOME_SYNC_DISMISSED_KEY = "portdock:home-sync-dismissed";

function loadHomeSyncDismissed(): boolean {
  try {
    return window.localStorage.getItem(HOME_SYNC_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

interface HomeViewProps {
  repositories: TrackedRepo[];
  recentRepoIds: string[];
  isCheckingAll: boolean;
  syncStatus: SyncStatus | null;
  isSyncing: boolean;
  isMobile?: boolean;
  onCheckAll: () => void;
  onOpenExplore: () => void;
  onOpenAddModal: () => void;
  onOpenRepo: (id: string) => void;
  onOpenSyncSettings: () => void;
  onSyncNow: () => void;
}

function formatCompactRelativeTime(
  iso: string | null,
  justNowLabel: string,
  neverLabel: string,
): string {
  if (!iso) return neverLabel;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return neverLabel;

  const absSeconds = Math.abs(Math.round((date.getTime() - Date.now()) / 1000));
  if (absSeconds < 60) {
    return justNowLabel;
  }

  const absMinutes = Math.round(absSeconds / 60);
  if (absMinutes < 60) {
    return `${absMinutes} m`;
  }

  const absHours = Math.round(absMinutes / 60);
  if (absHours < 24) {
    return `${absHours} h`;
  }

  return `${Math.round(absHours / 24)} d`;
}

function formatRelativeTime(
  iso: string | null,
  locale: string,
  justNowLabel: string,
  neverLabel: string,
): string {
  if (!iso) return neverLabel;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return neverLabel;

  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  if (absSeconds < 60) {
    return justNowLabel;
  }

  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const absMinutes = Math.round(absSeconds / 60);
  if (absMinutes < 60) {
    return rtf.format(Math.round(diffSeconds / 60), "minute");
  }

  const absHours = Math.round(absMinutes / 60);
  if (absHours < 24) {
    return rtf.format(Math.round(diffSeconds / 3600), "hour");
  }

  return rtf.format(Math.round(diffSeconds / 86400), "day");
}

export function HomeView({
  repositories,
  recentRepoIds,
  isCheckingAll,
  syncStatus,
  isSyncing,
  isMobile = false,
  onCheckAll,
  onOpenExplore,
  onOpenAddModal,
  onOpenRepo,
  onOpenSyncSettings,
  onSyncNow,
}: HomeViewProps) {
  const { t, locale, formatDate } = useI18n();
  const [syncDismissed, setSyncDismissed] = useState<boolean>(
    loadHomeSyncDismissed,
  );
  const [avatarError, setAvatarError] = useState(false);
  const [updatesExpanded, setUpdatesExpanded] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [syncStatus?.account?.avatar_url]);

  function handleDismissSyncCard() {
    setSyncDismissed(true);
    try {
      window.localStorage.setItem(HOME_SYNC_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  const pendingUpdates = useMemo(
    () => repositories.filter((repo) => repo.hasUpdate),
    [repositories],
  );

  const platformBreakdown = useMemo(() => {
    const groups = groupReposByPlatform(repositories);
    return groups
      .map((group) => `${group.meta.label} ${group.items.length}`)
      .join(" · ");
  }, [repositories]);

  const latestCheckedAt = useMemo(() => {
    let latestIso: string | null = null;
    let latestMs = -Infinity;
    for (const repo of repositories) {
      if (!repo.lastCheckedAt) continue;
      const ms = new Date(repo.lastCheckedAt).getTime();
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms;
        latestIso = repo.lastCheckedAt;
      }
    }
    return latestIso;
  }, [repositories]);

  const recentSection = useMemo(() => {
    const byId = new Map(repositories.map((repo) => [repo.id, repo]));
    const fromHistory: TrackedRepo[] = [];
    const seen = new Set<string>();

    for (const id of recentRepoIds) {
      if (seen.has(id)) continue;
      const match = byId.get(id);
      if (match) {
        fromHistory.push(match);
        seen.add(id);
      }
      if (fromHistory.length >= 4) break;
    }

    if (fromHistory.length > 0) {
      return {
        title: t("home.recentTitle"),
        items: fromHistory,
      };
    }

    const fallback = [...repositories]
      .sort((a, b) => {
        const msA = a.lastCheckedAt ? new Date(a.lastCheckedAt).getTime() : 0;
        const msB = b.lastCheckedAt ? new Date(b.lastCheckedAt).getTime() : 0;
        return msB - msA;
      })
      .slice(0, 4);

    return {
      title: t("home.recentFallbackTitle"),
      items: fallback,
    };
  }, [repositories, recentRepoIds, t]);

  if (repositories.length === 0) {
    return (
      <section className="welcome-panel anim-rise">
        <img
          src={portdockLogo}
          alt="PortDock"
          className="welcome-logo"
          width={72}
          height={72}
        />
        <h1>{t("welcome.title")}</h1>
        <p>{t("welcome.description")}</p>
        <div className="welcome-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenAddModal}
          >
            {t("welcome.addFirstRepo")}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onOpenExplore}
          >
            <Compass size={15} aria-hidden="true" />
            {t("welcome.explore")}
          </button>
        </div>
      </section>
    );
  }

  const statusLine = isCheckingAll
    ? t("home.statusChecking")
    : pendingUpdates.length === 0
      ? t("home.statusAllUpToDate")
      : pendingUpdates.length === 1
        ? t("home.statusUpdatesOne")
        : t("home.statusUpdatesMany", { count: pendingUpdates.length });

  const relativeLastCheck = formatRelativeTime(
    latestCheckedAt,
    locale,
    t("home.kpiLastCheckJustNow"),
    t("home.kpiLastCheckNever"),
  );

  const compactLastCheck = formatCompactRelativeTime(
    latestCheckedAt,
    t("home.kpiLastCheckJustNowCompact"),
    t("home.kpiLastCheckNever"),
  );

  return (
    <section className="home-view">
      <header className="home-header">
        <div className="home-identity">
          <img
            src={portdockLogo}
            alt="PortDock"
            className="home-logo"
            width={42}
            height={42}
          />
          <div className="home-identity-text">
            <h1>PortDock</h1>
            <p
              className={`home-status-line ${
                !isCheckingAll && pendingUpdates.length > 0
                  ? "is-warning"
                  : !isCheckingAll
                    ? "is-success"
                    : ""
              }`}
            >
              {statusLine}
            </p>
          </div>
        </div>

        <div className="home-quick-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCheckAll}
            disabled={isCheckingAll}
          >
            <RefreshCw
              size={14}
              className={isCheckingAll ? "spin" : ""}
              aria-hidden="true"
            />
            {isCheckingAll
              ? t("home.actionChecking")
              : t("home.actionCheckAll")}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onOpenExplore}
          >
            <Compass size={14} aria-hidden="true" />
            {t("home.actionExplore")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenAddModal}
          >
            <Plus size={14} aria-hidden="true" />
            {t("home.actionAddRepo")}
          </button>
        </div>
      </header>

      <div className="home-kpi-grid">
        <div className="home-kpi-card">
          <span className="home-kpi-label">
            {isMobile
              ? t("home.kpiTrackedLabelCompact")
              : t("home.kpiTrackedLabel")}
          </span>
          <span className="home-kpi-value mono">{repositories.length}</span>
          {!isMobile && (
            <span className="home-kpi-sub" title={platformBreakdown}>
              {platformBreakdown}
            </span>
          )}
        </div>

        <div className="home-kpi-card">
          <span className="home-kpi-label">
            {isMobile
              ? t("home.kpiUpdatesLabelCompact")
              : t("home.kpiUpdatesLabel")}
          </span>
          {pendingUpdates.length > 0 ? (
            <>
              <span className="home-kpi-value mono is-warning">
                {pendingUpdates.length}
              </span>
              {!isMobile && (
                <span className="home-kpi-sub">
                  {t("home.kpiUpdatesPending")}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="home-kpi-value is-success">
                <CheckCircle2 size={isMobile ? 16 : 18} aria-hidden="true" />
                {isMobile ? "0" : t("home.kpiUpdatesUpToDate")}
              </span>
              {!isMobile && (
                <span className="home-kpi-sub">{t("home.kpiUpdatesNone")}</span>
              )}
            </>
          )}
        </div>

        <div className="home-kpi-card">
          <span className="home-kpi-label">
            {isMobile
              ? t("home.kpiLastCheckLabelCompact")
              : t("home.kpiLastCheckLabel")}
          </span>
          <span
            className={`home-kpi-value ${isMobile ? "mono" : "home-kpi-value-text"}`}
            title={latestCheckedAt ? formatDate(latestCheckedAt) : undefined}
          >
            {isMobile ? compactLastCheck : relativeLastCheck}
          </span>
          {!isMobile && (
            <span
              className="home-kpi-sub"
              title={latestCheckedAt ? formatDate(latestCheckedAt) : undefined}
            >
              {latestCheckedAt ? formatDate(latestCheckedAt) : "—"}
            </span>
          )}
        </div>
      </div>

      {pendingUpdates.length > 0 ? (
        <section className="home-section-card" aria-label={t("home.updatesTitle")}>
          <button
            type="button"
            className="home-section-header home-section-toggle"
            onClick={() => setUpdatesExpanded((prev) => !prev)}
            aria-expanded={updatesExpanded}
            aria-controls="home-updates-panel"
            aria-label={
              updatesExpanded
                ? t("home.updatesToggleCollapseAria", {
                    count: pendingUpdates.length,
                  })
                : t("home.updatesToggleExpandAria", {
                    count: pendingUpdates.length,
                  })
            }
          >
            <h2>{t("home.updatesTitle")}</h2>
            <span className="home-section-header-meta">
              <span className="home-section-count mono">
                {pendingUpdates.length}
              </span>
              {updatesExpanded ? (
                <ChevronDown
                  size={15}
                  className="home-section-chevron"
                  aria-hidden="true"
                />
              ) : (
                <ChevronRight
                  size={15}
                  className="home-section-chevron"
                  aria-hidden="true"
                />
              )}
            </span>
          </button>
          <div
            id="home-updates-panel"
            className={`home-section-body ${updatesExpanded ? "" : "is-collapsed"}`}
            aria-hidden={!updatesExpanded}
          >
            <div className="home-section-inner">
              <div className="home-update-list">
                {pendingUpdates.map((repo) => {
                  const providerInfo = getProviderDisplayInfo(repo);
                  const providerVariantClass =
                    providerInfo.variant !== "default"
                      ? `provider-${providerInfo.variant}`
                      : "";
                  const currentLabel =
                    repo.installedVersion ?? t("sidebar.uninstalled");
                  const latestLabel = repo.latestVersion ?? "—";

                  return (
                    <button
                      key={repo.id}
                      type="button"
                      className="home-update-row"
                      onClick={() => onOpenRepo(repo.id)}
                      tabIndex={updatesExpanded ? undefined : -1}
                      aria-label={t("home.updatesOpenAria", {
                        alias: repo.alias,
                      })}
                    >
                      <div className="home-update-main">
                        <span className="home-update-alias" title={repo.alias}>
                          {repo.alias}
                        </span>
                        <span
                          className={`badge badge-provider ${providerVariantClass}`}
                          title={repo.baseUrl}
                        >
                          {providerInfo.label}
                        </span>
                      </div>
                      <div className="home-update-versions">
                        <span
                          className="home-version-text mono"
                          title={currentLabel}
                        >
                          {currentLabel}
                        </span>
                        <span className="version-arrow" aria-hidden="true">
                          →
                        </span>
                        <span
                          className="home-version-text mono is-latest"
                          title={latestLabel}
                        >
                          {latestLabel}
                        </span>
                        <ArrowRight
                          size={14}
                          className="home-update-arrow"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section className="home-all-clear">
          <div className="home-all-clear-icon" aria-hidden="true">
            <CheckCircle2 size={24} />
          </div>
          <h2>{t("home.allUpToDateTitle")}</h2>
          <p>{t("home.allUpToDateDesc")}</p>
        </section>
      )}

      {recentSection.items.length > 0 && (
        <section className="home-recent-section">
          <h2 className="home-recent-title">{recentSection.title}</h2>
          <div className="home-recent-grid">
            {recentSection.items.map((repo) => {
              const providerInfo = getProviderDisplayInfo(repo);
              const providerVariantClass =
                providerInfo.variant !== "default"
                  ? `provider-${providerInfo.variant}`
                  : "";
              const versionLabel =
                repo.installedVersion ?? repo.latestVersion ?? "—";

              return (
                <button
                  key={repo.id}
                  type="button"
                  className="home-recent-card"
                  onClick={() => onOpenRepo(repo.id)}
                  aria-label={t("home.recentOpenAria", { alias: repo.alias })}
                >
                  <div className="home-recent-top">
                    <span className="home-recent-alias" title={repo.alias}>
                      {repo.alias}
                    </span>
                    {repo.hasUpdate ? (
                      <span
                        className="update-dot"
                        title={t("sidebar.updatePending")}
                        aria-label={t("sidebar.updatePending")}
                      />
                    ) : (
                      repo.latestVersion && (
                        <span
                          className="status-dot"
                          title={t("sidebar.upToDate")}
                          aria-label={t("sidebar.upToDate")}
                        />
                      )
                    )}
                  </div>
                  <div className="home-recent-meta">
                    <span
                      className={`home-recent-provider ${providerVariantClass}`}
                      title={repo.baseUrl}
                    >
                      {providerInfo.label}
                    </span>
                    <span
                      className="home-recent-version mono"
                      title={versionLabel}
                    >
                      {versionLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {syncStatus?.connected && syncStatus.account ? (
        <section
          className="home-sync-strip"
          aria-label={t("sync.title")}
        >
          <button
            type="button"
            className="home-sync-strip-identity"
            onClick={onOpenSyncSettings}
            aria-label={t("home.syncOpenSettingsAria")}
          >
            {syncStatus.account.avatar_url && !avatarError ? (
              <img
                src={syncStatus.account.avatar_url}
                alt=""
                width={20}
                height={20}
                className="home-sync-avatar"
                onError={() => setAvatarError(true)}
              />
            ) : (
              <Cloud size={15} className="home-sync-icon" aria-hidden="true" />
            )}
            <span className="home-sync-handle mono">
              @{syncStatus.account.login}
            </span>
            <span className="home-sync-sep" aria-hidden="true">
              ·
            </span>
            <span
              className="home-sync-time"
              title={
                syncStatus.last_synced_at
                  ? formatDate(syncStatus.last_synced_at)
                  : undefined
              }
            >
              {syncStatus.last_synced_at
                ? t("home.syncLastSynced", {
                    time: formatRelativeTime(
                      syncStatus.last_synced_at,
                      locale,
                      t("home.kpiLastCheckJustNow"),
                      t("sync.neverSynced"),
                    ),
                  })
                : t("sync.neverSynced")}
            </span>
          </button>

          <button
            type="button"
            className="btn btn-ghost btn-sm home-sync-quick-btn"
            onClick={onSyncNow}
            disabled={isSyncing}
            aria-label={
              isSyncing ? t("home.syncQuickBusy") : t("home.syncQuickBtn")
            }
          >
            <RefreshCw
              size={14}
              className={isSyncing ? "spin" : ""}
              aria-hidden="true"
            />
            <span>
              {isSyncing ? t("home.syncQuickBusy") : t("home.syncQuickBtn")}
            </span>
          </button>
        </section>
      ) : (
        !syncDismissed && (
          <section className="home-sync-card" aria-label={t("home.syncTitle")}>
            <div className="home-sync-card-main">
              <span className="home-sync-card-icon" aria-hidden="true">
                <Cloud size={16} />
              </span>
              <div className="home-sync-card-text">
                <div className="home-sync-card-title-row">
                  <strong>{t("home.syncTitle")}</strong>
                  <span className="sync-optional-badge">
                    {t("sync.optionalBadge")}
                  </span>
                </div>
                <p>{t("home.syncSubtitle")}</p>
              </div>
            </div>

            <div className="home-sync-card-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onOpenSyncSettings}
              >
                {t("home.syncConnectBtn")}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon home-sync-dismiss-btn"
                onClick={handleDismissSyncCard}
                title={t("home.syncDismissAria")}
                aria-label={t("home.syncDismissAria")}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </section>
        )
      )}
    </section>
  );
}
