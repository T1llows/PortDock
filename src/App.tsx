import { useEffect, useState } from "react";
import { api } from "./api/tauri";
import { AddRepoModal } from "./components/AddRepoModal";
import { RepoDetail } from "./components/RepoDetail";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import type { AppSettings, TrackedRepo } from "./types";

export function App() {
  const [repositories, setRepositories] = useState<TrackedRepo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({ githubToken: null });
  const [dataDirPath, setDataDirPath] = useState("");
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [statusByRepo, setStatusByRepo] = useState<Record<string, string | null>>({});
  const [errorByRepo, setErrorByRepo] = useState<Record<string, string | null>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);

  useEffect(() => {
    async function bootstrap() {
      try {
        const [repos, loadedSettings, dirPath] = await Promise.all([
          api.listRepositories(),
          api.getSettings(),
          api.getDataDirPath(),
        ]);
        setRepositories(repos);
        setSettings(loadedSettings);
        setDataDirPath(dirPath);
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

  const selectedRepo = repositories.find((r) => r.id === selectedId) ?? null;

  async function handleAddRepo(input: string, alias: string, provider: string) {
    const created = await api.addRepository(input, alias, provider);
    setRepositories((prev) => [...prev, created]);
    setSelectedId(created.id);
    setShowSettings(false);
    setGlobalError(null);

    // Trigger initial release fetch after adding.
    await handleCheckUpdates(created.id);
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

  async function handleSaveSettings(nextSettings: AppSettings) {
    const saved = await api.saveSettings(nextSettings);
    setSettings(saved);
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
            dataDirPath={dataDirPath}
            onSave={handleSaveSettings}
          />
        ) : selectedRepo ? (
          <RepoDetail
            repo={selectedRepo}
            isChecking={checkingId === selectedRepo.id || isCheckingAll}
            statusMessage={statusByRepo[selectedRepo.id] ?? null}
            errorMessage={errorByRepo[selectedRepo.id] ?? null}
            onCheckUpdates={(id) => void handleCheckUpdates(id)}
            onRemoveRepo={(id) => void handleRemoveRepo(id)}
            onSetInstalledVersion={(id, ver) =>
              void handleSetInstalledVersion(id, ver)
            }
          />
        ) : (
          <section className="welcome-panel">
            <h1>Bienvenido a PortDock</h1>
            <p>
              Monitorea y gestiona releases de tus proyectos y ports desde una
              interfaz limpia con caché ETag y soporte modular para proveedores.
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
          onAdd={handleAddRepo}
        />
      )}
    </div>
  );
}

export default App;
