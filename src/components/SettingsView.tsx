import { useEffect, useState, type FormEvent } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Globe,
  RotateCcw,
  Save,
  Shield,
  Trash2,
} from "lucide-react";
import { api } from "../api/tauri";
import { useI18n, type Language } from "../i18n";
import { localizeBackendError } from "../i18n/errors";
import type { AppearanceSettings, AppSettings, TrackedRepo } from "../types";
import { AppearancePanel } from "./AppearancePanel";

interface SettingsViewProps {
  settings: AppSettings;
  repositories: TrackedRepo[];
  dataDirPath: string;
  defaultInstallDir: string;
  onSave: (settings: AppSettings) => Promise<void>;
  onLanguageChange: (language: Language) => void;
  onRepoUpdated: (repo: TrackedRepo) => void;
  onAppearanceChange: (appearance: AppearanceSettings) => void;
  onNotify: (kind: "success" | "error", title: string, message?: string) => void;
}

const INTERVAL_OPTIONS = [5, 15, 30, 60, 120, 360, 720, 1440];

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
  onLanguageChange,
  onRepoUpdated,
  onAppearanceChange,
  onNotify,
}: SettingsViewProps) {
  const { language, t } = useI18n();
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

  function formatInterval(minutes: number): string {
    if (minutes < 60) return t("settings.intervalMinutes", { count: minutes });
    if (minutes === 60) return t("settings.intervalHour");
    if (minutes % 60 === 0 && minutes < 1440) {
      return t("settings.intervalHours", { count: minutes / 60 });
    }
    if (minutes === 1440) return t("settings.intervalDay");
    return t("settings.intervalMinutes", { count: minutes });
  }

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
      onNotify("success", t("settings.savedToast"));
    } catch (err) {
      onNotify(
        "error",
        t("settings.saveErrorToast"),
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
        actual ? t("settings.autostartEnabled") : t("settings.autostartDisabled"),
        actual ? t("settings.autostartEnabledHint") : undefined,
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.autostartError"),
        localizeBackendError(err, t, "settings.autostartError"),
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
        typeof err === "string" ? err : t("settings.pickDirError"),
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
      onNotify("success", t("settings.customDirSaved"), repo.alias);
    } catch (err) {
      onNotify(
        "error",
        t("settings.customDirError"),
        typeof err === "string" ? err : undefined,
      );
    }
  }

  async function handleResetRepoDir(repo: TrackedRepo) {
    try {
      const updated = await api.setRepoCustomInstallDir(repo.id, null);
      onRepoUpdated(updated);
      onNotify("success", t("settings.customDirRestored"), repo.alias);
    } catch (err) {
      onNotify(
        "error",
        t("settings.customDirRestoreError"),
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
      setFeedback(t("settings.savedLocalFeedback"));
    } catch (err) {
      setError(
        typeof err === "string" ? err : t("settings.saveSettingsError"),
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
      setFeedback(t("settings.tokenClearedFeedback"));
    } catch (err) {
      setError(
        typeof err === "string" ? err : t("settings.tokenClearError"),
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
          ? t("settings.vtSavedToast")
          : t("settings.vtClearedToast"),
      );
    } catch (err) {
      onNotify(
        "error",
        t("settings.vtSaveError"),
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
      onNotify("success", t("settings.vtClearedToast"));
    } catch (err) {
      onNotify(
        "error",
        t("settings.vtClearError"),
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
          <h1>{t("settings.title")}</h1>
          <p className="detail-slug">{t("settings.subtitle")}</p>
        </div>
      </header>

      <div className="settings-card">
        <div className="settings-card-title-row">
          <Globe size={16} />
          <h2>{t("settings.languageTitle")}</h2>
        </div>
        <div className="switch-row">
          <span className="switch-text">
            <strong>{t("settings.languageTitle")}</strong>
            <small>{t("settings.languageDesc")}</small>
          </span>
          <div
            className="segmented-control"
            role="radiogroup"
            aria-label={t("settings.languageAria")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={language === "es"}
              className={`segmented-btn ${language === "es" ? "active" : ""}`}
              onClick={() => {
                if (language !== "es") onLanguageChange("es");
              }}
            >
              Español
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={language === "en"}
              className={`segmented-btn ${language === "en" ? "active" : ""}`}
              onClick={() => {
                if (language !== "en") onLanguageChange("en");
              }}
            >
              English
            </button>
          </div>
        </div>
      </div>

      <AppearancePanel
        appearance={settings.appearance}
        onChange={onAppearanceChange}
      />

      <div className="settings-card">
        <h2>{t("settings.trayTitle")}</h2>
        <p className="settings-description">{t("settings.trayDesc")}</p>

        <SwitchRow
          title={t("settings.closeToTrayTitle")}
          description={t("settings.closeToTrayDesc")}
          checked={settings.closeToTray}
          onChange={(value) => void patchSettings({ closeToTray: value })}
        />
        <SwitchRow
          title={t("settings.minimizeToTrayTitle")}
          description={t("settings.minimizeToTrayDesc")}
          checked={settings.minimizeToTray}
          onChange={(value) => void patchSettings({ minimizeToTray: value })}
        />
        <SwitchRow
          title={t("settings.bgCheckTitle")}
          description={t("settings.bgCheckDesc")}
          checked={settings.backgroundCheckEnabled}
          onChange={(value) =>
            void patchSettings({ backgroundCheckEnabled: value })
          }
        />
        <label className="switch-row">
          <span className="switch-text">
            <strong>{t("settings.intervalTitle")}</strong>
            <small>{t("settings.intervalDesc")}</small>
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
          title={t("settings.notificationsTitle")}
          description={t("settings.notificationsDesc")}
          checked={settings.notificationsEnabled}
          onChange={(value) =>
            void patchSettings({ notificationsEnabled: value })
          }
        />
        <SwitchRow
          title={t("settings.autostartTitle")}
          description={t("settings.autostartDesc")}
          checked={autostart}
          disabled={autostartBusy}
          onChange={(value) => void handleAutostart(value)}
        />
      </div>

      <form onSubmit={handleSubmit} className="settings-stack">
        <div className="settings-card">
          <h2>{t("settings.downloadsTitle")}</h2>
          <p className="settings-description">
            {t("settings.downloadsDescBefore")}
            <code>&lt;base&gt;/&lt;repo&gt;/</code>
            {t("settings.downloadsDescMid")}
            <code>{defaultInstallDir || "Desktop/PortDock_Ports"}</code>.
          </p>

          <label className="field">
            <span>{t("settings.baseDirLabel")}</span>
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
                {t("common.browse")}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => void handleResetBaseDir()}
                title={t("settings.resetDefaultDir")}
                aria-label={t("settings.resetDefaultDir")}
                disabled={!baseInstallDir}
              >
                <RotateCcw size={15} />
              </button>
            </div>
          </label>

          <SwitchRow
            title={t("settings.autoExtractTitle")}
            description={t("settings.autoExtractDesc")}
            checked={settings.autoExtractZip}
            onChange={(value) => void patchSettings({ autoExtractZip: value })}
          />
          <SwitchRow
            title={t("settings.deleteZipTitle")}
            description={t("settings.deleteZipDesc")}
            checked={settings.deleteZipAfterExtract}
            disabled={!settings.autoExtractZip}
            onChange={(value) =>
              void patchSettings({ deleteZipAfterExtract: value })
            }
          />
          <SwitchRow
            title={t("settings.askBeforeDownloadTitle")}
            description={t("settings.askBeforeDownloadDesc")}
            checked={!settings.downloadSetupCompleted}
            onChange={(value) =>
              void patchSettings({ downloadSetupCompleted: !value })
            }
          />

          <div className="repo-dir-section">
            <h3>{t("settings.customDirsTitle")}</h3>
            <p className="field-hint">{t("settings.customDirsDesc")}</p>
            {repositories.length === 0 ? (
              <p className="field-hint">{t("settings.customDirsEmpty")}</p>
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
                              {t("settings.customDirBadge")}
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
                          {t("common.browse")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => void handleResetRepoDir(repo)}
                          title={t("settings.useBaseDir")}
                          aria-label={t("settings.restoreBaseDirAria", {
                            alias: repo.alias,
                          })}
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
          <h2>{t("settings.patTitle")}</h2>
          <p className="settings-description">
            {t("settings.patDescBefore")}
            <code>304 Not Modified</code>
            {t("settings.patDescAfter")}
          </p>

          <label className="field">
            <span>{t("settings.patLabel")}</span>
            <div className="token-input-row">
              <input
                type={showToken ? "text" : "password"}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t("settings.patPlaceholder")}
                autoComplete="off"
              />
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setShowToken((prev) => !prev)}
                aria-label={
                  showToken ? t("settings.hideToken") : t("settings.showToken")
                }
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>

          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} />
              {saving ? t("common.saving") : t("settings.saveSettings")}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void handleClearToken()}
              disabled={saving || !token}
            >
              <Trash2 size={15} />
              {t("settings.clearToken")}
            </button>
          </div>
        </div>

        {feedback && <p className="alert alert-info">{feedback}</p>}
        {error && <p className="alert alert-error">{error}</p>}
      </form>

      <div className="settings-card">
        <div className="settings-card-title-row">
          <Shield size={16} />
          <h2>{t("settings.vtTitle")}</h2>
        </div>
        <p className="settings-description">
          {t("settings.vtDescBefore")}
          <strong>{t("settings.vtDescLimit")}</strong>
          {t("settings.vtDescMid")}
          <code>x-apikey</code>.{" "}
          <button
            type="button"
            className="vt-external-link"
            onClick={() =>
              void api.openExternalUrl("https://www.virustotal.com/gui/my-apikey")
            }
          >
            {t("settings.vtGetFreeKey")}
            <ExternalLink size={12} />
          </button>
        </p>

        <label className="field">
          <span>{t("settings.vtKeyLabel")}</span>
          <div className="token-input-row">
            <input
              type={showVtKey ? "text" : "password"}
              value={vtApiKey}
              onChange={(e) => setVtApiKey(e.target.value)}
              placeholder={t("settings.vtKeyPlaceholder")}
              autoComplete="off"
            />
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setShowVtKey((prev) => !prev)}
              aria-label={
                showVtKey ? t("settings.hideKey") : t("settings.showKey")
              }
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
            {vtSaving ? t("common.saving") : t("common.save")}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleClearVtKey()}
            disabled={vtSaving || !vtApiKey}
          >
            <Trash2 size={15} />
            {t("common.clear")}
          </button>
        </div>
      </div>

      <div className="settings-card">
        <h2>{t("settings.dataDirTitle")}</h2>
        <p className="settings-description">
          {t("settings.dataDirDescBefore")}
          <code>portdock_state.json</code>
          {t("settings.dataDirDescAfter")}
        </p>
        <div className="path-box">
          <Folder size={15} />
          <code>{dataDirPath || t("settings.resolvingPath")}</code>
        </div>
      </div>
    </section>
  );
}
