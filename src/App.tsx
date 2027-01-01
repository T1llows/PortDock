import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/tauri";
import { useAppPause } from "./hooks/useAppPause";
import { usePlatform } from "./hooks/usePlatform";
import { useToasts } from "./hooks/useToasts";
import { normalizeLanguage, useI18n, type Language } from "./i18n";
import { localizeBackendError } from "./i18n/errors";
import { applyAppearance, normalizeAppearance } from "./theme/theme";
import { ToastHost } from "./components/ToastHost";
import { AddRepoModal, type ModFiltersPayload } from "./components/AddRepoModal";
import { ChecksumMismatchModal } from "./components/ChecksumMismatchModal";
import {
  DownloadSetupModal,
  type DownloadSetupPrefs,
} from "./components/DownloadSetupModal";
import { InstallConflictModal } from "./components/InstallConflictModal";
import { ExploreView } from "./components/ExploreView";
import { HomeView } from "./components/HomeView";
import {
  MobileBottomNav,
  type MobileTab,
} from "./components/MobileBottomNav";
import { MobileTopBar } from "./components/MobileTopBar";
import { RepoDetail } from "./components/RepoDetail";
import { SelectExecutableModal } from "./components/SelectExecutableModal";
import { SettingsView, type SettingsCategory } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { ThemeOnboardingModal } from "./components/ThemeOnboardingModal";
import { TitleBar } from "./components/TitleBar";
import { isMinecraftProvider } from "./utils/providers";
import type {
  AppearanceSettings,
  AppSettings,
  AssetInfo,
  ChecksumAlgorithm,
  ChecksumVerification,
  DefaultMinecraftDirs,
  DownloadProgressEvent,
  InstallStrategy,
  OnlineSearchResult,
  SyncStatus,
  TrackedRepo,
} from "./types";

interface ConflictModalState {
  repo: TrackedRepo;
  releaseTag: string;
  asset: AssetInfo;
  installPath: string;
  currentVersion: string | null;
}

interface DownloadSetupModalState {
  repo: TrackedRepo;
  releaseTag: string;
  asset: AssetInfo;
  resolvedTargetDir: string | null;
}

interface CompletedModpackInfo {
  filePath: string;
  assetName: string;
  releaseTag: string;
}

interface ExecModalState {
  repo: TrackedRepo;
  launchAfterSave: boolean;
}

interface ChecksumMismatchModalState {
  pendingDownloadId: string;
  repo: TrackedRepo;
  releaseTag: string;
  asset: AssetInfo;
  expected: string;
  actual: string;
  algorithm?: ChecksumAlgorithm | null;
}

const RECENT_REPOS_STORAGE_KEY = "portdock:recent-repos";
const MAX_RECENT_REPOS = 8;

