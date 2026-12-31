import { useState, type FormEvent } from "react";
import { Download, FolderOpen, RotateCcw, X } from "lucide-react";
import { api } from "../api/tauri";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n } from "../i18n";

export interface DownloadSetupPrefs {
  baseInstallDir: string | null;
  autoExtractZip: boolean;
  deleteZipAfterExtract: boolean;
  rememberPreferences: boolean;
  repoCustomInstallDir?: string | null;
}

interface DownloadSetupModalProps {
  repoAlias: string;
  repoName: string;
  assetName: string;
  customInstallDir: string | null;
  resolvedTargetDir?: string | null;
  isMinecraft?: boolean;
  isMobile?: boolean;
  initialBaseDir: string | null;
  defaultInstallDir: string;
  initialAutoExtractZip: boolean;
  initialDeleteZipAfterExtract: boolean;
  onConfirm: (prefs: DownloadSetupPrefs) => Promise<void>;
  onClose: () => void;
}

export function DownloadSetupModal({
  repoAlias,
  repoName,
  assetName,
  customInstallDir,
  resolvedTargetDir = null,
  isMinecraft = false,
  isMobile = false,
  initialBaseDir,
  defaultInstallDir,
  initialAutoExtractZip,
  initialDeleteZipAfterExtract,
  onConfirm,
  onClose,
}: DownloadSetupModalProps) {
  const { t } = useI18n();
  const { closing, requestClose } = useExitTransition(onClose);
  const [baseInstallDir, setBaseInstallDir] = useState(initialBaseDir ?? "");
  const [repoDirOverride, setRepoDirOverride] = useState(
    customInstallDir ?? "",
  );
  const [autoExtractZip, setAutoExtractZip] = useState(initialAutoExtractZip);
  const [deleteZipAfterExtract, setDeleteZipAfterExtract] = useState(
    initialDeleteZipAfterExtract,
  );
  const [rememberPreferences, setRememberPreferences] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveBase =
    baseInstallDir.trim() || defaultInstallDir || "Desktop/PortDock_Ports";
  const effectiveMcTarget =
    repoDirOverride.trim() || resolvedTargetDir || effectiveBase;

  async function handleBrowseBase() {
    setError(null);
    try {
      const picked = await api.pickDirectory(
        baseInstallDir.trim() || defaultInstallDir,
      );
      if (picked) {
        setBaseInstallDir(picked);
      }
    } catch (err) {
      setError(
        typeof err === "string" ? err : t("downloadSetup.pickDirError"),
      );
    }
  }

  async function handleBrowseRepoDir() {
    setError(null);
    try {
      const picked = await api.pickDirectory(
        repoDirOverride.trim() || resolvedTargetDir || defaultInstallDir,
      );
      if (picked) {
        setRepoDirOverride(picked);
      }
    } catch (err) {
      setError(
        typeof err === "string" ? err : t("downloadSetup.pickDirError"),
      );
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const prefs: DownloadSetupPrefs = {
        baseInstallDir: baseInstallDir.trim() || null,
        autoExtractZip,
        deleteZipAfterExtract,
        rememberPreferences,
        repoCustomInstallDir: isMinecraft
          ? repoDirOverride.trim() || null
          : undefined,
      };
      await onConfirm(prefs);
      requestClose();
    } catch (err) {
      setError(
        typeof err === "string" ? err : t("downloadSetup.saveError"),
      );
      setSaving(false);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-setup-title"
    >
      <div className="modal modal-wide">
        <div className="modal-header">
          <h2 id="download-setup-title">{t("downloadSetup.title")}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => requestClose()}
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <p className="settings-description">
          {t("downloadSetup.introBefore")}
          <code>{assetName}</code>
          {t("downloadSetup.introMid")}
          <strong>{repoAlias}</strong>
          {t("downloadSetup.introAfter")}
          <strong>{t("downloadSetup.introStrong")}</strong>.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form">
          {isMobile ? (
            <div className="field">
              <span>{t("settings.androidDownloadsTitle")}</span>
              <p className="field-hint">
                {t("settings.androidDownloadsDesc")}
              </p>
              <div className="path-box">
                <code>{resolvedTargetDir || effectiveBase}</code>
              </div>
            </div>
          ) : isMinecraft ? (
            <label className="field">
              <span>{t("downloadSetup.targetDirLabel")}</span>
              <div className="token-input-row">
                <input
                  type="text"
                  value={repoDirOverride}
                  onChange={(e) => setRepoDirOverride(e.target.value)}
                  placeholder={resolvedTargetDir || effectiveBase}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void handleBrowseRepoDir()}
                >
                  <FolderOpen size={15} />
                  {t("common.browse")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => setRepoDirOverride("")}
                  title={t("downloadSetup.resetRepoDirBtn")}
                  aria-label={t("downloadSetup.resetRepoDirBtn")}
                  disabled={!repoDirOverride}
                >
                  <RotateCcw size={15} />
                </button>
              </div>
              <span className="field-hint">
                {t("downloadSetup.mcTargetDirHint")}{" "}
                <code>{effectiveMcTarget}</code>
              </span>
            </label>
          ) : (
            <label className="field">
              <span>{t("downloadSetup.baseDirLabel")}</span>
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
                  onClick={() => void handleBrowseBase()}
                >
                  <FolderOpen size={15} />
                  {t("common.browse")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => setBaseInstallDir("")}
                  title={t("downloadSetup.resetDefaultDir")}
                  aria-label={t("downloadSetup.resetDefaultDir")}
                  disabled={!baseInstallDir}
                >
                  <RotateCcw size={15} />
                </button>
              </div>
              <span className="field-hint">
                {customInstallDir ? (
                  <>
                    {t("downloadSetup.customDirHint")}
                    <code>{customInstallDir}</code>.
                  </>
                ) : (
                  <>
                    {t("downloadSetup.saveToHintBefore")}
                    <code>{effectiveBase}</code>
                    {t("downloadSetup.saveToHintAfter")}
                    <code>{repoName}</code>.
                  </>
                )}
              </span>
            </label>
          )}

          {!isMinecraft && (
            <>
              <label className="switch-row">
                <span className="switch-text">
                  <strong>{t("downloadSetup.autoExtractTitle")}</strong>
                  <small>{t("downloadSetup.autoExtractDesc")}</small>
                </span>
                <span className="switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={autoExtractZip}
                    onChange={(e) => setAutoExtractZip(e.target.checked)}
                  />
                  <span className="switch-track" aria-hidden="true" />
                  <span className="switch-thumb" aria-hidden="true" />
                </span>
              </label>

              {autoExtractZip && (
                <label className="switch-row">
                  <span className="switch-text">
                    <strong>{t("downloadSetup.deleteZipTitle")}</strong>
                    <small>{t("downloadSetup.deleteZipDesc")}</small>
                  </span>
                  <span className="switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={deleteZipAfterExtract}
                      onChange={(e) => setDeleteZipAfterExtract(e.target.checked)}
                    />
                    <span className="switch-track" aria-hidden="true" />
                    <span className="switch-thumb" aria-hidden="true" />
                  </span>
                </label>
              )}
            </>
          )}

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={rememberPreferences}
              onChange={(e) => setRememberPreferences(e.target.checked)}
            />
            <span>{t("downloadSetup.rememberPrefs")}</span>
          </label>

          {error && <p className="alert alert-error">{error}</p>}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => requestClose()}
              disabled={saving}
            >
              {t("common.cancel")}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Download size={15} />
              {saving ? t("common.saving") : t("downloadSetup.confirm")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
