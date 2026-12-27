import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/tauri";
import portdockLogo from "./assets/portdock-icon.svg";
import { useAppPause } from "./hooks/useAppPause";
import { useToasts } from "./hooks/useToasts";
import { applyAppearance, normalizeAppearance } from "./theme/theme";
import { ToastHost } from "./components/ToastHost";
import { AddRepoModal } from "./components/AddRepoModal";
import {
  DownloadSetupModal,
  type DownloadSetupPrefs,
} from "./components/DownloadSetupModal";
import { InstallConflictModal } from "./components/InstallConflictModal";
import { RepoDetail } from "./components/RepoDetail";
import { SelectExecutableModal } from "./components/SelectExecutableModal";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { ThemeOnboardingModal } from "./components/ThemeOnboardingModal";
import type {
  AppearanceSettings,
  AppSettings,
  AssetInfo,
  DownloadProgressEvent,
  InstallStrategy,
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
}

interface ExecModalState {
  repo: TrackedRepo;
  launchAfterSave: boolean;
}

function generateDownloadId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `dl-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function App() {
  const [repositories, setRepositories] = useState<TrackedRepo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingRepo, setEditingRepo] = useState<TrackedRepo | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    githubToken: null,
    virustotalApiKey: null,
    baseInstallDir: null,
    autoExtractZip: true,
    deleteZipAfterExtract: true,
    themeOnboardingCompleted: false,
    downloadSetupCompleted: false,
    closeToTray: true,
    minimizeToTray: false,
    backgroundCheckEnabled: true,
    checkIntervalMinutes: 60,
    notificationsEnabled: true,
    appearance: normalizeAppearance(null),
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();
  const appearanceSaveTimer = useRef<number | undefined>(undefined);
  const downloadClearTimers = useRef<Map<string, number>>(new Map());

  // Pause every CSS animation while the window is hidden in the tray.
  useAppPause();

  // Live theme: updates the CSS variables of theme.css whenever appearance changes.
  useEffect(() => {
    applyAppearance(settings.appearance);
  }, [settings.appearance]);
  const [dataDirPath, setDataDirPath] = useState("");
  const [defaultInstallDir, setDefaultInstallDir] = useState("");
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
  const [conflictModal, setConflictModal] = useState<ConflictModalState | null>(
    null,
  );
  const [downloadSetupModal, setDownloadSetupModal] =
    useState<DownloadSetupModalState | null>(null);
  const [execModal, setExecModal] = useState<ExecModalState | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [repos, loadedSettings, dirPath, defInstallDir] =
          await Promise.all([
            api.listRepositories(),
            api.getSettings(),
            api.getDataDirPath(),
            api.getDefaultInstallDir(),
          ]);
        setRepositories(repos);
        setSettings({
          ...loadedSettings,
          appearance: normalizeAppearance(loadedSettings.appearance),
        });
        setSettingsLoaded(true);
        setDataDirPath(dirPath);
        setDefaultInstallDir(defInstallDir);
        if (repos.length > 0) {
          setSelectedId(repos[0].id);
        }
      } catch (err) {
        setGlobalError(
          typeof err === "string"
            ? err
            : "Error al inicializar los datos locales de PortDock.",
        );
      }
    }
    void bootstrap();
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
          title: "Nueva actualización",
          message: `${event.alias} ${event.version} ya está disponible.`,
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
  }, [pushToast]);

  useEffect(() => {
    const timers = downloadClearTimers.current;
    return () => {
      window.clearTimeout(appearanceSaveTimer.current);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    api
      .onDownloadProgress((event) => {
        setActiveDownloads((prev) => {
          if (event.stage === "cancelled" || event.stage === "error") {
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

  async function handleAddRepo(payload: {
    input: string;
    alias: string;
    provider: string;
    baseUrl: string;
  }) {
    const created = await api.addRepository(
      payload.input,
      payload.alias,
      payload.provider,
      payload.baseUrl,
    );
    setRepositories((prev) => [...prev, created]);
    setSelectedId(created.id);
    setShowSettings(false);
    setGlobalError(null);

    await handleCheckUpdates(created.id);
  }

  async function handleEditRepo(
    repo: TrackedRepo,
    payload: {
      input: string;
      alias: string;
      provider: string;
      baseUrl: string;
    },
  ) {
    const updated = await api.updateRepository(
      repo.id,
      payload.input,
      payload.alias,
      payload.provider,
      payload.baseUrl,
    );
    const coordinatesChanged =
      updated.provider !== repo.provider ||
      updated.baseUrl.toLowerCase() !== repo.baseUrl.toLowerCase() ||
      updated.owner.toLowerCase() !== repo.owner.toLowerCase() ||
      updated.repo.toLowerCase() !== repo.repo.toLowerCase();

    setRepositories((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r)),
    );
    setGlobalError(null);

    if (coordinatesChanged) {
      await handleCheckUpdates(updated.id);
    }
  }

  async function handleRemoveRepo(id: string) {
    try {
      await api.removeRepository(id);
      setRepositories((prev) => {
        const next = prev.filter((r) => r.id !== id);
        if (selectedId === id) {
          setSelectedId(next.length > 0 ? next[0].id : null);
        }
        return next;
      });
    } catch (err) {
      setGlobalError(
        typeof err === "string" ? err : "No se pudo eliminar el repositorio.",
      );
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
      setStatusByRepo((prev) => ({
        ...prev,
        [id]: response.notModified
          ? "Sin cambios (304 Not Modified — ETag caché sin consumir rate limit)."
          : `Actualizado: ${response.repo.cachedReleases.length} release(s) obtenidas.`,
      }));
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [id]:
          typeof err === "string"
            ? err
            : "Error al consultar actualizaciones.",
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
          nextErrors[item.id] = item.error;
        } else if (item.notModified) {
          nextStatus[item.id] =
            "Sin cambios (304 Not Modified — ETag caché sin consumir rate limit).";
        } else if (item.repo) {
          nextStatus[item.id] =
            `Actualizado: ${item.repo.cachedReleases.length} release(s) obtenidas.`;
        }
      }
      setStatusByRepo((prev) => ({ ...prev, ...nextStatus }));
      setErrorByRepo((prev) => ({ ...prev, ...nextErrors }));
    } catch (err) {
      setGlobalError(
        typeof err === "string"
          ? err
          : "No se pudieron actualizar los repositorios.",
      );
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
        [id]:
          typeof err === "string"
            ? err
            : "No se pudo actualizar la versión instalada.",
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
        message: "Iniciando descarga...",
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
      setRepositories((prev) =>
        prev.map((r) => (r.id === repo.id ? result.repo : r)),
      );
      const backupNote = result.backupPath
        ? ` Backup guardado en ${result.backupPath}.`
        : "";
      const summary = result.extracted
        ? `Instalado ${releaseTag} en ${result.installPath} (ZIP descomprimido).${backupNote}`
        : `Guardado ${releaseTag} en ${result.installPath}.${backupNote}`;
      setStatusByRepo((prev) => ({
        ...prev,
        [repo.id]: summary,
      }));
      pushToast({
        kind: "success",
        title: "Descarga completada",
        message: `${repo.alias} ${releaseTag} instalado correctamente.`,
      });
      // Show the card's completed state briefly, then remove it.
      setActiveDownloads((prev) => {
        const current = prev[repo.id];
        if (!current) return prev;
        return {
          ...prev,
          [repo.id]: { ...current, stage: "completed", percentage: 100 },
        };
      });
      scheduleCompletedClear(repo.id);
    } catch (err) {
      const msg =
        typeof err === "string"
          ? err
          : "Error durante la descarga o instalación.";
      if (msg.toLowerCase().includes("cancelada")) {
        setStatusByRepo((prev) => ({ ...prev, [repo.id]: msg }));
      } else {
        setErrorByRepo((prev) => ({ ...prev, [repo.id]: msg }));
        pushToast({
          kind: "error",
          title: "Falló la descarga",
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
      const info = await api.checkExistingInstallation(repo.id);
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
        [repo.id]:
          typeof err === "string"
            ? err
            : "No se pudo verificar la carpeta de instalación.",
      }));
    }
  }

  async function handleDownloadAsset(
    repo: TrackedRepo,
    releaseTag: string,
    asset: AssetInfo,
  ) {
    if (!settings.downloadSetupCompleted) {
      setDownloadSetupModal({ repo, releaseTag, asset });
      return;
    }
    await proceedWithDownload(repo, releaseTag, asset);
  }

  async function handleDownloadSetupConfirm(prefs: DownloadSetupPrefs) {
    if (!downloadSetupModal) return;
    const payload = downloadSetupModal;
    await handleSaveSettings({
      ...settings,
      baseInstallDir: prefs.baseInstallDir,
      autoExtractZip: prefs.autoExtractZip,
      deleteZipAfterExtract: prefs.deleteZipAfterExtract,
      downloadSetupCompleted: prefs.rememberPreferences,
    });
    setDownloadSetupModal(null);
    await proceedWithDownload(payload.repo, payload.releaseTag, payload.asset);
  }

  async function handleCancelDownload(downloadId: string) {
    try {
      await api.cancelDownload(downloadId);
    } catch (err) {
      setGlobalError(
        typeof err === "string" ? err : "No se pudo cancelar la descarga.",
      );
    }
  }

  async function handleOpenFolder(id: string) {
    setErrorByRepo((prev) => ({ ...prev, [id]: null }));
    try {
      await api.openRepoFolder(id);
    } catch (err) {
      setErrorByRepo((prev) => ({
        ...prev,
        [id]:
          typeof err === "string" ? err : "No se pudo abrir la carpeta.",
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
      const msg =
        typeof err === "string" ? err : "No se pudo ejecutar el port.";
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
          [repoId]:
            typeof err === "string" ? err : "No se pudo ejecutar el port.",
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

  function handleAppearanceChange(next: AppearanceSettings) {
    setSettings((prev) => ({ ...prev, appearance: next }));
    window.clearTimeout(appearanceSaveTimer.current);
    appearanceSaveTimer.current = window.setTimeout(() => {
      api.saveAppearance(next).catch((err) => {
        pushToast({
          kind: "error",
          title: "No se pudo guardar el tema",
          message: typeof err === "string" ? err : undefined,
        });
      });
    }, 350);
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
        themeOnboardingCompleted: true,
      });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "No se pudo guardar la selección de tema",
        message: typeof err === "string" ? err : undefined,
      });
    }
  }

  return (
    <div className="app-shell">
      <Sidebar
        repositories={repositories}
        selectedId={selectedId}
        searchQuery={searchQuery}
        showSettings={showSettings}
        isCheckingAll={isCheckingAll}
        onSearchChange={setSearchQuery}
        onSelectRepo={(id) => {
          setSelectedId(id);
          setShowSettings(false);
        }}
        onOpenAddModal={() => setShowAddModal(true)}
        onOpenSettings={() => setShowSettings(true)}
        onCheckAll={() => void handleCheckAll()}
      />

      <main className="main-panel">
        {globalError && <div className="alert alert-error">{globalError}</div>}

        {showSettings ? (
          <SettingsView
            settings={settings}
            repositories={repositories}
            dataDirPath={dataDirPath}
            defaultInstallDir={defaultInstallDir}
            onSave={handleSaveSettings}
            onRepoUpdated={handleRepoUpdated}
            onAppearanceChange={handleAppearanceChange}
            onNotify={(kind, title, message) =>
              pushToast({ kind, title, message })
            }
          />
        ) : selectedRepo ? (
          <RepoDetail
            key={selectedRepo.id}
            repo={selectedRepo}
            isChecking={checkingId === selectedRepo.id || isCheckingAll}
            statusMessage={statusByRepo[selectedRepo.id] ?? null}
            errorMessage={errorByRepo[selectedRepo.id] ?? null}
            activeDownload={activeDownloads[selectedRepo.id] ?? null}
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
            onOpenSettings={() => setShowSettings(true)}
          />
        ) : (
          <section className="welcome-panel anim-rise">
            <img
              src={portdockLogo}
              alt="PortDock"
              className="welcome-logo"
              width={72}
              height={72}
            />
            <h1>Bienvenido a PortDock</h1>
            <p>
              Monitorea, descarga y gestiona releases open-source desde GitHub,
              GitLab, Codeberg y Gitea/Forgejo con caché ETag.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowAddModal(true)}
            >
              + Agregar tu primer repositorio
            </button>
          </section>
        )}
      </main>

      {showAddModal && (
        <AddRepoModal
          onClose={() => setShowAddModal(false)}
          onSubmit={handleAddRepo}
        />
      )}

      {editingRepo && (
        <AddRepoModal
          initialRepo={editingRepo}
          onClose={() => setEditingRepo(null)}
          onSubmit={(payload) => handleEditRepo(editingRepo, payload)}
        />
      )}

      {settingsLoaded && !settings.themeOnboardingCompleted && (
        <ThemeOnboardingModal
          selectedPresetId={settings.appearance.presetId}
          onSelectPreset={handleOnboardingSelectPreset}
          onConfirm={handleOnboardingConfirm}
        />
      )}

      {downloadSetupModal && (
        <DownloadSetupModal
          repoAlias={downloadSetupModal.repo.alias}
          repoName={downloadSetupModal.repo.repo}
          assetName={downloadSetupModal.asset.name}
          customInstallDir={downloadSetupModal.repo.customInstallDir}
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

      <footer className="status-bar">
        <span>
          <span className="mono">{repositories.length}</span>{" "}
          {repositories.length === 1
            ? "repositorio en seguimiento"
            : "repositorios en seguimiento"}
        </span>
        {repositories.some((r) => r.hasUpdate) && (
          <>
            <span className="status-bar-sep">·</span>
            <span>
              <span className="mono">
                {repositories.filter((r) => r.hasUpdate).length}
              </span>{" "}
              con actualización disponible
            </span>
          </>
        )}
      </footer>

      <ToastHost toasts={toasts} onDismiss={dismissToast} />

      {execModal && (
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
  );
}

export default App;
