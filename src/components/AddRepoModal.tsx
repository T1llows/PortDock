import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";

interface AddRepoModalProps {
  onClose: () => void;
  onAdd: (input: string, alias: string, provider: string) => Promise<void>;
}

export function AddRepoModal({ onClose, onAdd }: AddRepoModalProps) {
  const { closing, requestClose } = useExitTransition(onClose);
  const [input, setInput] = useState("");
  const [alias, setAlias] = useState("");
  const [provider, setProvider] = useState("github");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) {
      setError("Ingresa 'owner/repo' o la URL completa del repositorio.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onAdd(input.trim(), alias.trim(), provider);
      requestClose();
    } catch (err) {
      setError(typeof err === "string" ? err : "No se pudo agregar el repositorio.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal">
        <div className="modal-header">
          <h2>Agregar repositorio</h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => requestClose()}
            aria-label="Cerrar modal"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <label className="field">
            <span>Repositorio (`owner/repo` o URL completa)</span>
            <input
              type="text"
              placeholder="Ej: tauri-apps/tauri o https://github.com/owner/repo"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              autoFocus
            />
          </label>

          <label className="field">
            <span>Alias corto (opcional)</span>
            <input
              type="text"
              placeholder="Ej: Port 1"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
          </label>

          <label className="field">
            <span>Proveedor</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="github">GitHub</option>
            </select>
            <small className="field-hint">
              Arquitectura lista para añadir GitLab y Codeberg/Gitea en próximas fases.
            </small>
          </label>

          {error && <p className="alert alert-error">{error}</p>}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => requestClose()}
              disabled={submitting}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? "Agregando..." : "Agregar y consultar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
