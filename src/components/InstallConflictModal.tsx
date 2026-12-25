import { Archive, RefreshCw, X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import type { InstallStrategy } from "../types";

interface InstallConflictModalProps {
  repoAlias: string;
  assetName: string;
  releaseTag: string;
  installPath: string;
  currentVersion: string | null;
  onSelect: (strategy: InstallStrategy) => void;
  onClose: () => void;
}

export function InstallConflictModal({
  repoAlias,
  assetName,
  releaseTag,
  installPath,
  currentVersion,
  onSelect,
  onClose,
}: InstallConflictModalProps) {
  const { closing, requestClose } = useExitTransition(onClose);

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal modal-wide">
        <div className="modal-header">
          <h2>Instalación existente detectada</h2>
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
          Ya existe una versión instalada de <strong>{repoAlias}</strong>
          {currentVersion ? ` (${currentVersion})` : ""} antes de instalar{" "}
          <strong>{releaseTag}</strong> (<code>{assetName}</code>).
        </p>

        <div className="path-box">
          <code>{installPath}</code>
        </div>

        <div className="conflict-options">
          <button
            type="button"
            className="conflict-option-btn"
            onClick={() => requestClose(() => onSelect("replace"))}
          >
            <RefreshCw size={18} />
            <div>
              <strong>Reemplazar versión anterior</strong>
              <span>
                Sobrescribe los archivos en la carpeta actual manteniendo los
                que no se reemplacen.
              </span>
            </div>
          </button>

          <button
            type="button"
            className="conflict-option-btn conflict-option-accent"
            onClick={() => requestClose(() => onSelect("backup"))}
          >
            <Archive size={18} />
            <div>
              <strong>Guardar backup e instalación limpia</strong>
              <span>
                Mueve la versión previa a{" "}
                <code>_backups/&lt;repo&gt;_&lt;version&gt;_&lt;fecha&gt;/</code>{" "}
                y extrae la nueva en una carpeta limpia.
              </span>
            </div>
          </button>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => requestClose()}
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
