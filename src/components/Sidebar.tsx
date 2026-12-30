import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  ChevronRight,
  Compass,
  Home,
  List,
  ListTree,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from "lucide-react";
import { useI18n } from "../i18n";
import type { TrackedRepo } from "../types";
import {
  SIDEBAR_PLATFORM_ORDER,
  getProviderDisplayInfo,
  groupReposByPlatform,
  type SidebarPlatformGroupId,
} from "../utils/providers";

const GROUPED_STORAGE_KEY = "portdock:sidebar-grouped";
const COLLAPSED_GROUPS_STORAGE_KEY = "portdock:sidebar-collapsed-groups";
const VALID_GROUP_IDS = new Set<string>(SIDEBAR_PLATFORM_ORDER);

function loadIsGrouped(): boolean {
  try {
    const raw = window.localStorage.getItem(GROUPED_STORAGE_KEY);
    if (raw === "false") return false;
    return true;
  } catch {
    return true;
  }
}

function loadCollapsedGroups(): Set<SidebarPlatformGroupId> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const result = new Set<SidebarPlatformGroupId>();
    for (const item of parsed) {
      if (typeof item === "string" && VALID_GROUP_IDS.has(item)) {
        result.add(item as SidebarPlatformGroupId);
      }
    }
    return result;
  } catch {
    return new Set();
  }
}

interface SidebarProps {
  repositories: TrackedRepo[];
  selectedId: string | null;
  searchQuery: string;
  isHome: boolean;
  showExplore: boolean;
  showSettings: boolean;
  isCheckingAll: boolean;
  onSearchChange: (value: string) => void;
  onOpenHome: () => void;
  onSelectRepo: (id: string) => void;
  onOpenExplore: () => void;
  onOpenAddModal: () => void;
  onOpenSettings: () => void;
  onCheckAll: () => void;
}

