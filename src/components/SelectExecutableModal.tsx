import { useEffect, useState } from "react";
import { FolderOpen, Play, Save, X } from "lucide-react";
import { api } from "../api/tauri";
import { useExitTransition } from "../hooks/useExitTransition";

interface SelectExecutableModalProps {
  repoId: string;
  repoAlias: string;
  currentExecutable: string | null;
  installPath: string | null;
  launchAfterSave: boolean;
  onSave: (executablePath: string, launchNow: boolean) => Promise<void>;
  onClose: () => void;
}

export function SelectExecutableModal({
  repoId,
  repoAlias,
  currentExecutable,
  installPath,
  launchAfterSave,
  onSave,
  onClose,
}: SelectExecutableModalProps) {
  const { closing, requestClose } = useExitTransition(onClose);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [selected, setSelected] = useState(currentExecutable ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const list = await api.listRepoExecutables(repoId);
        if (!active) return;
        setCandidates(list);
        if (!currentExecutable && list.length > 0) {
          setSelected(list[0]);
        }
      } catch (err) {
        if (!active) return;
        setError(
          typeof err === "string"
            ? err
            : "No se pudieron buscar ejecutables en la carpeta.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [repoId, currentExecutable]);

  async function handleBrowse() {
    try {
      const picked = await api.pickExecutableFile(installPath);
      if (picked) {
        setSelected(picked);
        if (!candidates.includes(picked)) {
          setCandidates((prev) => [picked, ...prev]);
        }
      }
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : "No se pudo abrir el selector de archivos.",
      );
    }
  }

  async function handleConfirm() {
    if (!selected.trim()) {
      setError("Selecciona un ejecutable principal.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(selected.trim(), launchAfterSave);
    } catch (err) {
      setError(
        typeof err === "string" ? err : "No se pudo guardar el ejecutable.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal modal-wide">
        <div className="modal-header">
          <h2>Ejecutable principal — {repoAlias}</h2>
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
          Elige el ejecutable que se lanzará al pulsar{" "}
          <strong>Ejecutar Port</strong>. Se recordará para futuras ejecuciones.
        </p>

        <div className="exec-toolbar">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleBrowse()}
          >
            <FolderOpen size={14} />
            Examinar archivo...
          </button>
        </div>

        {loading ? (
          <p className="field-hint">Buscando ejecutables en la carpeta...</p>
        ) : candidates.length === 0 ? (
          <p className="field-hint">
            No se detectaron ejecutables automáticamente. Usa{" "}
            <strong>Examinar archivo...</strong> para seleccionarlo manualmente.
          </p>
        ) : (
          <div className="exec-list">
            {candidates.map((path) => (
              <label
                key={path}
                className={`exec-item ${selected === path ? "selected" : ""}`}
              >
                <input
                  type="radio"
                  name="port-executable"
                  checked={selected === path}
                  onChange={() => setSelected(path)}
                />
                <code>{path}</code>
              </label>
            ))}
          </div>
        )}

        {error && <p className="alert alert-error">{error}</p>}

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => requestClose()}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || !selected.trim()}
            onClick={() => void handleConfirm()}
          >
            {launchAfterSave ? <Play size={14} /> : <Save size={14} />}
            {saving
              ? "Guardando..."
              : launchAfterSave
                ? "Guardar y ejecutar"
                : "Guardar ejecutable"}
          </button>
        </div>
      </div>
    </div>
  );
}
