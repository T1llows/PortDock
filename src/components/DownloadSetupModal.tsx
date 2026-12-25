import { useState, type FormEvent } from "react";
import { Download, FolderOpen, RotateCcw, X } from "lucide-react";
import { api } from "../api/tauri";
import { useExitTransition } from "../hooks/useExitTransition";

export interface DownloadSetupPrefs {
  baseInstallDir: string | null;
  autoExtractZip: boolean;
  deleteZipAfterExtract: boolean;
  rememberPreferences: boolean;
}

interface DownloadSetupModalProps {
  repoAlias: string;
  repoName: string;
  assetName: string;
  customInstallDir: string | null;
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
  initialBaseDir,
  defaultInstallDir,
  initialAutoExtractZip,
  initialDeleteZipAfterExtract,
  onConfirm,
  onClose,
}: DownloadSetupModalProps) {
  const { closing, requestClose } = useExitTransition(onClose);
  const [baseInstallDir, setBaseInstallDir] = useState(initialBaseDir ?? "");
  const [autoExtractZip, setAutoExtractZip] = useState(initialAutoExtractZip);
  const [deleteZipAfterExtract, setDeleteZipAfterExtract] = useState(
    initialDeleteZipAfterExtract,
  );
  const [rememberPreferences, setRememberPreferences] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveBase =
    baseInstallDir.trim() || defaultInstallDir || "Desktop/PortDock_Ports";

  async function handleBrowse() {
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
        typeof err === "string"
          ? err
          : "No se pudo abrir el selector de carpeta.",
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
      };
      await onConfirm(prefs);
      requestClose();
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : "No se pudieron guardar las preferencias de descarga.",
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
          <h2 id="download-setup-title">Configurar descargas</h2>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => requestClose()}
            aria-label="Cerrar"
          >
            <X size={16} />
          </button>
        </div>

        <p className="settings-description">
          Antes de descargar <code>{assetName}</code> de{" "}
          <strong>{repoAlias}</strong>, elige dónde guardar tus ports y cómo
          gestionar los archivos <code>.zip</code>. Podrás cambiarlo cuando
          quieras en <strong>Ajustes → Descargas</strong>.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form">
          <label className="field">
            <span>Carpeta base de guardado</span>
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
                onClick={() => void handleBrowse()}
              >
                <FolderOpen size={15} />
                Examinar...
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setBaseInstallDir("")}
                title="Restaurar carpeta por defecto"
                aria-label="Restaurar carpeta por defecto"
                disabled={!baseInstallDir}
              >
                <RotateCcw size={15} />
              </button>
            </div>
            <span className="field-hint">
              {customInstallDir ? (
                <>
                  Este repositorio tiene una carpeta personalizada:{" "}
                  <code>{customInstallDir}</code>.
                </>
              ) : (
                <>
                  Se guardará en <code>{effectiveBase}</code> → subcarpeta{" "}
                  <code>{repoName}</code>.
                </>
              )}
            </span>
          </label>

          <label className="switch-row">
            <span className="switch-text">
              <strong>Descomprimir .zip automáticamente</strong>
              <small>
                Si está desactivado, el archivo descargado solo se guarda en la
                subcarpeta del repositorio sin extraerlo.
              </small>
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
                <strong>Borrar el .zip tras descomprimir</strong>
                <small>
                  Elimina el archivo comprimido temporal cuando la extracción
                  termina correctamente.
                </small>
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

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={rememberPreferences}
              onChange={(e) => setRememberPreferences(e.target.checked)}
            />
            <span>Recordar estas preferencias para futuras descargas</span>
          </label>

          {error && <p className="alert alert-error">{error}</p>}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => requestClose()}
              disabled={saving}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Download size={15} />
              {saving ? "Guardando..." : "Guardar y descargar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