export function Sidebar({
  repositories,
  selectedId,
  searchQuery,
  isHome,
  showExplore,
  showSettings,
  isCheckingAll,
  onSearchChange,
  onOpenHome,
  onSelectRepo,
  onOpenExplore,
  onOpenAddModal,
  onOpenSettings,
  onCheckAll,
}: SidebarProps) {
  const { t } = useI18n();
  const [isGrouped, setIsGrouped] = useState<boolean>(loadIsGrouped);
  const [collapsedGroups, setCollapsedGroups] = useState<
    Set<SidebarPlatformGroupId>
  >(loadCollapsedGroups);

  useEffect(() => {
    try {
      window.localStorage.setItem(GROUPED_STORAGE_KEY, String(isGrouped));
    } catch {
      // Ignore storage errors
    }
  }, [isGrouped]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        COLLAPSED_GROUPS_STORAGE_KEY,
        JSON.stringify(Array.from(collapsedGroups)),
      );
    } catch {
      // Ignore storage errors
    }
  }, [collapsedGroups]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const filtered = useMemo(
    () =>
      repositories.filter((repo) => {
        if (!normalizedQuery) return true;
        return (
          repo.alias.toLowerCase().includes(normalizedQuery) ||
          `${repo.owner}/${repo.repo}`.toLowerCase().includes(normalizedQuery) ||
          repo.provider.toLowerCase().includes(normalizedQuery) ||
          repo.baseUrl.toLowerCase().includes(normalizedQuery)
        );
      }),
    [repositories, normalizedQuery],
  );

  const grouped = useMemo(() => groupReposByPlatform(filtered), [filtered]);
  const pendingCount = repositories.filter((r) => r.hasUpdate).length;

  const toggleGroup = (groupId: SidebarPlatformGroupId) => {
    if (isSearching) return;
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  const renderRepoItem = (
    repo: TrackedRepo,
    index: number,
    inGroup: boolean,
    isFocusable: boolean,
  ) => {
    const isSelected = !showSettings && !showExplore && repo.id === selectedId;
    const providerInfo = getProviderDisplayInfo(repo);
    const showProviderMeta = !inGroup || providerInfo.isCustomHost;
    const providerLabel = inGroup ? providerInfo.host : providerInfo.fullLabel;
    const providerVariantClass =
      !inGroup && providerInfo.variant !== "default"
        ? `provider-${providerInfo.variant}`
        : "";

    return (
      <button
        key={repo.id}
        type="button"
        className={`repo-item ${isSelected ? "active" : ""}`}
        onClick={() => onSelectRepo(repo.id)}
        style={{ "--i": Math.min(index, 12) } as CSSProperties}
        aria-current={isSelected ? "true" : undefined}
        tabIndex={isFocusable ? undefined : -1}
      >
        <div className="repo-item-top">
          <span className="repo-alias">{repo.alias}</span>
          {showProviderMeta && (
            <span
              className={`repo-provider-meta ${providerVariantClass}`}
              title={repo.baseUrl}
            >
              {providerLabel}
            </span>
          )}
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
  };

  const toggleTooltip = isGrouped
    ? t("sidebar.viewSwitchToFlat")
    : t("sidebar.viewSwitchToGrouped");

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <button
          type="button"
          className={`sidebar-home-btn ${isHome ? "active" : ""}`}
          onClick={onOpenHome}
          title={t("sidebar.homeTitle")}
          aria-label={t("sidebar.homeAria")}
          aria-current={isHome ? "page" : undefined}
        >
          <Home size={14} aria-hidden="true" />
          <span>{t("titlebar.home")}</span>
        </button>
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
        <div className="sidebar-search-row">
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
          <button
            type="button"
            className={`btn btn-icon sidebar-group-toggle ${isGrouped ? "active" : ""}`}
            onClick={() => setIsGrouped((prev) => !prev)}
            title={toggleTooltip}
            aria-label={t("sidebar.viewToggleAria")}
            aria-pressed={isGrouped}
          >
            {isGrouped ? <ListTree size={14} /> : <List size={14} />}
          </button>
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

        <button
          type="button"
          className={`btn btn-ghost btn-full sidebar-explore-btn ${showExplore && !showSettings ? "active" : ""}`}
          onClick={onOpenExplore}
          aria-current={showExplore && !showSettings ? "page" : undefined}
        >
          <Compass size={15} aria-hidden="true" />
          {t("sidebar.explore")}
        </button>
      </div>

      <nav className="repo-list" aria-label={t("sidebar.reposAria")}>
        {filtered.length === 0 ? (
          <p className="empty-list">
            {repositories.length === 0
              ? t("sidebar.emptyNoRepos")
              : t("sidebar.emptyNoMatches")}
          </p>
        ) : isGrouped ? (
          <div className="repo-groups">
            {grouped.map((group) => {
              const isExpanded =
                isSearching || !collapsedGroups.has(group.meta.id);
              const regionId = `sidebar-group-${group.meta.id}`;
              const variantClass =
                group.meta.variant !== "default"
                  ? `provider-${group.meta.variant}`
                  : "";
              const countAria =
                group.items.length === 1
                  ? t("sidebar.groupCountAriaOne", {
                      platform: group.meta.label,
                    })
                  : t("sidebar.groupCountAriaMany", {
                      count: group.items.length,
                      platform: group.meta.label,
                    });
              const updateTooltip =
                group.updateCount === 1
                  ? t("sidebar.groupHasUpdatesOne", {
                      platform: group.meta.label,
                    })
                  : t("sidebar.groupHasUpdatesMany", {
                      count: group.updateCount,
                      platform: group.meta.label,
                    });

              return (
                <section key={group.meta.id} className="repo-group">
                  <button
                    type="button"
                    className={`repo-group-header ${isSearching ? "is-searching" : ""}`}
                    onClick={() => toggleGroup(group.meta.id)}
                    aria-expanded={isExpanded}
                    aria-controls={regionId}
                  >
                    <ChevronRight
                      size={13}
                      className="repo-group-chevron"
                      aria-hidden="true"
                    />
                    <span className={`repo-group-name ${variantClass}`}>
                      {group.meta.label}
                    </span>
                    {!isExpanded && group.updateCount > 0 && (
                      <span
                        className="update-dot repo-group-update-dot"
                        title={updateTooltip}
                        aria-label={updateTooltip}
                      />
                    )}
                    <span className="repo-group-count" aria-label={countAria}>
                      {group.items.length}
                    </span>
                  </button>
                  <div
                    id={regionId}
                    className={`repo-group-body ${isExpanded ? "" : "is-collapsed"}`}
                    aria-hidden={!isExpanded}
                  >
                    <div className="repo-group-inner">
                      {group.items.map((repo, index) =>
                        renderRepoItem(repo, index, true, isExpanded),
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          filtered.map((repo, index) => renderRepoItem(repo, index, false, true))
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
