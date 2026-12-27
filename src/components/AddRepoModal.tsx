import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import type { TrackedRepo } from "../types";
import {
  PROVIDER_PRESET_OPTIONS,
  detectPresetFromRepo,
  getPresetOption,
  parsePastedRepoUrl,
  type ProviderPreset,
} from "../utils/providers";

interface AddRepoModalProps {
  initialRepo?: TrackedRepo | null;
  onClose: () => void;
  onSubmit: (payload: {
    input: string;
    alias: string;
    provider: string;
    baseUrl: string;
  }) => Promise<void>;
}

export function AddRepoModal({
  initialRepo = null,
  onClose,
  onSubmit,
}: AddRepoModalProps) {
  const { closing, requestClose } = useExitTransition(onClose);
  const isEditing = initialRepo !== null;

  const initialPreset: ProviderPreset = initialRepo
    ? detectPresetFromRepo(initialRepo.provider, initialRepo.baseUrl)
    : "github";

  const [input, setInput] = useState(
    initialRepo ? `${initialRepo.owner}/${initialRepo.repo}` : "",
  );
  const [alias, setAlias] = useState(initialRepo?.alias ?? "");
  const [preset, setPreset] = useState<ProviderPreset>(initialPreset);
  const [baseUrl, setBaseUrl] = useState(
    initialRepo?.baseUrl ?? getPresetOption(initialPreset).defaultBaseUrl,
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const presetOption = getPresetOption(preset);

  function handleRepoInputChange(value: string) {
    const parsed = parsePastedRepoUrl(value, preset);
    if (parsed) {
      setPreset(parsed.preset);
      setBaseUrl(parsed.baseUrl);
      setInput(parsed.slug);
      return;
    }
    setInput(value);
  }

  function handlePresetChange(nextPreset: ProviderPreset) {
    setPreset(nextPreset);
    const nextOption = getPresetOption(nextPreset);
    if (nextOption.isCustom) {
      // Keep an existing custom URL if switching between custom Gitea and custom GitLab.
      if (!presetOption.isCustom) {
        setBaseUrl("");
      }
    } else {
      setBaseUrl(nextOption.defaultBaseUrl);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!input.trim()) {
      setError("Ingresa 'owner/repo' o la URL completa del repositorio.");
      return;
    }

    const effectiveBaseUrl = presetOption.isCustom
      ? baseUrl.trim()
      : presetOption.defaultBaseUrl;

    if (presetOption.isCustom && !effectiveBaseUrl) {
      setError("Ingresa la URL base del servidor (ej: https://git.ejemplo.com).");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        input: input.trim(),
        alias: alias.trim(),
        provider: presetOption.provider,
        baseUrl: effectiveBaseUrl,
      });
      requestClose();
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : isEditing
            ? "No se pudo actualizar el repositorio."
            : "No se pudo agregar el repositorio.",
      );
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
          <h2>{isEditing ? "Editar repositorio" : "Agregar repositorio"}</h2>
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
            <span>Proveedor</span>
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as ProviderPreset)}
            >
              {PROVIDER_PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <small className="field-hint">
              Si pegas una URL completa abajo, detectaremos el proveedor y el servidor automáticamente.
            </small>
          </label>

          {presetOption.isCustom && (
            <label className="field">
              <span>URL base del servidor</span>
              <input
                type="url"
                placeholder="https://mi-servidor.ejemplo"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </label>
          )}

          <label className="field">
            <span>
              Repositorio (<code className="inline-code">owner/repo</code> o URL completa)
            </span>
            <input
              type="text"
              placeholder={
                preset === "gitlab" || preset === "gitlab-custom"
                  ? "Ej: grupo/proyecto o https://gitlab.com/grupo/proyecto"
                  : preset === "codeberg"
                    ? "Ej: owner/repo o https://codeberg.org/owner/repo"
                    : preset === "gitea-custom"
                      ? "Ej: owner/repo o https://mi-servidor.ejemplo/owner/repo"
                      : "Ej: tauri-apps/tauri o https://github.com/owner/repo"
              }
              value={input}
              onChange={(e) => handleRepoInputChange(e.target.value)}
              autoFocus
            />
          </label>

          <label className="field">
            <span>Alias corto (opcional)</span>
            <input
              type="text"
              placeholder="Ej: Mi proyecto"
              value={alias}
              onChange={(e) => setAlias(e.target.value)}
            />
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
              {submitting
                ? isEditing
                  ? "Guardando..."
                  : "Agregando..."
                : isEditing
                  ? "Guardar cambios"
                  : "Agregar y consultar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
