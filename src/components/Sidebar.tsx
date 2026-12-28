import type { CSSProperties } from "react";
import { Plus, RefreshCw, Search, Settings } from "lucide-react";
import portdockLogo from "../assets/portdock-icon.svg";
import { useI18n } from "../i18n";
import type { TrackedRepo } from "../types";
import { getProviderDisplayInfo } from "../utils/providers";

interface SidebarProps {
  repositories: TrackedRepo[];
  selectedId: string | null;
  searchQuery: string;
  showSettings: boolean;
  isCheckingAll: boolean;
  onSearchChange: (value: string) => void;
  onSelectRepo: (id: string) => void;
  onOpenAddModal: () => void;
  onOpenSettings: () => void;
  onCheckAll: () => void;
}

export function Sidebar({
  repositories,
  selectedId,
  searchQuery,
  showSettings,
  isCheckingAll,
  onSearchChange,
  onSelectRepo,
  onOpenAddModal,
  onOpenSettings,
  onCheckAll,
}: SidebarProps) {
  const { t } = useI18n();
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = repositories.filter((repo) => {
    if (!normalizedQuery) return true;
    return (
      repo.alias.toLowerCase().includes(normalizedQuery) ||
      `${repo.owner}/${repo.repo}`.toLowerCase().includes(normalizedQuery) ||
      repo.provider.toLowerCase().includes(normalizedQuery) ||
      repo.baseUrl.toLowerCase().includes(normalizedQuery)
    );
  });

  const pendingCount = repositories.filter((r) => r.hasUpdate).length;

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <div className="brand">
          <img
            src={portdockLogo}
            alt="PortDock"
            className="brand-logo"
            width={28}
            height={28}
          />
          <div className="brand-text">
            <span className="brand-title">PortDock</span>
          </div>
        </div>
        {pendingCount > 0 && (
          <span
            className="pending-pill"
            title={
              pendingCount === 1
                ? t("sidebar.pendingUpdatesOne")
                : t("sidebar.pendingUpdatesMany", { count: pendingCount })
            }
          >
            {pendingCount}
          </span>
        )}
      </div>

      <div className="sidebar-controls">
        <div className="search-box">
          <Search size={14} className="search-icon" />
          <input
            type="text"
            placeholder={t("sidebar.searchPlaceholder")}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={t("sidebar.searchAria")}
          />
        </div>

        <div className="sidebar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-full"
            onClick={onOpenAddModal}
          >
            <Plus size={15} />
            {t("sidebar.addRepo")}
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onCheckAll}
            disabled={isCheckingAll || repositories.length === 0}
            title={t("sidebar.checkAllTitle")}
            aria-label={t("sidebar.checkAllTitle")}
          >
            <RefreshCw size={15} className={isCheckingAll ? "spin" : ""} />
          </button>
        </div>
      </div>

      <nav className="repo-list" aria-label={t("sidebar.reposAria")}>
        {filtered.length === 0 ? (
          <p className="empty-list">
            {repositories.length === 0
              ? t("sidebar.emptyNoRepos")
              : t("sidebar.emptyNoMatches")}
          </p>
        ) : (
          filtered.map((repo, index) => {
            const isSelected = !showSettings && repo.id === selectedId;
            const providerInfo = getProviderDisplayInfo(repo);
            return (
              <button
                key={repo.id}
                type="button"
                className={`repo-item ${isSelected ? "active" : ""}`}
                onClick={() => onSelectRepo(repo.id)}
                style={{ "--i": Math.min(index, 12) } as CSSProperties}
                aria-current={isSelected ? "true" : undefined}
              >
                <div className="repo-item-top">
                  <span className="repo-alias">{repo.alias}</span>
                  <span
                    className={`repo-provider-meta ${providerInfo.variant !== "default" ? `provider-${providerInfo.variant}` : ""}`}
                    title={repo.baseUrl}
                  >
                    {providerInfo.fullLabel}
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
                <span className="repo-slug">
                  {repo.owner}/{repo.repo}
                </span>
                <div className="repo-meta">
                  <span
                    className={`version-tag ${repo.installedVersion ? "" : "uninstalled"}`}
                    title={repo.installedVersion ?? t("sidebar.uninstalled")}
                  >
                    {repo.installedVersion ?? t("sidebar.uninstalled")}
                  </span>
                  <span className="version-arrow">→</span>
                  <span
                    className="version-tag latest"
                    title={repo.latestVersion ?? undefined}
                  >
                    {repo.latestVersion ?? "—"}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`btn btn-ghost btn-full ${showSettings ? "active" : ""}`}
          onClick={onOpenSettings}
        >
          <Settings size={15} />
          {t("sidebar.settings")}
        </button>
      </div>
    </aside>
  );
}
