import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  Compass,
  GripVertical,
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
  getSidebarPlatformGroupId,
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

interface DragSession {
  repoId: string;
  groupId: SidebarPlatformGroupId | null;
  startX: number;
  startY: number;
  active: boolean;
}

interface DragState {
  draggedId: string;
  groupId: SidebarPlatformGroupId | null;
  overId: string | null;
  position: "before" | "after" | null;
}

const DRAG_THRESHOLD_PX = 5;
const AUTOSCROLL_EDGE_PX = 28;
const AUTOSCROLL_STEP_PX = 6;

function moveItemBeforeOrAfter<T extends { id: string }>(
  items: T[],
  draggedId: string,
  targetId: string,
  position: "before" | "after",
): T[] {
  const fromIdx = items.findIndex((item) => item.id === draggedId);
  const toIdx = items.findIndex((item) => item.id === targetId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return items;

  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  const insertAt =
    position === "before"
      ? fromIdx < toIdx
        ? toIdx - 1
        : toIdx
      : fromIdx < toIdx
        ? toIdx
        : toIdx + 1;
  next.splice(insertAt, 0, moved);
  return next;
}

interface SidebarProps {
  repositories: TrackedRepo[];
  selectedId: string | null;
  searchQuery: string;
  isHome: boolean;
  showExplore: boolean;
  showSettings: boolean;
  isCheckingAll: boolean;
  syncConnected?: boolean;
  isSyncing?: boolean;
  isMobileView?: boolean;
  onSearchChange: (value: string) => void;
  onOpenHome: () => void;
  onSelectRepo: (id: string) => void;
  onReorderRepos: (orderedIds: string[]) => void;
  onOpenExplore: () => void;
  onOpenAddModal: () => void;
  onOpenSettings: () => void;
  onCheckAll: () => void;
  onSyncNow?: () => void;
}

export function Sidebar({
  repositories,
  selectedId,
  searchQuery,
  isHome,
  showExplore,
  showSettings,
  isCheckingAll,
  syncConnected = false,
  isSyncing = false,
  isMobileView = false,
  onSearchChange,
  onOpenHome,
  onSelectRepo,
  onReorderRepos,
  onOpenExplore,
  onOpenAddModal,
  onOpenSettings,
  onCheckAll,
  onSyncNow,
}: SidebarProps) {
  const { t } = useI18n();
  const [isGrouped, setIsGrouped] = useState<boolean>(loadIsGrouped);
  const [collapsedGroups, setCollapsedGroups] = useState<
    Set<SidebarPlatformGroupId>
  >(loadCollapsedGroups);
  const [mobileManualCollapsed, setMobileManualCollapsed] = useState<
    Set<SidebarPlatformGroupId>
  >(() => new Set());
  const [mobileStatusFilter, setMobileStatusFilter] = useState<
    "all" | "updates" | "uptodate"
  >("all");
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const navRef = useRef<HTMLElement | null>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const repositoriesRef = useRef(repositories);
  const onReorderReposRef = useRef(onReorderRepos);

  useEffect(() => {
    repositoriesRef.current = repositories;
  }, [repositories]);

  useEffect(() => {
    onReorderReposRef.current = onReorderRepos;
  }, [onReorderRepos]);

  const endDrag = useCallback((shouldCommit: boolean) => {
    const session = dragSessionRef.current;
    const currentDrag = dragStateRef.current;

    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }

    document.body.classList.remove("is-sidebar-dragging");
    dragSessionRef.current = null;
    dragStateRef.current = null;
    setDragState(null);

    if (session?.active) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }

    if (
      shouldCommit &&
      session?.active &&
      currentDrag?.overId &&
      currentDrag.position
    ) {
      const currentRepos = repositoriesRef.current;
      let nextRepos: TrackedRepo[];

      if (currentDrag.groupId === null) {
        nextRepos = moveItemBeforeOrAfter(
          currentRepos,
          currentDrag.draggedId,
          currentDrag.overId,
          currentDrag.position,
        );
      } else {
        const groupId = currentDrag.groupId;
        const indices: number[] = [];
        const groupItems: TrackedRepo[] = [];
        currentRepos.forEach((repo, idx) => {
          if (getSidebarPlatformGroupId(repo) === groupId) {
            indices.push(idx);
            groupItems.push(repo);
          }
        });

        const reorderedGroup = moveItemBeforeOrAfter(
          groupItems,
          currentDrag.draggedId,
          currentDrag.overId,
          currentDrag.position,
        );

        nextRepos = [...currentRepos];
        indices.forEach((repoIdx, i) => {
          nextRepos[repoIdx] = reorderedGroup[i];
        });
      }

      const changed = nextRepos.some(
        (repo, idx) => repo.id !== currentRepos[idx].id,
      );
      if (changed) {
        onReorderReposRef.current(nextRepos.map((repo) => repo.id));
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      endDrag(false);
    };
  }, [endDrag]);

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
  const isMobileFiltered =
    isMobileView && (isSearching || mobileStatusFilter !== "all");

  useEffect(() => {
    if (isSearching) {
      endDrag(false);
    }
  }, [isSearching, endDrag]);

  useEffect(() => {
    if (isMobileFiltered && isReorderMode) {
      setIsReorderMode(false);
    }
  }, [isMobileFiltered, isReorderMode]);

  useEffect(() => {
    if (!isMobileView && isReorderMode) {
      setIsReorderMode(false);
    }
  }, [isMobileView, isReorderMode]);

  useEffect(() => {
    endDrag(false);
  }, [isGrouped, endDrag]);

  const handleItemPointerDown = useCallback(
    (
      e: ReactPointerEvent<HTMLButtonElement>,
      repoId: string,
      groupId: SidebarPlatformGroupId | null,
      canDrag: boolean,
    ) => {
      if (!canDrag || e.button !== 0 || !e.isPrimary) return;

      endDrag(false);
      suppressClickRef.current = false;

      dragSessionRef.current = {
        repoId,
        groupId,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const session = dragSessionRef.current;
        if (!session) return;

        if (!session.active) {
          const dist = Math.hypot(
            moveEvent.clientX - session.startX,
            moveEvent.clientY - session.startY,
          );
          if (dist < DRAG_THRESHOLD_PX) return;

          session.active = true;
          suppressClickRef.current = true;
          window.getSelection()?.removeAllRanges();
          document.body.classList.add("is-sidebar-dragging");

          const initial: DragState = {
            draggedId: session.repoId,
            groupId: session.groupId,
            overId: null,
            position: null,
          };
          dragStateRef.current = initial;
          setDragState(initial);
        }

        const navEl = navRef.current;
        if (!navEl) return;

        const navRect = navEl.getBoundingClientRect();
        if (moveEvent.clientY < navRect.top + AUTOSCROLL_EDGE_PX) {
          navEl.scrollTop -= AUTOSCROLL_STEP_PX;
        } else if (moveEvent.clientY > navRect.bottom - AUTOSCROLL_EDGE_PX) {
          navEl.scrollTop += AUTOSCROLL_STEP_PX;
        }

        const scopeKey = session.groupId ?? "flat";
        const candidates = Array.from(
          navEl.querySelectorAll<HTMLElement>(
            `[data-repo-group="${scopeKey}"]`,
          ),
        );
        if (candidates.length <= 1) return;

        const draggedIdx = candidates.findIndex(
          (el) => el.dataset.repoId === session.repoId,
        );

        let overEl: HTMLElement | null = null;
        let position: "before" | "after" | null = null;
        let insertionIdx = candidates.length;

        for (let i = 0; i < candidates.length; i++) {
          const rect = candidates[i].getBoundingClientRect();
          const midpoint = rect.top + rect.height / 2;
          if (moveEvent.clientY < midpoint) {
            overEl = candidates[i];
            position = "before";
            insertionIdx = i;
            break;
          }
        }

        if (!overEl) {
          overEl = candidates[candidates.length - 1];
          position = "after";
          insertionIdx = candidates.length;
        }

        let nextOverId: string | null = overEl.dataset.repoId ?? null;
        let nextPosition: "before" | "after" | null = position;

        if (
          draggedIdx !== -1 &&
          (insertionIdx === draggedIdx || insertionIdx === draggedIdx + 1)
        ) {
          nextOverId = null;
          nextPosition = null;
        }

        const prev = dragStateRef.current;
        if (
          !prev ||
          prev.overId !== nextOverId ||
          prev.position !== nextPosition
        ) {
          const nextState: DragState = {
            draggedId: session.repoId,
            groupId: session.groupId,
            overId: nextOverId,
            position: nextPosition,
          };
          dragStateRef.current = nextState;
          setDragState(nextState);
        }
      };

      const handlePointerUp = () => {
        endDrag(true);
      };

      const handlePointerCancel = () => {
        endDrag(false);
      };

      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") {
          endDrag(false);
        }
      };

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp);
      window.addEventListener("pointercancel", handlePointerCancel);
      window.addEventListener("keydown", handleKeyDown);

      cleanupListenersRef.current = () => {
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerUp);
        window.removeEventListener("pointercancel", handlePointerCancel);
        window.removeEventListener("keydown", handleKeyDown);
      };
    },
    [endDrag],
  );

  const filtered = useMemo(
    () =>
      repositories.filter((repo) => {
        if (isMobileView && mobileStatusFilter === "updates" && !repo.hasUpdate) {
          return false;
        }
        if (isMobileView && mobileStatusFilter === "uptodate" && repo.hasUpdate) {
          return false;
        }
        if (!normalizedQuery) return true;
        return (
          repo.alias.toLowerCase().includes(normalizedQuery) ||
          `${repo.owner}/${repo.repo}`.toLowerCase().includes(normalizedQuery) ||
          repo.provider.toLowerCase().includes(normalizedQuery) ||
          repo.baseUrl.toLowerCase().includes(normalizedQuery)
        );
      }),
    [repositories, normalizedQuery, isMobileView, mobileStatusFilter],
  );

  const grouped = useMemo(() => groupReposByPlatform(filtered), [filtered]);
  const pendingCount = repositories.filter((r) => r.hasUpdate).length;
  const upToDateCount = repositories.length - pendingCount;

  const toggleGroup = (groupId: SidebarPlatformGroupId) => {
    if (isSearching) return;
    if (isMobileView && repositories.length <= 12) {
      setMobileManualCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(groupId)) {
          next.delete(groupId);
        } else {
          next.add(groupId);
        }
        return next;
      });
      return;
    }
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

  const handleMoveRepo = (
    repoId: string,
    direction: -1 | 1,
    groupId: SidebarPlatformGroupId | null,
  ) => {
    const currentRepos = repositoriesRef.current;
    let nextRepos: TrackedRepo[];

    if (groupId === null) {
      const idx = currentRepos.findIndex((r) => r.id === repoId);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= currentRepos.length) {
        return;
      }
      nextRepos = [...currentRepos];
      const [moved] = nextRepos.splice(idx, 1);
      nextRepos.splice(targetIdx, 0, moved);
    } else {
      const indices: number[] = [];
      const groupItems: TrackedRepo[] = [];
      currentRepos.forEach((repo, i) => {
        if (getSidebarPlatformGroupId(repo) === groupId) {
          indices.push(i);
          groupItems.push(repo);
        }
      });
      const idx = groupItems.findIndex((r) => r.id === repoId);
      const targetIdx = idx + direction;
      if (idx === -1 || targetIdx < 0 || targetIdx >= groupItems.length) {
        return;
      }
      const nextGroup = [...groupItems];
      const [moved] = nextGroup.splice(idx, 1);
      nextGroup.splice(targetIdx, 0, moved);

      nextRepos = [...currentRepos];
      indices.forEach((repoIdx, i) => {
        nextRepos[repoIdx] = nextGroup[i];
      });
    }

    const changed = nextRepos.some(
      (repo, i) => repo.id !== currentRepos[i].id,
    );
    if (changed) {
      onReorderReposRef.current(nextRepos.map((r) => r.id));
    }
  };

  const renderRepoItem = (
    repo: TrackedRepo,
    index: number,
    inGroup: boolean,
    isFocusable: boolean,
    groupId: SidebarPlatformGroupId | null,
    canDrag: boolean,
    listLength: number,
  ) => {
    const isSelected = !showSettings && !showExplore && repo.id === selectedId;
    const isDraggingThis = dragState?.draggedId === repo.id;
    const isDropBefore =
      dragState?.overId === repo.id && dragState.position === "before";
    const isDropAfter =
      dragState?.overId === repo.id && dragState.position === "after";
    const providerInfo = getProviderDisplayInfo(repo);
    const showProviderMeta = !inGroup || providerInfo.isCustomHost;
    const providerLabel = inGroup ? providerInfo.host : providerInfo.fullLabel;
    const providerVariantClass =
      !inGroup && providerInfo.variant !== "default"
        ? `provider-${providerInfo.variant}`
        : "";

    if (isMobileView) {
      const mobileCardClasses = [
        "mobile-repo-card",
        isSelected ? "active" : "",
        isReorderMode ? "is-reordering" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const canMoveUp = index > 0;
      const canMoveDown = index < listLength - 1;

      const cardInfo = (
        <div className="mobile-repo-card-main">
          <div className="mobile-repo-card-top">
            <span className="repo-alias">{repo.alias}</span>
            {showProviderMeta && (
              <span
                className={`repo-provider-meta ${providerVariantClass}`}
                title={repo.baseUrl}
              >
                {providerLabel}
              </span>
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
        </div>
      );

      if (isReorderMode) {
        return (
          <div
            key={repo.id}
            className={mobileCardClasses}
            data-repo-id={repo.id}
            data-repo-group={groupId ?? "flat"}
          >
            {cardInfo}
            <div className="mobile-repo-reorder-actions">
              <button
                type="button"
                className="mobile-reorder-step-btn"
                disabled={!canMoveUp}
                onClick={() => handleMoveRepo(repo.id, -1, groupId)}
                aria-label={t("mobile.repos.moveUpAria", { alias: repo.alias })}
              >
                <ChevronUp size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="mobile-reorder-step-btn"
                disabled={!canMoveDown}
                onClick={() => handleMoveRepo(repo.id, 1, groupId)}
                aria-label={t("mobile.repos.moveDownAria", {
                  alias: repo.alias,
                })}
              >
                <ChevronDown size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      }

      return (
        <button
          key={repo.id}
          type="button"
          className={mobileCardClasses}
          data-repo-id={repo.id}
          data-repo-group={groupId ?? "flat"}
          onClick={() => onSelectRepo(repo.id)}
          aria-current={isSelected ? "true" : undefined}
          tabIndex={isFocusable ? undefined : -1}
        >
          {cardInfo}
          <div className="mobile-repo-card-right">
            {repo.hasUpdate ? (
              <span className="mobile-repo-status-pill is-update">
                {t("mobile.repos.badgeUpdate")}
              </span>
            ) : (
              repo.latestVersion && (
                <span className="mobile-repo-status-pill is-uptodate">
                  {t("mobile.repos.badgeUpToDate")}
                </span>
              )
            )}
            <ChevronRight
              size={16}
              className="mobile-repo-chevron"
              aria-hidden="true"
            />
          </div>
        </button>
      );
    }

    const itemClasses = [
      "repo-item",
      isSelected ? "active" : "",
      canDrag ? "is-draggable" : "",
      isDraggingThis ? "is-dragging" : "",
      isDropBefore ? "drop-before" : "",
      isDropAfter ? "drop-after" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <button
        key={repo.id}
        type="button"
        className={itemClasses}
        data-repo-id={repo.id}
        data-repo-group={groupId ?? "flat"}
        onPointerDown={(e) => handleItemPointerDown(e, repo.id, groupId, canDrag)}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          onSelectRepo(repo.id);
        }}
        style={{ "--i": Math.min(index, 12) } as CSSProperties}
        aria-current={isSelected ? "true" : undefined}
        tabIndex={isFocusable ? undefined : -1}
      >
        {canDrag && (
          <span
            className="repo-drag-handle"
            aria-hidden="true"
            title={t("sidebar.dragHandleTitle")}
          >
            <GripVertical size={12} />
          </span>
        )}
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

  const repoListContent = (
    <nav
      ref={navRef}
      className={`repo-list ${dragState ? "is-dragging" : ""}`}
      aria-label={t("sidebar.reposAria")}
    >
      {filtered.length === 0 ? (
        <p className="empty-list">
          {repositories.length === 0
            ? t("sidebar.emptyNoRepos")
            : isMobileView && mobileStatusFilter !== "all" && !isSearching
              ? t("mobile.repos.emptyFiltered")
              : t("sidebar.emptyNoMatches")}
        </p>
      ) : isGrouped ? (
        <div className="repo-groups">
          {grouped.map((group) => {
            const isExpanded = isSearching
              ? true
              : isMobileView && repositories.length <= 12
                ? !mobileManualCollapsed.has(group.meta.id)
                : !collapsedGroups.has(group.meta.id);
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
                      renderRepoItem(
                        repo,
                        index,
                        true,
                        isExpanded,
                        group.meta.id,
                        !isMobileView && !isSearching && group.items.length > 1,
                        group.items.length,
                      ),
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        filtered.map((repo, index) =>
          renderRepoItem(
            repo,
            index,
            false,
            true,
            null,
            !isMobileView && !isSearching && filtered.length > 1,
            filtered.length,
          ),
        )
      )}
    </nav>
  );

  if (isMobileView) {
    const mobileSubtitle =
      repositories.length === 0
        ? t("mobile.repos.subtitleEmpty")
        : pendingCount === 0
          ? t("mobile.repos.subtitleAllUpToDate", {
              count: repositories.length,
            })
          : pendingCount === 1
            ? t("mobile.repos.subtitleWithUpdatesOne", {
                count: repositories.length,
              })
            : t("mobile.repos.subtitleWithUpdatesMany", {
                count: repositories.length,
                updates: pendingCount,
              });

    const canToggleReorder = !isMobileFiltered && repositories.length > 1;

    return (
      <section
        className="sidebar sidebar-mobile-list"
        aria-label={t("mobile.nav.projects")}
      >
        <header className="mobile-repos-header">
          <h1>{t("mobile.repos.title")}</h1>
          <p className="mobile-repos-subtitle">{mobileSubtitle}</p>
        </header>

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
            {syncConnected && onSyncNow && (
              <button
                type="button"
                className="btn btn-icon sidebar-sync-btn"
                onClick={onSyncNow}
                disabled={isSyncing}
                title={
                  isSyncing
                    ? t("sidebar.syncNowBusy")
                    : t("sidebar.syncNowTitle")
                }
                aria-label={
                  isSyncing
                    ? t("sidebar.syncNowBusy")
                    : t("sidebar.syncNowTitle")
                }
              >
                {isSyncing ? (
                  <RefreshCw size={15} className="spin" aria-hidden="true" />
                ) : (
                  <Cloud size={15} aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              className={`btn btn-secondary mobile-reorder-toggle ${isReorderMode ? "active" : ""}`}
              onClick={() => setIsReorderMode((prev) => !prev)}
              disabled={!canToggleReorder}
              aria-label={t("mobile.repos.reorderToggleAria")}
              aria-pressed={isReorderMode}
            >
              <ArrowUpDown size={14} aria-hidden="true" />
              <span>{t("mobile.repos.reorderBtn")}</span>
            </button>
          </div>

          <div
            className="mobile-repos-filters"
            role="tablist"
            aria-label={t("mobile.repos.filterAria")}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileStatusFilter === "all"}
              className={`mobile-filter-pill ${mobileStatusFilter === "all" ? "active" : ""}`}
              onClick={() => setMobileStatusFilter("all")}
            >
              <span>{t("mobile.repos.filterAll")}</span>
              <span className="mobile-filter-count mono">
                {repositories.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileStatusFilter === "updates"}
              className={`mobile-filter-pill ${mobileStatusFilter === "updates" ? "active" : ""} ${pendingCount > 0 ? "has-updates" : ""}`}
              onClick={() => setMobileStatusFilter("updates")}
            >
              <span>{t("mobile.repos.filterUpdates")}</span>
              <span className="mobile-filter-count mono">{pendingCount}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileStatusFilter === "uptodate"}
              className={`mobile-filter-pill ${mobileStatusFilter === "uptodate" ? "active" : ""}`}
              onClick={() => setMobileStatusFilter("uptodate")}
            >
              <span>{t("mobile.repos.filterUpToDate")}</span>
              <span className="mobile-filter-count mono">{upToDateCount}</span>
            </button>
          </div>

          {isReorderMode && (
            <div className="mobile-reorder-banner" role="status">
              <span className="mobile-reorder-banner-text">
                <ArrowUpDown size={14} aria-hidden="true" />
                <span>{t("mobile.repos.reorderActiveLabel")}</span>
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm mobile-reorder-done-btn"
                onClick={() => setIsReorderMode(false)}
              >
                {t("mobile.repos.reorderDone")}
              </button>
            </div>
          )}
        </div>
        {repoListContent}
      </section>
    );
  }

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
        {(pendingCount > 0 || (syncConnected && onSyncNow)) && (
          <div className="sidebar-header-right">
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
            {syncConnected && onSyncNow && (
              <button
                type="button"
                className="btn btn-icon sidebar-sync-btn"
                onClick={onSyncNow}
                disabled={isSyncing}
                title={
                  isSyncing
                    ? t("sidebar.syncNowBusy")
                    : t("sidebar.syncNowTitle")
                }
                aria-label={
                  isSyncing
                    ? t("sidebar.syncNowBusy")
                    : t("sidebar.syncNowTitle")
                }
              >
                {isSyncing ? (
                  <RefreshCw size={14} className="spin" aria-hidden="true" />
                ) : (
                  <Cloud size={14} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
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

      {repoListContent}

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
