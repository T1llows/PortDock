import { useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n } from "../i18n";
import { localizeBackendError } from "../i18n/errors";
import type { TrackedRepo } from "../types";
import {
  MC_COMMON_VERSIONS,
  MC_LOADER_OPTIONS,
  PROVIDER_PRESET_OPTIONS,
  detectPresetFromRepo,
  formatLoaderLabel,
  getPresetOption,
  isMinecraftProvider,
  parsePastedRepoUrl,
  type ProviderPreset,
} from "../utils/providers";

export interface ModFiltersPayload {
  preferredLoader: string | null;
  preferredGameVersion: string | null;
  includePrereleases: boolean;
}

interface AddRepoModalProps {
  initialRepo?: TrackedRepo | null;
  isMobile?: boolean;
  onClose: () => void;
  onOpenExplore?: () => void;
  onSubmit: (payload: {
    input: string;
    alias: string;
    provider: string;
    baseUrl: string;
    modFilters?: ModFiltersPayload;
    customInstallDir?: string | null;
  }) => Promise<void>;
}

export function AddRepoModal({
  initialRepo = null,
  isMobile = false,
  onClose,
  onOpenExplore,
  onSubmit,
}: AddRepoModalProps) {
  const { t } = useI18n();
  const { closing, requestClose } = useExitTransition(onClose);
  const isEditing = initialRepo !== null;

  const initialPreset: ProviderPreset = initialRepo
    ? detectPresetFromRepo(initialRepo.provider, initialRepo.baseUrl)
    : "github";

  const hasInitialModFilters = Boolean(
    initialRepo?.preferredLoader ||
      initialRepo?.preferredGameVersion ||
      initialRepo?.includePrereleases,
  );

  const [input, setInput] = useState(
    initialRepo ? `${initialRepo.owner}/${initialRepo.repo}` : "",
  );
  const [alias, setAlias] = useState(initialRepo?.alias ?? "");
  const [preset, setPreset] = useState<ProviderPreset>(initialPreset);
  const [baseUrl, setBaseUrl] = useState(
    initialRepo?.baseUrl ?? getPresetOption(initialPreset).defaultBaseUrl,
  );
  const [preferredLoader, setPreferredLoader] = useState(
    initialRepo?.preferredLoader ?? "",
  );
  const [preferredGameVersion, setPreferredGameVersion] = useState(
    initialRepo?.preferredGameVersion ?? "",
  );
  const [includePrereleases, setIncludePrereleases] = useState(
    Boolean(initialRepo?.includePrereleases),
  );
  const [customInstallDir, setCustomInstallDir] = useState(
    initialRepo?.customInstallDir ?? "",
  );
  const [filtersExpanded, setFiltersExpanded] = useState(
    hasInitialModFilters || Boolean(initialRepo?.customInstallDir),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const presetOption = getPresetOption(preset);
  const isMc = isMinecraftProvider(preset);

  const loaderOptions =
    preferredLoader &&
    !MC_LOADER_OPTIONS.some(
      (l) => l.toLowerCase() === preferredLoader.toLowerCase(),
    )
      ? [preferredLoader, ...MC_LOADER_OPTIONS]
      : MC_LOADER_OPTIONS;

  function getProviderOptionLabel(id: ProviderPreset, fallback: string): string {
    if (id === "modrinth") return t("repoModal.providerModrinth");
    if (id === "hangar") return t("repoModal.providerHangar");
    if (id === "curseforge") return t("repoModal.providerCurseforge");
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

  function getInputPlaceholder(): string {
    switch (preset) {
      case "modrinth":
        return t("repoModal.placeholderModrinth");
      case "hangar":
        return t("repoModal.placeholderHangar");
      case "curseforge":
        return t("repoModal.placeholderCurseforge");
      case "gitlab":
      case "gitlab-custom":
        return t("repoModal.placeholderGitlab");
      case "codeberg":
        return t("repoModal.placeholderCodeberg");
      case "gitea-custom":
        return t("repoModal.placeholderGiteaCustom");
      default:
        return t("repoModal.placeholderGithub");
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
        modFilters: isMc
          ? {
              preferredLoader: preferredLoader.trim() || null,
              preferredGameVersion: preferredGameVersion.trim() || null,
              includePrereleases,
            }
          : undefined,
        customInstallDir:
          isEditing && isMc ? customInstallDir.trim() || null : undefined,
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
              {isMc ? (
                t("repoModal.repoLabelMinecraft")
              ) : (
                <>
                  {t("repoModal.repoLabelPrefix")}
                  <code className="inline-code">owner/repo</code>
                  {t("repoModal.repoLabelSuffix")}
                </>
              )}
            </span>
            <input
              type="text"
              placeholder={getInputPlaceholder()}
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

          {isMc && (
            <div className="mod-filters-section">
              <button
                type="button"
                className="mod-filters-toggle"
                onClick={() => setFiltersExpanded((prev) => !prev)}
                aria-expanded={filtersExpanded}
              >
                <span className="mod-filters-toggle-left">
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>{t("repoModal.modFiltersTitle")}</span>
                  <span className="mod-filters-optional">
                    {t("repoModal.modFiltersOptional")}
                  </span>
                </span>
                {filtersExpanded ? (
                  <ChevronDown size={15} aria-hidden="true" />
                ) : (
                  <ChevronRight size={15} aria-hidden="true" />
                )}
              </button>

              {filtersExpanded && (
                <div className="mod-filters-body">
                  <div className="mod-filters-grid">
                    <label className="field">
                      <span>{t("repoModal.modFiltersLoaderLabel")}</span>
                      <select
                        value={preferredLoader}
                        onChange={(e) => setPreferredLoader(e.target.value)}
                      >
                        <option value="">
                          {t("repoModal.modFiltersLoaderAll")}
                        </option>
                        {loaderOptions.map((loader) => (
                          <option key={loader} value={loader}>
                            {formatLoaderLabel(loader)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>{t("repoModal.modFiltersMcVersionLabel")}</span>
                      <input
                        type="text"
                        list="mc-version-suggestions"
                        placeholder={t("repoModal.modFiltersMcVersionPlaceholder")}
                        value={preferredGameVersion}
                        onChange={(e) => setPreferredGameVersion(e.target.value)}
                      />
                      <datalist id="mc-version-suggestions">
                        {MC_COMMON_VERSIONS.map((v) => (
                          <option key={v} value={v} />
                        ))}
                      </datalist>
                    </label>
                  </div>

                  <label className="field">
                    <span>{t("repoModal.modFiltersChannelLabel")}</span>
                    <select
                      value={includePrereleases ? "all" : "stable"}
                      onChange={(e) =>
                        setIncludePrereleases(e.target.value === "all")
                      }
                    >
                      <option value="stable">
                        {t("repoModal.modFiltersChannelStable")}
                      </option>
                      <option value="all">
                        {t("repoModal.modFiltersChannelAll")}
                      </option>
                    </select>
                  </label>

                  {isEditing && !isMobile && (
                    <label className="field">
                      <span>{t("repoModal.customInstallDirLabel")}</span>
                      <div className="token-input-row">
                        <input
                          type="text"
                          value={customInstallDir}
                          onChange={(e) => setCustomInstallDir(e.target.value)}
                          placeholder={t("repoModal.customInstallDirReset")}
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            void api
                              .pickDirectory(
                                customInstallDir.trim() || undefined,
                              )
                              .then((picked) => {
                                if (picked) setCustomInstallDir(picked);
                              })
                              .catch(() => undefined);
                          }}
                        >
                          <FolderOpen size={14} aria-hidden="true" />
                          {t("common.browse")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm"
                          onClick={() => setCustomInstallDir("")}
                          title={t("repoModal.customInstallDirReset")}
                          aria-label={t("repoModal.customInstallDirReset")}
                          disabled={!customInstallDir}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                        </button>
                      </div>
                      <small className="field-hint">
                        {t("repoModal.customInstallDirHint")}
                      </small>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {error && <p className="alert alert-error">{error}</p>}

          {!isEditing && onOpenExplore && (
            <button
              type="button"
              className="repo-modal-explore-link"
              onClick={() => onOpenExplore()}
            >
              {t("repoModal.searchOnlineCta")}
            </button>
          )}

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
