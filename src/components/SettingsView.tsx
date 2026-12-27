import { useEffect, useState, type FormEvent } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  RotateCcw,
  Save,
  Shield,
  Trash2,
} from "lucide-react";
import { api } from "../api/tauri";
import type { AppearanceSettings, AppSettings, TrackedRepo } from "../types";
import { AppearancePanel } from "./AppearancePanel";

interface SettingsViewProps {
  settings: AppSettings;
  repositories: TrackedRepo[];
  dataDirPath: string;
  defaultInstallDir: string;
  onSave: (settings: AppSettings) => Promise<void>;
  onRepoUpdated: (repo: TrackedRepo) => void;
  onAppearanceChange: (appearance: AppearanceSettings) => void;
  onNotify: (kind: "success" | "error", title: string, message?: string) => void;
}

const INTERVAL_OPTIONS = [5, 15, 30, 60, 120, 360, 720, 1440];

function formatInterval(minutes: number): string {
  if (minutes < 60) return `Cada ${minutes} minutos`;
  if (minutes === 60) return "Cada hora";
  if (minutes % 60 === 0 && minutes < 1440) return `Cada ${minutes / 60} horas`;
  if (minutes === 1440) return "Una vez al día";
  return `Cada ${minutes} minutos`;
}

interface SwitchRowProps {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

function SwitchRow({
  title,
  description,
  checked,
  disabled,
  onChange,
}: SwitchRowProps) {
  return (
    <label className={`switch-row ${disabled ? "is-disabled" : ""}`}>
      <span className="switch-text">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <span className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-thumb" aria-hidden="true" />
      </span>
    </label>
  );
}

export function SettingsView({
  settings,
  repositories,
  dataDirPath,
  defaultInstallDir,
  onSave,
  onRepoUpdated,
  onAppearanceChange,
  onNotify,
}: SettingsViewProps) {
  const [token, setToken] = useState(settings.githubToken ?? "");
  const [vtApiKey, setVtApiKey] = useState(settings.virustotalApiKey ?? "");
  const [baseInstallDir, setBaseInstallDir] = useState(
    settings.baseInstallDir ?? "",
  );
  const [showToken, setShowToken] = useState(false);
  const [showVtKey, setShowVtKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [vtSaving, setVtSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [autostart, setAutostart] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);

  // Only resync the form drafts when these specific fields change, so live
  // appearance updates never discard unsaved edits.
  useEffect(() => {
    setToken(settings.githubToken ?? "");
    setBaseInstallDir(settings.baseInstallDir ?? "");
  }, [settings.githubToken, settings.baseInstallDir]);

  useEffect(() => {
    setVtApiKey(settings.virustotalApiKey ?? "");
  }, [settings.virustotalApiKey]);

  useEffect(() => {
    api
      .getAutostart()
      .then(setAutostart)
      .catch(() => setAutostart(false));
  }, []);

  async function patchSettings(patch: Partial<AppSettings>) {
    try {
      await onSave({ ...settings, ...patch });
      onNotify("success", "Ajustes guardados");
    } catch (err) {
      onNotify(
        "error",
        "No se pudieron guardar los ajustes",
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleAutostart(enabled: boolean) {
    setAutostartBusy(true);
    try {
      const actual = await api.setAutostart(enabled);
      setAutostart(actual);
      onNotify(
        "success",
        actual ? "Inicio con el sistema activado" : "Inicio con el sistema desactivado",
        actual ? "PortDock arrancará directo en la bandeja." : undefined,
      );
    } catch (err) {
      onNotify(
        "error",
        "No se pudo cambiar el inicio con el sistema",
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setAutostartBusy(false);
    }
  }

  async function handleBrowseBaseDir() {
    setError(null);
    try {
      const picked = await api.pickDirectory(
        baseInstallDir.trim() || defaultInstallDir,
      );
      if (picked) {
        setBaseInstallDir(picked);
        await patchSettings({ baseInstallDir: picked });
      }
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : "No se pudo abrir el selector de carpeta.",
      );
    }
  }

  async function handleResetBaseDir() {
    setBaseInstallDir("");
    await patchSettings({ baseInstallDir: null });
  }

  async function handlePickRepoDir(repo: TrackedRepo) {
    try {
      const initialDir =
        repo.customInstallDir ||
        settings.baseInstallDir ||
        defaultInstallDir ||
        undefined;
      const picked = await api.pickDirectory(initialDir);
      if (!picked) return;
      const updated = await api.setRepoCustomInstallDir(repo.id, picked);
      onRepoUpdated(updated);
      onNotify("success", "Carpeta personalizada guardada", repo.alias);
    } catch (err) {
      onNotify(
        "error",
        "No se pudo guardar la carpeta personalizada",
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleResetRepoDir(repo: TrackedRepo) {
    try {
      const updated = await api.setRepoCustomInstallDir(repo.id, null);
      onRepoUpdated(updated);
      onNotify("success", "Carpeta restaurada al valor base", repo.alias);
    } catch (err) {
      onNotify(
        "error",
        "No se pudo restaurar la carpeta",
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await onSave({
        ...settings,
        githubToken: token.trim() || null,
        baseInstallDir: baseInstallDir.trim() || null,
      });
      setFeedback("Ajustes guardados localmente fuera del repositorio.");
    } catch (err) {
      setError(
        typeof err === "string" ? err : "No se pudieron guardar los ajustes.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleClearToken() {
    setToken("");
    setSaving(true);
    setFeedback(null);
    setError(null);
    try {
      await onSave({
        ...settings,
        githubToken: null,
        baseInstallDir: baseInstallDir.trim() || null,
      });
      setFeedback("Token eliminado.");
    } catch (err) {
      setError(
        typeof err === "string" ? err : "No se pudo eliminar el token.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveVtKey() {
    setVtSaving(true);
    try {
      const normalized = vtApiKey.trim() || null;
      await onSave({
        ...settings,
        virustotalApiKey: normalized,
      });
      onNotify(
        "success",
        normalized
          ? "API key de VirusTotal guardada"
          : "API key de VirusTotal eliminada",
      );
    } catch (err) {
      onNotify(
        "error",
        "No se pudo guardar la API key de VirusTotal",
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setVtSaving(false);
    }
  }

  async function handleClearVtKey() {
    setVtApiKey("");
    setVtSaving(true);
    try {
      await onSave({
        ...settings,
        virustotalApiKey: null,
      });
      onNotify("success", "API key de VirusTotal eliminada");
    } catch (err) {
      onNotify(
        "error",
        "No se pudo eliminar la API key de VirusTotal",
        typeof err === "string" ? err : undefined,
      );
    } finally {
      setVtSaving(false);
    }
  }

  return (
    <section className="detail-panel anim-rise">
      <header className="detail-header">
        <div>
          <h1>Ajustes</h1>
          <p className="detail-slug">
            Configuración de descargas, credenciales y persistencia local.
          </p>
        </div>
      </header>

      <AppearancePanel
        appearance={settings.appearance}
        onChange={onAppearanceChange}
      />

      <div className="settings-card">
        <h2>Segundo plano y bandeja</h2>
        <p className="settings-description">
          PortDock puede quedarse en la bandeja del sistema (iconos ocultos)
          usando solo el backend ligero de Rust, y avisarte con una
          notificación nativa cuando salga una nueva release.
        </p>

        <SwitchRow
          title="Cerrar a la bandeja"
          description="Al cerrar la ventana, PortDock se oculta en la bandeja en lugar de salir."
          checked={settings.closeToTray}
          onChange={(value) => void patchSettings({ closeToTray: value })}
        />
        <SwitchRow
          title="Minimizar a la bandeja"
          description="Al minimizar, la ventana desaparece de la barra de tareas y queda en la bandeja."
          checked={settings.minimizeToTray}
          onChange={(value) => void patchSettings({ minimizeToTray: value })}
        />
        <SwitchRow
          title="Buscar actualizaciones en segundo plano"
          description="Chequeo liviano con ETag (las respuestas 304 no consumen rate limit)."
          checked={settings.backgroundCheckEnabled}
          onChange={(value) =>
            void patchSettings({ backgroundCheckEnabled: value })
          }
        />
        <label className="switch-row">
          <span className="switch-text">
            <strong>Intervalo de comprobación</strong>
            <small>Cada cuánto consulta el backend en segundo plano.</small>
          </span>
          <span className="inline-field">
            <select
              value={settings.checkIntervalMinutes}
              disabled={!settings.backgroundCheckEnabled}
              onChange={(e) =>
                void patchSettings({
                  checkIntervalMinutes: Number(e.target.value),
                })
              }
            >
              {(INTERVAL_OPTIONS.includes(settings.checkIntervalMinutes)
                ? INTERVAL_OPTIONS
                : [...INTERVAL_OPTIONS, settings.checkIntervalMinutes].sort(
                    (a, b) => a - b,
                  )
              ).map((minutes) => (
                <option key={minutes} value={minutes}>
                  {formatInterval(minutes)}
                </option>
              ))}
            </select>
          </span>
        </label>
        <SwitchRow
          title="Notificaciones de escritorio"
          description="Muestra una notificación nativa al detectar una nueva release."
          checked={settings.notificationsEnabled}
          onChange={(value) =>
            void patchSettings({ notificationsEnabled: value })
          }
        />
        <SwitchRow
          title="Iniciar con el sistema"
          description="Arranca PortDock al iniciar sesión, directamente oculto en la bandeja."
          checked={autostart}
          disabled={autostartBusy}
          onChange={(value) => void handleAutostart(value)}
        />
      </div>
      <form onSubmit={handleSubmit} className="settings-stack">
        <div className="settings-card">
          <h2>Descargas e instalación</h2>
          <p className="settings-description">
            Carpeta base donde se extraerán los ports descargados. Cada
            repositorio se guarda en{" "}
            <code>&lt;carpeta-base&gt;/&lt;nombre-del-repositorio&gt;/</code>.
            Si dejas el campo vacío, se usa la ruta por defecto:{" "}
            <code>{defaultInstallDir || "Desktop/PortDock_Ports"}</code>.
          </p>

          <label className="field">
            <span>Carpeta base de instalación</span>
            <div className="token-input-row">
              <input
                type="text"
                value={baseInstallDir}
                onChange={(e) => setBaseInstallDir(e.target.value)}
                placeholder={defaultInstallDir || "Desktop/PortDock_Ports"}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleBrowseBaseDir()}
              >
                <FolderOpen size={15} />
                Examinar...
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => void handleResetBaseDir()}
                title="Restaurar carpeta por defecto"
                aria-label="Restaurar carpeta por defecto"
                disabled={!baseInstallDir}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          </label>

          <SwitchRow
            title="Descomprimir .zip automáticamente"
            description="Si está desactivado, los archivos descargados se guardan en la subcarpeta del repositorio sin extraer."
            checked={settings.autoExtractZip}
            onChange={(value) => void patchSettings({ autoExtractZip: value })}
          />
          <SwitchRow
            title="Borrar el .zip temporal tras descomprimir"
            description="Elimina el archivo comprimido cuando la extracción termina correctamente."
            checked={settings.deleteZipAfterExtract}
            disabled={!settings.autoExtractZip}
            onChange={(value) =>
              void patchSettings({ deleteZipAfterExtract: value })
            }
          />
          <SwitchRow
            title="Volver a preguntar antes de descargar"
            description="Muestra el diálogo de configuración rápida de descargas la próxima vez que descargues un asset."
            checked={!settings.downloadSetupCompleted}
            onChange={(value) =>
              void patchSettings({ downloadSetupCompleted: !value })
            }
          />

          <div className="repo-dir-section">
            <h3>Carpetas personalizadas por repositorio</h3>
            <p className="field-hint">
              Opcional: define una carpeta de destino específica (por ejemplo en
              otro disco) para un repositorio puntual.
            </p>
            {repositories.length === 0 ? (
              <p className="field-hint">
                Añade un repositorio para configurar una carpeta de destino
                personalizada.
              </p>
            ) : (
              <div className="repo-dir-list">
                {repositories.map((repo) => {
                  const effectiveBase =
                    settings.baseInstallDir?.trim() ||
                    defaultInstallDir ||
                    "Desktop/PortDock_Ports";
                  const sep = effectiveBase.includes("\\") ? "\\" : "/";
                  const displayPath =
                    repo.customInstallDir ??
                    `${effectiveBase}${effectiveBase.endsWith(sep) ? "" : sep}${repo.repo}`;
                  return (
                    <div key={repo.id} className="repo-dir-row">
                      <div className="repo-dir-info">
                        <div className="repo-dir-title">
                          <strong>{repo.alias}</strong>
                          <span className="field-hint">
                            {repo.owner}/{repo.repo}
                          </span>
                          {repo.customInstallDir && (
                            <span className="badge badge-latest">
                              Personalizada
                            </span>
                          )}
                        </div>
                        <code className="repo-dir-path" title={displayPath}>
                          {displayPath}
                        </code>
                      </div>
                      <div className="repo-dir-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handlePickRepoDir(repo)}
                        >
                          <FolderOpen size={14} />
                          Examinar...
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => void handleResetRepoDir(repo)}
                          title="Usar carpeta base"
                          aria-label={`Restaurar carpeta base para ${repo.alias}`}
                          disabled={!repo.customInstallDir}
                        >
                          <RotateCcw size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="settings-card">
          <h2>GitHub Personal Access Token (PAT)</h2>
          <p className="settings-description">
            Opcional. Aumenta el límite de peticiones de 60/hora a 5.000/hora y
            permite consultar releases de repositorios privados. Las respuestas{" "}
            <code>304 Not Modified</code> con ETag no consumen rate limit.
          </p>

          <label className="field">
            <span>Token (se guarda solo en tu equipo)</span>
            <div className="token-input-row">
              <input
                type={showToken ? "text" : "password"}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="ghp_... o github_pat_..."
                autoComplete="off"
              />
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={showToken ? "Ocultar token" : "Mostrar token"}
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>

          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} />
              {saving ? "Guardando..." : "Guardar ajustes"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleClearToken()}
              disabled={saving || !token}
            >
              <Trash2 size={15} />
              Limpiar token
            </button>
          </div>
        </div>

        {feedback && <p className="alert alert-info">{feedback}</p>}
        {error && <p className="alert alert-error">{error}</p>}
      </form>

      <div className="settings-card">
        <div className="settings-card-title-row">
          <Shield size={16} />
          <h2>Seguridad (VirusTotal)</h2>
        </div>
        <p className="settings-description">
          Opcional. Permite analizar un archivo antes de descargarlo mediante
          la API v3 de VirusTotal (solo cuando lo solicitas). El plan gratuito
          permite <strong>4 análisis/min y 500/día</strong>; los resultados se
          cachean localmente 24 h. Tu clave se guarda únicamente en tu equipo y
          solo se envía a VirusTotal en el encabezado <code>x-apikey</code>.{" "}
          <button
            type="button"
            className="vt-external-link"
            onClick={() =>
              void api.openExternalUrl("https://www.virustotal.com/gui/my-apikey")
            }
          >
            Obtener API key gratuita
            <ExternalLink size={12} />
          </button>
        </p>

        <label className="field">
          <span>API Key de VirusTotal</span>
          <div className="token-input-row">
            <input
              type={showVtKey ? "text" : "password"}
              value={vtApiKey}
              onChange={(e) => setVtApiKey(e.target.value)}
              placeholder="Pega tu API key de VirusTotal..."
              autoComplete="off"
            />
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setShowVtKey((prev) => !prev)}
              aria-label={showVtKey ? "Ocultar API key" : "Mostrar API key"}
            >
              {showVtKey ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>

        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleSaveVtKey()}
            disabled={vtSaving}
          >
            <Save size={15} />
            {vtSaving ? "Guardando..." : "Guardar"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleClearVtKey()}
            disabled={vtSaving || !vtApiKey}
          >
            <Trash2 size={15} />
            Limpiar
          </button>
        </div>
      </div>

      <div className="settings-card">
        <h2>Directorio de datos local</h2>
        <p className="settings-description">
          El archivo <code>portdock_state.json</code> se almacena en el
          directorio de datos de la aplicación del sistema operativo (nunca
          dentro del repositorio Git).
        </p>
        <div className="path-box">
          <Folder size={15} />
          <code>{dataDirPath || "Resolviendo ruta..."}</code>
        </div>
      </div>
    </section>
  );
}

