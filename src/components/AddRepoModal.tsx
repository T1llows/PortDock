import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n } from "../i18n";
import { localizeBackendError } from "../i18n/errors";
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
  const { t } = useI18n();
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

  function getProviderOptionLabel(id: ProviderPreset, fallback: string): string {
    if (id === "gitea-custom") return t("repoModal.providerGiteaCustom");
    if (id === "gitlab-custom") return t("repoModal.providerGitlabCustom");
    return fallback;
  }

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
      setError(t("repoModal.errorMissingInput"));
      return;
    }

    const effectiveBaseUrl = presetOption.isCustom
      ? baseUrl.trim()
      : presetOption.defaultBaseUrl;

    if (presetOption.isCustom && !effectiveBaseUrl) {
      setError(t("repoModal.errorMissingBaseUrl"));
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
        localizeBackendError(
          err,
          t,
          isEditing ? "repoModal.errorUpdate" : "repoModal.errorAdd",
        ),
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
          <h2>{isEditing ? t("repoModal.editTitle") : t("repoModal.addTitle")}</h2>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={() => requestClose()}
            aria-label={t("repoModal.closeAria")}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <label className="field">
            <span>{t("repoModal.provider")}</span>
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as ProviderPreset)}
            >
              {PROVIDER_PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {getProviderOptionLabel(opt.id, opt.label)}
                </option>
              ))}
            </select>
            <small className="field-hint">{t("repoModal.providerHint")}</small>
          </label>

          {presetOption.isCustom && (
            <label className="field">
              <span>{t("repoModal.baseUrl")}</span>
              <input
                type="url"
                placeholder={t("repoModal.baseUrlPlaceholder")}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </label>
          )}

          <label className="field">
            <span>
              {t("repoModal.repoLabelPrefix")}
              <code className="inline-code">owner/repo</code>
              {t("repoModal.repoLabelSuffix")}
            </span>
            <input
              type="text"
              placeholder={
                preset === "gitlab" || preset === "gitlab-custom"
                  ? t("repoModal.placeholderGitlab")
                  : preset === "codeberg"
                    ? t("repoModal.placeholderCodeberg")
                    : preset === "gitea-custom"
                      ? t("repoModal.placeholderGiteaCustom")
                      : t("repoModal.placeholderGithub")
              }
              value={input}
              onChange={(e) => handleRepoInputChange(e.target.value)}
              autoFocus
            />
          </label>

          <label className="field">
            <span>{t("repoModal.aliasLabel")}</span>
            <input
              type="text"
              placeholder={t("repoModal.aliasPlaceholder")}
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
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting
                ? isEditing
                  ? t("repoModal.submitUpdating")
                  : t("repoModal.submitAdding")
                : isEditing
                  ? t("repoModal.submitUpdate")
                  : t("repoModal.submitAdd")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