function loadRecentRepoIds(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_REPOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function saveRecentRepoIds(ids: string[]): void {
  try {
    window.localStorage.setItem(RECENT_REPOS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

function recordRecentRepoId(prev: string[], id: string): string[] {
  const next = [id, ...prev.filter((item) => item !== id)].slice(
    0,
    MAX_RECENT_REPOS,
  );
  saveRecentRepoIds(next);
  return next;
}

function generateDownloadId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `dl-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function App() {
  const { language, setLanguage, t } = useI18n();
  const { isMobile, isAndroid } = usePlatform();
  const [repositories, setRepositories] = useState<TrackedRepo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileTab>("home");
  const [mobileReturnTab, setMobileReturnTab] =
    useState<"home" | "projects">("projects");
  const [recentRepoIds, setRecentRepoIds] =
    useState<string[]>(loadRecentRepoIds);
  const [searchQuery, setSearchQuery] = useState("");
  const [showExplore, setShowExplore] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialCategory, setSettingsInitialCategory] =
    useState<SettingsCategory>("general");
  const [reopenOnboarding, setReopenOnboarding] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingRepo, setEditingRepo] = useState<TrackedRepo | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    providerTokens: {
      github: null,
      gitlab: null,
      codeberg: null,
      curseforge: null,
    },
    customHostTokens: {},
    virustotalApiKey: null,
    baseInstallDir: null,
    minecraftModsDir: null,
    minecraftModpacksDir: null,
    autoExtractZip: true,
    deleteZipAfterExtract: true,
    verifySha256: true,
    themeOnboardingCompleted: false,
    downloadSetupCompleted: false,
    closeToTray: true,
    minimizeToTray: false,
    backgroundCheckEnabled: true,
    checkIntervalMinutes: 60,
    notificationsEnabled: true,
    showHomeOnStart: true,
    appearance: normalizeAppearance(null),
    language: null,
    languageOnboardingCompleted: false,
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncStatusRef = useRef<SyncStatus | null>(null);
  const syncInFlightRef = useRef(false);
  const autoSyncTimerRef = useRef<number | undefined>(undefined);
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();
  const appearanceSaveTimer = useRef<number | undefined>(undefined);
  const downloadClearTimers = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    syncStatusRef.current = syncStatus;
  }, [syncStatus]);

  // Pause every CSS animation while the window is hidden in the tray.
  useAppPause();

  // Live theme: updates the CSS variables of theme.css whenever appearance changes.
  useEffect(() => {
    applyAppearance(settings.appearance);
  }, [settings.appearance]);
  const [dataDirPath, setDataDirPath] = useState("");
  const [defaultInstallDir, setDefaultInstallDir] = useState("");
  const [defaultMinecraftDirs, setDefaultMinecraftDirs] =
    useState<DefaultMinecraftDirs>({ modsDir: "", modpacksDir: "" });
  const [completedModpackByRepo, setCompletedModpackByRepo] = useState<
    Record<string, CompletedModpackInfo>
  >({});
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [statusByRepo, setStatusByRepo] = useState<
    Record<string, string | null>
  >({});
  const [errorByRepo, setErrorByRepo] = useState<Record<string, string | null>>(
    {},
  );
  const [activeDownloads, setActiveDownloads] = useState<
    Record<string, DownloadProgressEvent>
  >({});
  const [checksumByAsset, setChecksumByAsset] = useState<
    Record<string, ChecksumVerification>
  >({});
  const [checksumMismatchModal, setChecksumMismatchModal] =
    useState<ChecksumMismatchModalState | null>(null);
  const [conflictModal, setConflictModal] = useState<ConflictModalState | null>(
    null,
  );
  const [downloadSetupModal, setDownloadSetupModal] =
    useState<DownloadSetupModalState | null>(null);
  const [execModal, setExecModal] = useState<ExecModalState | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const runSyncNow = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (syncInFlightRef.current) return;
      const current = syncStatusRef.current;
      if (!current?.connected) return;

      syncInFlightRef.current = true;
      setIsSyncing(true);
      try {
        const result = await api.syncNow();
        setSyncStatus((prev) =>
          prev
            ? {
                ...prev,
                gist_id: result.gist_id,
                last_synced_at: result.last_synced_at,
              }
            : prev,
        );
        const changed =
          result.added_local + result.updated_local + result.removed_local;
        if (changed > 0 || !opts?.silent) {
          const freshRepos = await api.listRepositories();
          setRepositories(freshRepos);
        }
        if (!opts?.silent) {
          pushToast({
            kind: "success",
            title: t("sync.syncDoneToastTitle"),
            message:
              changed === 0
                ? t("sync.syncDoneUpToDate", {
                    count: result.total_repositories,
                  })
                : t("sync.syncDoneSummary", {
                    added: result.added_local,
                    updated: result.updated_local,
                    removed: result.removed_local,
                  }),
          });
        }
      } catch (err) {
        if (opts?.silent) {
          console.warn("[portdock] auto-sync failed silently:", err);
        } else {
          pushToast({
            kind: "error",
            title: t("sync.syncErrorToastTitle"),
            message: localizeBackendError(err, t, "sync.syncErrorToastTitle"),
          });
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [pushToast, t],
  );

  const scheduleAutoSync = useCallback(() => {
    const current = syncStatusRef.current;
    if (!current?.connected || !current.auto_sync) return;
    window.clearTimeout(autoSyncTimerRef.current);
    autoSyncTimerRef.current = window.setTimeout(() => {
      void runSyncNow({ silent: true });
    }, 2500);
  }, [runSyncNow]);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [
          repos,
          loadedSettings,
          dirPath,
          defInstallDir,
          defMcDirs,
          initialSyncStatus,
        ] = await Promise.all([
          api.listRepositories(),
          api.getSettings(),
          api.getDataDirPath(),
          api.getDefaultInstallDir(),
          api.getDefaultMinecraftDirs(),
          api.syncGetStatus().catch(() => null),
        ]);
        const loadedLang = normalizeLanguage(loadedSettings.language);
        if (loadedLang) {
          setLanguage(loadedLang);
        }
        setRepositories(repos);
        setSettings({
          ...loadedSettings,
          providerTokens: {
            github: loadedSettings.providerTokens?.github ?? null,
            gitlab: loadedSettings.providerTokens?.gitlab ?? null,
            codeberg: loadedSettings.providerTokens?.codeberg ?? null,
            curseforge: loadedSettings.providerTokens?.curseforge ?? null,
          },
          customHostTokens: loadedSettings.customHostTokens ?? {},
          showHomeOnStart: loadedSettings.showHomeOnStart ?? true,
          language: loadedLang,
          appearance: normalizeAppearance(loadedSettings.appearance),
        });
        setSettingsLoaded(true);
        setDataDirPath(dirPath);
        setDefaultInstallDir(defInstallDir);
        setDefaultMinecraftDirs(defMcDirs);
        if (initialSyncStatus) {
          syncStatusRef.current = initialSyncStatus;
          setSyncStatus(initialSyncStatus);
        }
        if (loadedSettings.showHomeOnStart === false && repos.length > 0) {
          const validIds = new Set(repos.map((r) => r.id));
          const recent = loadRecentRepoIds().find((id) => validIds.has(id));
          setSelectedId(recent ?? repos[0].id);
        }
        if (initialSyncStatus?.connected && initialSyncStatus.auto_sync) {
          void runSyncNow({ silent: true });
        }
      } catch (err) {
        setGlobalError(localizeBackendError(err, t, "app.initError"));
      }
    }
    void bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keeps the finished download card visible briefly so the completion animation plays.
  const scheduleCompletedClear = useCallback((repoId: string) => {
    const timers = downloadClearTimers.current;
    const existing = timers.get(repoId);
    if (existing !== undefined) window.clearTimeout(existing);
    timers.set(
      repoId,
      window.setTimeout(() => {
        timers.delete(repoId);
        setActiveDownloads((prev) => {
          if (prev[repoId]?.stage !== "completed") return prev;
          const next = { ...prev };
          delete next[repoId];
          return next;
        });
      }, 2200),
    );
  }, []);

  // Events emitted by the Rust background checker (tray / periodic check).
  useEffect(() => {
    const unlisteners: Array<() => void> = [];
    let disposed = false;
    const track = (p: Promise<() => void>) =>
      p
        .then((fn) => {
          if (disposed) fn();
          else unlisteners.push(fn);
        })
        .catch(() => undefined);

    track(
      api.onUpdateFound((event) => {
        pushToast({
          kind: "update",
          title: t("app.updateToastTitle"),
          message: t("app.updateToastBody", {
            alias: event.alias,
            version: event.version,
          }),
          durationMs: 8000,
        });
      }),
    );
    track(
      api.onReposRefreshed(() => {
        api
          .listRepositories()
          .then(setRepositories)
          .catch(() => undefined);
      }),
    );

    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [pushToast, t]);

  useEffect(() => {
    const timers = downloadClearTimers.current;
    return () => {
      window.clearTimeout(appearanceSaveTimer.current);
      window.clearTimeout(autoSyncTimerRef.current);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    api
      .onDownloadProgress((event) => {
        setActiveDownloads((prev) => {
          if (
            event.stage === "cancelled" ||
            event.stage === "error" ||
            event.stage === "checksumMismatch"
          ) {
            const next = { ...prev };
            delete next[event.repoId];
            return next;
          }
          return { ...prev, [event.repoId]: event };
        });
        if (event.stage === "completed") {
          scheduleCompletedClear(event.repoId);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Ignore if event listener fails during teardown.
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [scheduleCompletedClear]);

  const selectedRepo = repositories.find((r) => r.id === selectedId) ?? null;

  const openRepo = useCallback(
    (id: string) => {
      if (isMobile) {
        setMobileReturnTab(mobileTab === "home" ? "home" : "projects");
        setMobileTab("projects");
      }
      setSelectedId(id);
      setShowExplore(false);
      setShowSettings(false);
      setRecentRepoIds((prev) => recordRecentRepoId(prev, id));
    },
    [isMobile, mobileTab],
  );

  const openHome = useCallback(() => {
    setSelectedId(null);
    setShowExplore(false);
    setShowSettings(false);
    setMobileTab("home");
  }, []);

  const handleSelectMobileTab = useCallback((tab: MobileTab) => {
    setMobileTab(tab);
    if (tab === "home" || tab === "projects") {
      setSelectedId(null);
      setShowExplore(false);
      setShowSettings(false);
    } else if (tab === "explore") {
      setShowExplore(true);
      setShowSettings(false);
    } else if (tab === "settings") {
      setSettingsInitialCategory("general");
      setShowExplore(false);
      setShowSettings(true);
    }
  }, []);

  async function handleAddRepo(payload: {
    input: string;
    alias: string;
    provider: string;
    baseUrl: string;
    modFilters?: ModFiltersPayload;
  }) {
    let created = await api.addRepository(
      payload.input,
      payload.alias,
      payload.provider,
      payload.baseUrl,
    );

    if (
      payload.modFilters &&
      isMinecraftProvider(created.provider) &&
      (payload.modFilters.preferredLoader ||
        payload.modFilters.preferredGameVersion ||
        payload.modFilters.includePrereleases)
    ) {
      created = await api.setRepoModFilters(
        created.id,
        payload.modFilters.preferredLoader,
        payload.modFilters.preferredGameVersion,
        payload.modFilters.includePrereleases,
      );
    }

    setRepositories((prev) => [...prev, created]);
    openRepo(created.id);
    setGlobalError(null);
    scheduleAutoSync();

    await handleCheckUpdates(created.id);
  }

  async function handleAddFromExplore(result: OnlineSearchResult) {
    const providerKey = result.provider.toLowerCase();
    const isCodeberg = providerKey === "codeberg";
    const backendProvider = isCodeberg ? "gitea" : providerKey;
    const baseUrl = isCodeberg
      ? "https://codeberg.org"
      : providerKey === "gitlab"
        ? "https://gitlab.com"
        : providerKey === "modrinth"
          ? "https://modrinth.com"
          : providerKey === "hangar"
            ? "https://hangar.papermc.io"
            : providerKey === "curseforge"
              ? "https://www.curseforge.com"
              : "https://github.com";

    // Passing the full Modrinth URL lets the backend infer project_type immediately.
    const input = providerKey === "modrinth" ? result.url : result.id;

    try {
      const created = await api.addRepository(
        input,
        result.title || result.id,
        backendProvider,
        baseUrl,
      );
      setRepositories((prev) => [...prev, created]);
      setGlobalError(null);
      scheduleAutoSync();
      pushToast({
        kind: "success",
        title: t("explore.addedToastTitle"),
        message: created.alias,
      });
      void handleCheckUpdates(created.id);
    } catch (err) {
      pushToast({
        kind: "error",
        title: t("explore.addErrorTitle"),
        message: localizeBackendError(err, t, "repoModal.errorAdd"),
      });
      throw err;
    }
  }

  async function handleEditRepo(
    repo: TrackedRepo,
    payload: {
      input: string;
      alias: string;
      provider: string;
      baseUrl: string;
      modFilters?: ModFiltersPayload;
      customInstallDir?: string | null;
    },
  ) {
    let updated = await api.updateRepository(
      repo.id,
      payload.input,
      payload.alias,
      payload.provider,
      payload.baseUrl,
    );

    if (payload.modFilters && isMinecraftProvider(updated.provider)) {
      updated = await api.setRepoModFilters(
        updated.id,
        payload.modFilters.preferredLoader,
        payload.modFilters.preferredGameVersion,
        payload.modFilters.includePrereleases,
      );
    }

    if (payload.customInstallDir !== undefined) {
      updated = await api.setRepoCustomInstallDir(
        updated.id,
        payload.customInstallDir,
      );
    }

    const coordinatesChanged =
      updated.provider !== repo.provider ||
      updated.baseUrl.toLowerCase() !== repo.baseUrl.toLowerCase() ||
      updated.owner.toLowerCase() !== repo.owner.toLowerCase() ||
      updated.repo.toLowerCase() !== repo.repo.toLowerCase();

    setRepositories((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
    setGlobalError(null);
    scheduleAutoSync();

    if (coordinatesChanged) {
      await handleCheckUpdates(updated.id);
    }
  }

  async function handleRemoveRepo(id: string) {
    try {
      await api.removeRepository(id);
      setRepositories((prev) => prev.filter((r) => r.id !== id));
      setRecentRepoIds((prev) => {
        const next = prev.filter((item) => item !== id);
        saveRecentRepoIds(next);
        return next;
      });
      if (selectedId === id) {
        setSelectedId(null);
      }
      scheduleAutoSync();
    } catch (err) {
      setGlobalError(localizeBackendError(err, t, "app.removeRepoError"));
    }
  }

  async function handleReorderRepos(orderedIds: string[]) {
    const previousRepos = repositories;
    const byId = new Map<string, TrackedRepo>();
    for (const repo of previousRepos) {
      byId.set(repo.id, repo);
    }

    const nextRepos: TrackedRepo[] = [];
    for (const id of orderedIds) {
      const repo = byId.get(id);
      if (repo) {
        nextRepos.push(repo);
        byId.delete(id);
      }
    }
    for (const remaining of byId.values()) {
      nextRepos.push(remaining);
    }

    setRepositories(nextRepos);
    try {
      await api.reorderRepositories(orderedIds);
      scheduleAutoSync();
    } catch (err) {
      setRepositories(previousRepos);
      pushToast({
        kind: "error",
        title: t("app.reorderRepoError"),
        message: localizeBackendError(err, t, "app.reorderRepoError"),
      });
    }
  }

  async function handleCheckUpdates(id: string) {
    setCheckingId(id);
    setStatusByRepo((prev) => ({ ...prev, [id]: null }));
    setErrorByRepo((prev) => ({ ...prev, [id]: null }));
    try {
      const response = await api.checkRepoUpdates(id);
      setRepositories((prev) =>
        prev.map((r) => (r.id === id ? response.repo : r)),
      );
      const count = response.repo.cachedReleases.length;
      setStatusByRepo((prev) => ({
        ...prev,
        [id]: response.notModified
          ? t("app.checkNotModified")
          : count === 1
            ? t("app.checkUpdatedOne")
            : t("app.checkUpdatedMany", { count }),
      }));
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [id]: localizeBackendError(err, t, "app.checkError"),
      }));
    } finally {
      setCheckingId(null);
    }
  }

  async function handleCheckAll() {
    setIsCheckingAll(true);
    setGlobalError(null);
    try {
      const results = await api.checkAllUpdates();
      setRepositories((prev) => {
        const updatedMap = new Map<string, TrackedRepo>();
        for (const item of results) {
          if (item.repo) {
            updatedMap.set(item.id, item.repo);
          }
        }
        return prev.map((r) => updatedMap.get(r.id) ?? r);
      });

      const nextStatus: Record<string, string | null> = {};
      const nextErrors: Record<string, string | null> = {};
      for (const item of results) {
        if (item.error) {
          nextErrors[item.id] = localizeBackendError(
            item.error,
            t,
            "app.checkError",
          );
        } else if (item.notModified) {
          nextStatus[item.id] = t("app.checkNotModified");
        } else if (item.repo) {
          const count = item.repo.cachedReleases.length;
          nextStatus[item.id] =
            count === 1
              ? t("app.checkUpdatedOne")
              : t("app.checkUpdatedMany", { count });
        }
      }
      setStatusByRepo((prev) => ({ ...prev, ...nextStatus }));
      setErrorByRepo((prev) => ({ ...prev, ...nextErrors }));
    } catch (err) {
      setGlobalError(localizeBackendError(err, t, "app.checkAllError"));
    } finally {
      setIsCheckingAll(false);
    }
  }

  async function handleSetInstalledVersion(
    id: string,
    version: string | null,
  ) {
    try {
      const updated = await api.setInstalledVersion(id, version);
      setRepositories((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [id]: localizeBackendError(err, t, "app.setInstalledError"),
      }));
    }
  }

  async function startDownload(
    repo: TrackedRepo,
    releaseTag: string,
    asset: AssetInfo,
    strategy: InstallStrategy,
  ) {
    const downloadId = generateDownloadId();
    setStatusByRepo((prev) => ({ ...prev, [repo.id]: null }));
    setErrorByRepo((prev) => ({ ...prev, [repo.id]: null }));
    setActiveDownloads((prev) => ({
      ...prev,
      [repo.id]: {
        downloadId,
        repoId: repo.id,
        releaseTag,
        assetName: asset.name,
        stage: "downloading",
        downloadedBytes: 0,
        totalBytes: asset.size > 0 ? asset.size : null,
        percentage: 0,
        speedBytesPerSec: 0,
        message: t("app.downloadStarting"),
      },
    }));

    try {
      const result = await api.downloadAndInstallAsset({
        downloadId,
        repoId: repo.id,
        releaseTag,
        assetName: asset.name,
        downloadUrl: asset.downloadUrl,
        assetSize: asset.size,
        strategy,
      });

      if (
        result.checksum.status === "mismatch" &&
        result.pendingDownloadId
      ) {
        setActiveDownloads((prev) => {
          const next = { ...prev };
          delete next[repo.id];
          return next;
        });
        setChecksumMismatchModal({
          pendingDownloadId: result.pendingDownloadId,
          repo,
          releaseTag,
          asset,
          expected: result.checksum.expected,
          actual: result.checksum.actual,
          algorithm: result.checksum.algorithm ?? null,
        });
        return;
      }

      if (result.checksum.status !== "skipped") {
        setChecksumByAsset((prev) => ({
          ...prev,
          [asset.downloadUrl]: result.checksum,
        }));
      }

      setRepositories((prev) =>
        prev.map((r) => (r.id === repo.id ? result.repo : r)),
      );
      if (
        result.savedFilePath &&
        result.savedFilePath.toLowerCase().endsWith(".mrpack")
      ) {
        setCompletedModpackByRepo((prev) => ({
          ...prev,
          [repo.id]: {
            filePath: result.savedFilePath!,
            assetName: asset.name,
            releaseTag,
          },
        }));
      }
      const publicPrefix = "Download/PortDock";
      const displayInstallPath = result.installPath.startsWith(publicPrefix)
        ? result.installPath.replace(
            publicPrefix,
            t("settings.androidDownloadsPath"),
          )
        : result.installPath;
      const backupNote = result.backupPath
        ? t("app.downloadBackupNote", { path: result.backupPath })
        : "";
      const summary = result.extracted
        ? t("app.downloadInstalledExtracted", {
            version: releaseTag,
            path: displayInstallPath,
            backup: backupNote,
          })
        : t("app.downloadInstalledSaved", {
            version: releaseTag,
            path: result.savedFilePath?.startsWith(`${publicPrefix}/`)
              ? result.savedFilePath.replace(
                  publicPrefix,
                  t("settings.androidDownloadsPath"),
                )
              : displayInstallPath,
            backup: backupNote,
          });
      setStatusByRepo((prev) => ({
        ...prev,
        [repo.id]: summary,
      }));
      pushToast({
        kind: "success",
        title: t("app.downloadCompleteTitle"),
        message: t("app.downloadCompleteBody", {
          alias: repo.alias,
          version: releaseTag,
        }),
      });
      // Show the card's completed state briefly, then remove it.
      setActiveDownloads((prev) => {
        const current = prev[repo.id];
        if (!current) return prev;
        return {
          ...prev,
          [repo.id]: {
            ...current,
            stage: "completed",
            percentage: 100,
            checksum: result.checksum,
            savedFilePath: result.savedFilePath ?? null,
          },
        };
      });
      scheduleCompletedClear(repo.id);
    } catch (err) {
      const msg = localizeBackendError(err, t, "app.downloadErrorDefault");
      if (
        msg.toLowerCase().includes("cancelada") ||
        msg.toLowerCase().includes("cancelled") ||
        msg.toLowerCase().includes("canceled")
      ) {
        setStatusByRepo((prev) => ({ ...prev, [repo.id]: msg }));
      } else {
        setErrorByRepo((prev) => ({ ...prev, [repo.id]: msg }));
        pushToast({
          kind: "error",
          title: t("app.downloadFailedTitle"),
          message: msg,
          durationMs: 8000,
        });
      }
      setActiveDownloads((prev) => {
        const next = { ...prev };
        delete next[repo.id];
        return next;
      });
    }
  }

  async function proceedWithDownload(
    repo: TrackedRepo,
    releaseTag: string,
    asset: AssetInfo,
  ) {
    setErrorByRepo((prev) => ({ ...prev, [repo.id]: null }));
    try {
      const info = await api.checkExistingInstallation(repo.id, asset.name);
      if (info.exists) {
        setConflictModal({
          repo,
          releaseTag,
          asset,
          installPath: info.installPath,
          currentVersion: info.currentVersion,
        });
        return;
      }
      await startDownload(repo, releaseTag, asset, "fresh");
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [repo.id]: localizeBackendError(err, t, "app.checkInstallDirError"),
      }));
    }
  }

  function isExtractableZipAssetName(name: string): boolean {
    const lower = name.trim().toLowerCase();
    return (
      lower.endsWith(".zip") &&
      !lower.endsWith(".apk") &&
      !lower.endsWith(".jar") &&
      !lower.endsWith(".mrpack")
    );
  }

  async function handleDownloadAsset(
    repo: TrackedRepo,
    releaseTag: string,
    asset: AssetInfo,
  ) {
    if (
      !settings.downloadSetupCompleted &&
      isExtractableZipAssetName(asset.name)
    ) {
      let resolvedTargetDir: string | null = null;
      try {
        resolvedTargetDir = await api.resolveRepoDownloadDir(
          repo.id,
          asset.name,
        );
      } catch {
        resolvedTargetDir = null;
      }
      setDownloadSetupModal({
        repo,
        releaseTag,
        asset,
        resolvedTargetDir,
      });
      return;
    }
    await proceedWithDownload(repo, releaseTag, asset);
  }

  async function handleDownloadSetupConfirm(prefs: DownloadSetupPrefs) {
    if (!downloadSetupModal) return;
    const payload = downloadSetupModal;
    let targetRepo = payload.repo;
    await handleSaveSettings({
      ...settings,
      baseInstallDir: prefs.baseInstallDir,
      autoExtractZip: prefs.autoExtractZip,
      deleteZipAfterExtract: prefs.deleteZipAfterExtract,
      downloadSetupCompleted: prefs.rememberPreferences,
    });
    if (prefs.repoCustomInstallDir !== undefined) {
      targetRepo = await api.setRepoCustomInstallDir(
        payload.repo.id,
        prefs.repoCustomInstallDir,
      );
      setRepositories((prev) =>
        prev.map((r) => (r.id === targetRepo.id ? targetRepo : r)),
      );
    }
    setDownloadSetupModal(null);
    await proceedWithDownload(targetRepo, payload.releaseTag, payload.asset);
  }

  async function handleOpenDownloadedFile(filePath: string) {
    try {
      await api.openDownloadedFile(filePath);
    } catch (err) {
      pushToast({
        kind: "error",
        title: t("app.openFileError"),
        message: localizeBackendError(err, t, "app.openFileError"),
      });
    }
  }

  async function handleDiscardMismatch() {
    if (!checksumMismatchModal) return;
    const payload = checksumMismatchModal;
    try {
      await api.discardPendingDownload(payload.pendingDownloadId);
      setChecksumMismatchModal(null);
      pushToast({
        kind: "success",
        title: t("checksum.deletedToastTitle"),
        message: t("checksum.deletedToastBody", { asset: payload.asset.name }),
      });
    } catch (err) {
      const msg = localizeBackendError(err, t, "checksum.discardError");
      setErrorByRepo((prev) => ({ ...prev, [payload.repo.id]: msg }));
      setChecksumMismatchModal(null);
    }
  }

  async function handleContinueMismatch() {
    if (!checksumMismatchModal) return;
    const payload = checksumMismatchModal;
    try {
      const result = await api.confirmPendingDownload(
        payload.pendingDownloadId,
      );
      setChecksumMismatchModal(null);
      setRepositories((prev) =>
        prev.map((r) => (r.id === payload.repo.id ? result.repo : r)),
      );
      const backupNote = result.backupPath
        ? t("app.downloadBackupNote", { path: result.backupPath })
        : "";
      const summary = result.extracted
        ? t("app.downloadInstalledExtracted", {
            version: payload.releaseTag,
            path: result.installPath,
            backup: backupNote,
          })
        : t("app.downloadInstalledSaved", {
            version: payload.releaseTag,
            path: result.installPath,
            backup: backupNote,
          });
      setStatusByRepo((prev) => ({
        ...prev,
        [payload.repo.id]: summary,
      }));
      pushToast({
        kind: "success",
        title: t("app.downloadCompleteTitle"),
        message: t("app.downloadCompleteBody", {
          alias: payload.repo.alias,
          version: payload.releaseTag,
        }),
      });
    } catch (err) {
      const msg = localizeBackendError(err, t, "app.downloadErrorDefault");
      setErrorByRepo((prev) => ({ ...prev, [payload.repo.id]: msg }));
      pushToast({
        kind: "error",
        title: t("app.downloadFailedTitle"),
        message: msg,
        durationMs: 8000,
      });
      setChecksumMismatchModal(null);
    }
  }

  async function handleCancelDownload(downloadId: string) {
    try {
      await api.cancelDownload(downloadId);
    } catch (err) {
      setGlobalError(localizeBackendError(err, t, "app.cancelDownloadError"));
    }
  }

  async function handleOpenFolder(id: string) {
    setErrorByRepo((prev) => ({ ...prev, [id]: null }));
    try {
      await api.openRepoFolder(id);
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [id]: localizeBackendError(err, t, "app.openFolderError"),
      }));
    }
  }

  async function handleLaunchPort(repo: TrackedRepo) {
    setErrorByRepo((prev) => ({ ...prev, [repo.id]: null }));
    if (!repo.executablePath) {
      setExecModal({ repo, launchAfterSave: true });
      return;
    }
    try {
      await api.launchRepoPort(repo.id);
    } catch (err) {
      const msg = localizeBackendError(err, t, "app.launchPortError");
      setErrorByRepo((prev) => ({ ...prev, [repo.id]: msg }));
      setExecModal({ repo, launchAfterSave: true });
    }
  }

  async function handleSaveExecutable(
    executablePath: string,
    launchNow: boolean,
  ) {
    if (!execModal) return;
    const repoId = execModal.repo.id;
    const updated = await api.setRepoExecutable(repoId, executablePath);
    setRepositories((prev) =>
      prev.map((r) => (r.id === repoId ? updated : r)),
    );
    setExecModal(null);

    if (launchNow) {
      try {
        await api.launchRepoPort(repoId);
      } catch (err) {
        setErrorByRepo((prev) => ({
          ...prev,
          [repoId]: localizeBackendError(err, t, "app.launchPortError"),
        }));
      }
    }
  }

  const handleRepoUpdated = useCallback((updated: TrackedRepo) => {
    setRepositories((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
  }, []);

  async function handleSaveSettings(nextSettings: AppSettings) {
    const saved = await api.saveSettings(nextSettings);
    // Appearance is owned by the live editor (it may have a pending debounced save).
    setSettings((prev) => ({ ...saved, appearance: prev.appearance }));
  }

  async function handleLanguageChange(nextLang: Language) {
    setLanguage(nextLang);
    setSettings((prev) => ({ ...prev, language: nextLang }));
    try {
      await api.setLanguage(nextLang);
    } catch (err) {
      pushToast({
        kind: "error",
        title: t("app.saveLanguageErrorTitle"),
        message: typeof err === "string" ? err : undefined,
      });
    }
  }

  function handleAppearanceChange(next: AppearanceSettings) {
    setSettings((prev) => ({ ...prev, appearance: next }));
    window.clearTimeout(appearanceSaveTimer.current);
    appearanceSaveTimer.current = window.setTimeout(() => {
      api.saveAppearance(next).catch((err) => {
        pushToast({
          kind: "error",
          title: t("app.saveThemeErrorTitle"),
          message: typeof err === "string" ? err : undefined,
        });
      });
    }, 350);
  }

  function handleOnboardingSelectLanguage(nextLang: Language) {
    setLanguage(nextLang);
    setSettings((prev) => ({ ...prev, language: nextLang }));
  }

  function handleOnboardingSelectPreset(presetId: string) {
    setSettings((prev) => ({
      ...prev,
      appearance: {
        presetId,
        primaryColor: null,
        secondaryColor: null,
      },
    }));
  }

  async function handleOnboardingConfirm() {
    window.clearTimeout(appearanceSaveTimer.current);
    try {
      await api.saveAppearance(settings.appearance);
      await handleSaveSettings({
        ...settings,
        language,
        languageOnboardingCompleted: true,
        themeOnboardingCompleted: true,
      });
      setReopenOnboarding(false);
    } catch (err) {
      pushToast({
        kind: "error",
        title: t("app.saveOnboardingErrorTitle"),
        message: typeof err === "string" ? err : undefined,
      });
    }
  }

  const isHome = !showSettings && !showExplore && selectedRepo === null;
  const pendingUpdatesCount = repositories.filter((r) => r.hasUpdate).length;
  const effectiveMobileTab: MobileTab = showSettings
    ? "settings"
    : showExplore
      ? "explore"
      : selectedRepo
        ? "projects"
        : mobileTab;
  const mobileTopBarSection = showSettings
    ? t("settings.title")
    : showExplore
      ? t("explore.title")
      : !selectedRepo && mobileTab === "projects"
        ? t("mobile.topBar.projectsTitle")
        : null;
  const mobileTopBarTitle = selectedRepo ? selectedRepo.alias : "PortDock";
  const titleBarBreadcrumb = showSettings
    ? t("settings.title")
    : showExplore
      ? t("explore.title")
      : selectedRepo
        ? selectedRepo.alias
        : t("titlebar.home");

  return (
    <div className="app-root">
      {isMobile ? (
        <MobileTopBar
          title={mobileTopBarTitle}
          section={mobileTopBarSection}
          showBack={Boolean(selectedRepo) && !showSettings && !showExplore}
          onBack={() => {
            setSelectedId(null);
            setMobileTab(mobileReturnTab);
          }}
          showRefresh={Boolean(selectedRepo) || (!showSettings && !showExplore)}
          isRefreshing={
            selectedRepo
              ? checkingId === selectedRepo.id || isCheckingAll
              : isCheckingAll
          }
          onRefresh={
            selectedRepo
              ? () => void handleCheckUpdates(selectedRepo.id)
              : () => void handleCheckAll()
          }
          showAdd={!showSettings && !selectedRepo}
          onAdd={() => setShowAddModal(true)}
        />
      ) : (
        <TitleBar
          breadcrumb={titleBarBreadcrumb}
          isHome={isHome}
          onOpenHome={openHome}
        />
      )}
      <div className="app-shell">
        {!isMobile && (
          <Sidebar
            repositories={repositories}
            selectedId={selectedId}
            searchQuery={searchQuery}
            isHome={isHome}
            showExplore={showExplore}
            showSettings={showSettings}
            isCheckingAll={isCheckingAll}
            syncConnected={Boolean(syncStatus?.connected)}
            isSyncing={isSyncing}
            onSearchChange={setSearchQuery}
            onOpenHome={openHome}
            onSelectRepo={openRepo}
            onReorderRepos={(orderedIds) => void handleReorderRepos(orderedIds)}
            onOpenExplore={() => {
              setShowExplore(true);
              setShowSettings(false);
            }}
            onOpenAddModal={() => setShowAddModal(true)}
            onOpenSettings={() => {
              setSettingsInitialCategory("general");
              setShowExplore(false);
              setShowSettings(true);
            }}
            onCheckAll={() => void handleCheckAll()}
            onSyncNow={() => void runSyncNow({ silent: false })}
          />
        )}

      <main className={`main-panel ${isMobile ? "mobile-main" : ""}`}>
        {globalError && <div className="alert alert-error">{globalError}</div>}

        {showSettings ? (
          <SettingsView
            settings={settings}
            repositories={repositories}
            dataDirPath={dataDirPath}
            defaultInstallDir={defaultInstallDir}
            defaultMinecraftDirs={defaultMinecraftDirs}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            initialCategory={settingsInitialCategory}
            isMobile={isMobile}
            onClose={() => {
              setShowSettings(false);
              if (isMobile) setMobileTab("home");
            }}
            onReopenOnboarding={() => setReopenOnboarding(true)}
            onSave={handleSaveSettings}
            onLanguageChange={(lang) => void handleLanguageChange(lang)}
            onRepoUpdated={handleRepoUpdated}
            onAppearanceChange={handleAppearanceChange}
            onSyncStatusChange={(next) => {
              syncStatusRef.current = next;
              setSyncStatus(next);
              if (!next.connected || !next.auto_sync) {
                window.clearTimeout(autoSyncTimerRef.current);
              }
            }}
            onSyncNow={() => runSyncNow({ silent: false })}
            onNotify={(kind, title, message) =>
              pushToast({ kind, title, message })
            }
          />
        ) : showExplore ? (
          <ExploreView
            repositories={repositories}
            hasCurseForgeApiKey={Boolean(
              settings.providerTokens.curseforge?.trim(),
            )}
            onAddSearchResult={handleAddFromExplore}
            onOpenSecuritySettings={() => {
              setSettingsInitialCategory("security");
              setShowExplore(false);
              setShowSettings(true);
            }}
          />
        ) : selectedRepo ? (
          isMobile ? (
            <div className="mobile-detail-enter" key={selectedRepo.id}>
              <RepoDetail
                repo={selectedRepo}
                isChecking={checkingId === selectedRepo.id || isCheckingAll}
                statusMessage={statusByRepo[selectedRepo.id] ?? null}
                errorMessage={errorByRepo[selectedRepo.id] ?? null}
                activeDownload={activeDownloads[selectedRepo.id] ?? null}
                isMobile={isMobile}
                isAndroid={isAndroid}
                onCheckUpdates={(id) => void handleCheckUpdates(id)}
                onEditRepo={(repo) => setEditingRepo(repo)}
                onRemoveRepo={(id) => void handleRemoveRepo(id)}
                onSetInstalledVersion={(id, ver) =>
                  void handleSetInstalledVersion(id, ver)
                }
                onDownloadAsset={(repo, tag, asset) =>
                  void handleDownloadAsset(repo, tag, asset)
                }
                onCancelDownload={(downloadId) =>
                  void handleCancelDownload(downloadId)
                }
                onOpenFolder={(id) => void handleOpenFolder(id)}
                onLaunchPort={(repo) => void handleLaunchPort(repo)}
                onConfigureExecutable={(repo) =>
                  setExecModal({ repo, launchAfterSave: false })
                }
                onRepoUpdated={handleRepoUpdated}
                hasVirusTotalApiKey={Boolean(settings.virustotalApiKey?.trim())}
                checksumByAsset={checksumByAsset}
                completedModpack={completedModpackByRepo[selectedRepo.id] ?? null}
                onDismissModpackBanner={() =>
                  setCompletedModpackByRepo((prev) => {
                    const next = { ...prev };
                    delete next[selectedRepo.id];
                    return next;
                  })
                }
                onOpenDownloadedFile={(filePath) =>
                  void handleOpenDownloadedFile(filePath)
                }
                onOpenSettings={() => {
                  setSettingsInitialCategory("security");
                  setShowSettings(true);
                }}
              />
            </div>
          ) : (
            <RepoDetail
              key={selectedRepo.id}
              repo={selectedRepo}
              isChecking={checkingId === selectedRepo.id || isCheckingAll}
              statusMessage={statusByRepo[selectedRepo.id] ?? null}
              errorMessage={errorByRepo[selectedRepo.id] ?? null}
              activeDownload={activeDownloads[selectedRepo.id] ?? null}
              isMobile={isMobile}
              isAndroid={isAndroid}
              onCheckUpdates={(id) => void handleCheckUpdates(id)}
              onEditRepo={(repo) => setEditingRepo(repo)}
              onRemoveRepo={(id) => void handleRemoveRepo(id)}
              onSetInstalledVersion={(id, ver) =>
                void handleSetInstalledVersion(id, ver)
              }
              onDownloadAsset={(repo, tag, asset) =>
                void handleDownloadAsset(repo, tag, asset)
              }
              onCancelDownload={(downloadId) =>
                void handleCancelDownload(downloadId)
              }
              onOpenFolder={(id) => void handleOpenFolder(id)}
              onLaunchPort={(repo) => void handleLaunchPort(repo)}
              onConfigureExecutable={(repo) =>
                setExecModal({ repo, launchAfterSave: false })
              }
              onRepoUpdated={handleRepoUpdated}
              hasVirusTotalApiKey={Boolean(settings.virustotalApiKey?.trim())}
              checksumByAsset={checksumByAsset}
              completedModpack={completedModpackByRepo[selectedRepo.id] ?? null}
              onDismissModpackBanner={() =>
                setCompletedModpackByRepo((prev) => {
                  const next = { ...prev };
                  delete next[selectedRepo.id];
                  return next;
                })
              }
              onOpenDownloadedFile={(filePath) =>
                void handleOpenDownloadedFile(filePath)
              }
              onOpenSettings={() => {
                setSettingsInitialCategory("security");
                setShowSettings(true);
              }}
            />
          )
        ) : isMobile && mobileTab === "projects" ? (
          <Sidebar
            repositories={repositories}
            selectedId={selectedId}
            searchQuery={searchQuery}
            isHome={isHome}
            showExplore={showExplore}
            showSettings={showSettings}
            isCheckingAll={isCheckingAll}
            syncConnected={Boolean(syncStatus?.connected)}
            isSyncing={isSyncing}
            isMobileView
            onSearchChange={setSearchQuery}
            onOpenHome={openHome}
            onSelectRepo={openRepo}
            onReorderRepos={(orderedIds) => void handleReorderRepos(orderedIds)}
            onOpenExplore={() => {
              setShowExplore(true);
              setShowSettings(false);
            }}
            onOpenAddModal={() => setShowAddModal(true)}
            onOpenSettings={() => {
              setSettingsInitialCategory("general");
              setShowExplore(false);
              setShowSettings(true);
            }}
            onCheckAll={() => void handleCheckAll()}
            onSyncNow={() => void runSyncNow({ silent: false })}
          />
        ) : (
          <HomeView
            repositories={repositories}
            recentRepoIds={recentRepoIds}
            isCheckingAll={isCheckingAll}
            syncStatus={syncStatus}
            isSyncing={isSyncing}
            isMobile={isMobile}
            onCheckAll={() => void handleCheckAll()}
            onOpenExplore={() => {
              setShowExplore(true);
              setShowSettings(false);
              if (isMobile) setMobileTab("explore");
            }}
            onOpenAddModal={() => setShowAddModal(true)}
            onOpenRepo={openRepo}
            onOpenSyncSettings={() => {
              setSettingsInitialCategory("account");
              setShowExplore(false);
              setShowSettings(true);
              if (isMobile) setMobileTab("settings");
            }}
            onSyncNow={() => void runSyncNow({ silent: false })}
          />
        )}
      </main>

      {showAddModal && (
        <AddRepoModal
          isMobile={isMobile}
          onClose={() => setShowAddModal(false)}
          onOpenExplore={() => {
            setShowAddModal(false);
            setShowSettings(false);
            setShowExplore(true);
            if (isMobile) setMobileTab("explore");
          }}
          onSubmit={handleAddRepo}
        />
      )}

      {editingRepo && (
        <AddRepoModal
          initialRepo={editingRepo}
          isMobile={isMobile}
          onClose={() => setEditingRepo(null)}
          onSubmit={(payload) => handleEditRepo(editingRepo, payload)}
        />
      )}

      {((settingsLoaded && !settings.themeOnboardingCompleted) ||
        reopenOnboarding) && (
        <ThemeOnboardingModal
          selectedLanguage={language}
          selectedPresetId={settings.appearance.presetId}
          onSelectLanguage={handleOnboardingSelectLanguage}
          onSelectPreset={handleOnboardingSelectPreset}
          onConfirm={handleOnboardingConfirm}
          onClose={
            reopenOnboarding ? () => setReopenOnboarding(false) : undefined
          }
        />
      )}

      {downloadSetupModal && (
        <DownloadSetupModal
          repoAlias={downloadSetupModal.repo.alias}
          repoName={downloadSetupModal.repo.repo}
          assetName={downloadSetupModal.asset.name}
          customInstallDir={downloadSetupModal.repo.customInstallDir}
          resolvedTargetDir={downloadSetupModal.resolvedTargetDir}
          isMinecraft={isMinecraftProvider(downloadSetupModal.repo.provider)}
          isMobile={isMobile}
          initialBaseDir={settings.baseInstallDir}
          defaultInstallDir={defaultInstallDir}
          initialAutoExtractZip={settings.autoExtractZip}
          initialDeleteZipAfterExtract={settings.deleteZipAfterExtract}
          onConfirm={handleDownloadSetupConfirm}
          onClose={() => setDownloadSetupModal(null)}
        />
      )}

      {conflictModal && (
        <InstallConflictModal
          repoAlias={conflictModal.repo.alias}
          assetName={conflictModal.asset.name}
          releaseTag={conflictModal.releaseTag}
          installPath={conflictModal.installPath}
          currentVersion={conflictModal.currentVersion}
          onClose={() => setConflictModal(null)}
          onSelect={(strategy) => {
            const payload = conflictModal;
            setConflictModal(null);
            void startDownload(
              payload.repo,
              payload.releaseTag,
              payload.asset,
              strategy,
            );
          }}
        />
      )}

      {!isMobile && (
        <footer className="status-bar">
          <span>
            <span className="mono">{repositories.length}</span>{" "}
            {repositories.length === 1
              ? t("statusBar.trackedOne")
              : t("statusBar.trackedMany")}
          </span>
          {pendingUpdatesCount > 0 && (
            <>
              <span className="status-bar-sep">·</span>
              <span>
                <span className="mono">{pendingUpdatesCount}</span>{" "}
                {pendingUpdatesCount === 1
                  ? t("statusBar.withUpdateOne")
                  : t("statusBar.withUpdateMany")}
              </span>
            </>
          )}
        </footer>
      )}

      {isMobile && (
        <MobileBottomNav
          activeTab={effectiveMobileTab}
          pendingUpdatesCount={pendingUpdatesCount}
          onSelectTab={handleSelectMobileTab}
        />
      )}

      <ToastHost toasts={toasts} onDismiss={dismissToast} />

      {checksumMismatchModal && (
        <ChecksumMismatchModal
          repoAlias={checksumMismatchModal.repo.alias}
          assetName={checksumMismatchModal.asset.name}
          releaseTag={checksumMismatchModal.releaseTag}
          expected={checksumMismatchModal.expected}
          actual={checksumMismatchModal.actual}
          algorithm={checksumMismatchModal.algorithm}
          onDiscard={handleDiscardMismatch}
          onContinue={handleContinueMismatch}
        />
      )}

      {!isMobile && execModal && (
        <SelectExecutableModal
          repoId={execModal.repo.id}
          repoAlias={execModal.repo.alias}
          currentExecutable={execModal.repo.executablePath}
          installPath={execModal.repo.installPath}
          launchAfterSave={execModal.launchAfterSave}
          onSave={handleSaveExecutable}
          onClose={() => setExecModal(null)}
        />
      )}
      </div>
    </div>
  );
}

export default App;
