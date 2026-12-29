import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  Compass,
  ExternalLink,
  KeyRound,
  Search,
  Star,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useI18n } from "../i18n";
import { localizeBackendError } from "../i18n/errors";
import type { OnlineSearchResult, TrackedRepo } from "../types";
import { formatLoaderLabel } from "../utils/providers";

const PROVIDERS_STORAGE_KEY = "portdock:explore-providers";
const EXPLORE_PROVIDERS = [
  { id: "github", label: "GitHub" },
  { id: "modrinth", label: "Modrinth" },
  { id: "hangar", label: "Hangar" },
  { id: "curseforge", label: "CurseForge" },
] as const;

type ExploreProviderId = (typeof EXPLORE_PROVIDERS)[number]["id"];
const DEFAULT_PROVIDERS: ExploreProviderId[] = ["github", "modrinth"];

const MC_TYPE_OPTIONS = [
  { id: "", labelKey: "explore.mcTypeAll" },
  { id: "mod", labelKey: "explore.mcTypeMod" },
  { id: "modpack", labelKey: "explore.mcTypeModpack" },
  { id: "shader", labelKey: "explore.mcTypeShader" },
  { id: "resourcepack", labelKey: "explore.mcTypeResourcepack" },
  { id: "plugin", labelKey: "explore.mcTypePlugin" },
] as const;

interface ExploreViewProps {
  repositories: TrackedRepo[];
  hasCurseForgeApiKey: boolean;
  onAddSearchResult: (result: OnlineSearchResult) => Promise<void>;
  onOpenSecuritySettings: () => void;
}

function loadSavedProviders(): ExploreProviderId[] {
  try {
    const raw = window.localStorage.getItem(PROVIDERS_STORAGE_KEY);
    if (!raw) return DEFAULT_PROVIDERS;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PROVIDERS;
    const validIds = new Set<string>(EXPLORE_PROVIDERS.map((p) => p.id));
    const filtered = parsed.filter(
      (item): item is ExploreProviderId =>
        typeof item === "string" && validIds.has(item),
    );
    return filtered.length > 0 ? filtered : DEFAULT_PROVIDERS;
  } catch {
    return DEFAULT_PROVIDERS;
  }
}

function formatCompactCount(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(value));
}

function getProviderMeta(provider: string): {
  label: string;
  variant: "modrinth" | "hangar" | "curseforge" | "default";
} {
  switch (provider.toLowerCase()) {
    case "modrinth":
      return { label: "Modrinth", variant: "modrinth" };
    case "hangar":
      return { label: "Hangar", variant: "hangar" };
    case "curseforge":
      return { label: "CurseForge", variant: "curseforge" };
    case "github":
      return { label: "GitHub", variant: "default" };
    case "gitlab":
      return { label: "GitLab", variant: "default" };
    case "codeberg":
      return { label: "Codeberg", variant: "default" };
    default:
      return { label: provider, variant: "default" };
  }
}

function isResultTracked(
  result: OnlineSearchResult,
  repositories: TrackedRepo[],
): boolean {
  const provider = result.provider.toLowerCase();
  const idLower = result.id.trim().toLowerCase();

  return repositories.some((repo) => {
    const repoSlug = `${repo.owner}/${repo.repo}`.toLowerCase();
    const repoName = repo.repo.toLowerCase();

    if (provider === "github" || provider === "gitlab") {
      return repo.provider === provider && repoSlug === idLower;
    }
    if (provider === "codeberg") {
      return (
        repo.provider === "gitea" &&
        repo.baseUrl.toLowerCase().includes("codeberg.org") &&
        repoSlug === idLower
      );
    }
    if (provider === "hangar") {
      return repo.provider === "hangar" && repoSlug === idLower;
    }
    if (provider === "modrinth") {
      return repo.provider === "modrinth" && repoName === idLower;
    }
    if (provider === "curseforge") {
      if (repo.provider !== "curseforge") return false;
      if (repoName === idLower) return true;
      const slugFromUrl = result.url
        .split("?")[0]
        .split("/")
        .filter(Boolean)
        .pop()
        ?.toLowerCase();
      return Boolean(slugFromUrl && repoName === slugFromUrl);
    }
    return false;
  });
}

function resultKey(result: OnlineSearchResult): string {
  return `${result.provider}:${result.id}`;
}

export function ExploreView({
  repositories,
  hasCurseForgeApiKey,
  onAddSearchResult,
  onOpenSecuritySettings,
}: ExploreViewProps) {
  const { t } = useI18n();
  const [queryInput, setQueryInput] = useState("");
  const [lastSearchedQuery, setLastSearchedQuery] = useState("");
  const [selectedProviders, setSelectedProviders] = useState<
    ExploreProviderId[]
  >(() => loadSavedProviders());
  const [mcProjectType, setMcProjectType] = useState<string>("");
  const [results, setResults] = useState<OnlineSearchResult[]>([]);
  const [errorsByProvider, setErrorsByProvider] = useState<
    Record<string, string>
  >({});
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [addingKeys, setAddingKeys] = useState<Record<string, boolean>>({});
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const [failedBanners, setFailedBanners] = useState<Record<string, boolean>>(
    {},
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PROVIDERS_STORAGE_KEY,
        JSON.stringify(selectedProviders),
      );
    } catch {
      // Ignore storage quota errors.
    }
  }, [selectedProviders]);

  const curseForgeSelected = selectedProviders.includes("curseforge");
  const showMcTypeFilters =
    selectedProviders.includes("modrinth") || curseForgeSelected;

  const runSearch = useCallback(
    async (
      query: string,
      providers: ExploreProviderId[],
      projectType: string,
    ) => {
      const trimmed = query.trim();
      if (!trimmed || providers.length === 0) return;

      setIsSearching(true);
      setHasSearched(true);
      setLastSearchedQuery(trimmed);
      setSearchError(null);
      setErrorsByProvider({});
      setFailedIcons({});
      setFailedBanners({});

      try {
        const mcType =
          providers.includes("modrinth") || providers.includes("curseforge")
            ? projectType || null
            : null;
        const response = await api.searchOnlineProjects({
          query: trimmed,
          providers,
          mcProjectType: mcType,
          limitPerProvider: 12,
        });
        setResults(response.results);
        setErrorsByProvider(response.errors_by_provider ?? {});
      } catch (err) {
        setResults([]);
        setSearchError(localizeBackendError(err, t, "explore.searchError"));
      } finally {
        setIsSearching(false);
      }
    },
    [t],
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void runSearch(queryInput, selectedProviders, mcProjectType);
  }

  function handleToggleProvider(id: ExploreProviderId) {
    setSelectedProviders((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );
  }

  function handleSelectMcType(nextType: string) {
    setMcProjectType(nextType);
    if (hasSearched && lastSearchedQuery && selectedProviders.length > 0) {
      void runSearch(lastSearchedQuery, selectedProviders, nextType);
    }
  }

  function handleClearQuery() {
    setQueryInput("");
    setLastSearchedQuery("");
    setResults([]);
    setErrorsByProvider({});
    setSearchError(null);
    setHasSearched(false);
  }

  async function handleAddClick(result: OnlineSearchResult) {
    const key = resultKey(result);
    if (addingKeys[key] || isResultTracked(result, repositories)) return;
    setAddingKeys((prev) => ({ ...prev, [key]: true }));
    try {
      await onAddSearchResult(result);
    } finally {
      setAddingKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  const visiblePartialErrors = useMemo(() => {
    return Object.entries(errorsByProvider).filter(
      ([provider, msg]) =>
        !(
          provider.toLowerCase() === "curseforge" &&
          msg.includes("MissingCurseForgeKey")
        ),
    );
  }, [errorsByProvider]);

  const canSubmit =
    queryInput.trim().length > 0 &&
    selectedProviders.length > 0 &&
    !isSearching;

  return (
    <section className="explore-view anim-rise">
      <header className="explore-header">
        <div>
          <h1>{t("explore.title")}</h1>
          <p className="explore-subtitle">{t("explore.subtitle")}</p>
        </div>
        {hasSearched && !isSearching && results.length > 0 && (
          <span className="explore-results-count mono">
            {results.length === 1
              ? t("explore.resultsCountOne")
              : t("explore.resultsCountMany", { count: results.length })}
          </span>
        )}
      </header>

      <div className="explore-controls-card">
        <form className="explore-search-form" onSubmit={handleSubmit}>
          <div className="explore-search-input-wrap">
            <Search size={15} className="explore-search-icon" aria-hidden="true" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={t("explore.searchPlaceholder")}
              aria-label={t("explore.searchAria")}
            />
            {queryInput && (
              <button
                type="button"
                className="explore-search-clear"
                onClick={handleClearQuery}
                aria-label={t("explore.clearSearchAria")}
                title={t("explore.clearSearchAria")}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="btn btn-primary explore-search-submit"
            disabled={!canSubmit}
          >
            {isSearching ? t("explore.searchingBtn") : t("explore.searchBtn")}
          </button>
        </form>

        <div className="explore-providers-row">
          <span className="explore-filter-label">
            {t("explore.providersLabel")}
          </span>
          <div className="explore-chips-group">
            {EXPLORE_PROVIDERS.map((provider) => {
              const active = selectedProviders.includes(provider.id);
              const meta = getProviderMeta(provider.id);
              return (
                <button
                  key={provider.id}
                  type="button"
                  className={`explore-chip ${active ? "active" : ""} ${meta.variant !== "default" ? `provider-${meta.variant}` : ""}`}
                  aria-pressed={active}
                  onClick={() => handleToggleProvider(provider.id)}
                >
                  <span className="explore-chip-dot" aria-hidden="true" />
                  {provider.label}
                </button>
              );
            })}
          </div>
        </div>

        {selectedProviders.length === 0 && (
          <p className="explore-hint">{t("explore.noProviderHint")}</p>
        )}

        {curseForgeSelected && !hasCurseForgeApiKey && (
          <div className="explore-cf-notice" role="status">
            <KeyRound size={14} className="explore-cf-notice-icon" aria-hidden="true" />
            <span>{t("explore.curseforgeKeyMissing")}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm explore-cf-notice-btn"
              onClick={onOpenSecuritySettings}
            >
              {t("explore.openSecuritySettings")}
            </button>
          </div>
        )}

        {showMcTypeFilters && (
          <div className="explore-type-filters">
            <span className="explore-filter-label">
              {t("explore.mcTypeLabel")}
            </span>
            <div className="explore-chips-group">
              {MC_TYPE_OPTIONS.map((opt) => {
                const active = mcProjectType === opt.id;
                return (
                  <button
                    key={opt.id || "all"}
                    type="button"
                    className={`explore-type-chip ${active ? "active" : ""}`}
                    aria-pressed={active}
                    onClick={() => handleSelectMcType(opt.id)}
                  >
                    {t(opt.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {searchError && (
        <div className="alert alert-error" role="alert">
          {searchError}
        </div>
      )}

      {!isSearching && visiblePartialErrors.length > 0 && (
        <div className="explore-partial-errors" role="status">
          <div className="explore-partial-errors-head">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{t("explore.partialErrorsTitle")}</span>
          </div>
          <div className="explore-partial-errors-list">
            {visiblePartialErrors.map(([provider, message]) => (
              <span key={provider} className="explore-partial-error-item mono">
                {getProviderMeta(provider).label}: {message}
              </span>
            ))}
          </div>
        </div>
      )}

      {isSearching ? (
        <div className="explore-results-grid" aria-busy="true">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="explore-skeleton-card">
              <div className="explore-skeleton-head">
                <div className="explore-skeleton-box explore-skeleton-icon" />
                <div className="explore-skeleton-titles">
                  <div className="explore-skeleton-line short" />
                  <div className="explore-skeleton-line tiny" />
                </div>
              </div>
              <div className="explore-skeleton-line full" />
              <div className="explore-skeleton-line medium" />
              <div className="explore-skeleton-foot">
                <div className="explore-skeleton-line tiny" />
                <div className="explore-skeleton-box explore-skeleton-btn" />
              </div>
            </div>
          ))}
        </div>
      ) : !hasSearched ? (
        <div className="explore-state-card">
          <Compass size={28} className="explore-state-icon" aria-hidden="true" />
          <h2>{t("explore.idleTitle")}</h2>
          <p>{t("explore.idleDesc")}</p>
        </div>
      ) : results.length === 0 ? (
        <div className="explore-state-card">
          <Search size={26} className="explore-state-icon" aria-hidden="true" />
          <h2>{t("explore.emptyTitle")}</h2>
          <p>{t("explore.emptyDesc", { query: lastSearchedQuery })}</p>
        </div>
      ) : (
        <div className="explore-results-grid">
          {results.map((result, index) => {
            const key = resultKey(result);
            const providerMeta = getProviderMeta(result.provider);
            const tracked = isResultTracked(result, repositories);
            const isAdding = Boolean(addingKeys[key]);
            const showBanner =
              Boolean(result.banner_url) && !failedBanners[key];
            const showIcon = Boolean(result.icon_url) && !failedIcons[key];
            const initial = (result.title || result.id || "?")
              .trim()
              .charAt(0)
              .toUpperCase();
            const isStars = result.popularity_kind === "stars";
            const visibleLoaders = (result.loaders ?? []).slice(0, 3);

            return (
              <article
                key={key}
                className="explore-card"
                style={{ "--i": Math.min(index, 14) } as CSSProperties}
              >
                {showBanner && result.banner_url && (
                  <div className="explore-card-banner-wrap">
                    <img
                      src={result.banner_url}
                      alt=""
                      className="explore-card-banner"
                      loading="lazy"
                      onError={() =>
                        setFailedBanners((prev) => ({ ...prev, [key]: true }))
                      }
                    />
                  </div>
                )}

                <div className="explore-card-body">
                  <div className="explore-card-header">
                    <div className="explore-card-icon-wrap">
                      {showIcon && result.icon_url ? (
                        <img
                          src={result.icon_url}
                          alt=""
                          className="explore-card-icon"
                          width={44}
                          height={44}
                          loading="lazy"
                          onError={() =>
                            setFailedIcons((prev) => ({ ...prev, [key]: true }))
                          }
                        />
                      ) : (
                        <span className="explore-card-icon-fallback" aria-hidden="true">
                          {initial}
                        </span>
                      )}
                    </div>

                    <div className="explore-card-heading">
                      <div className="explore-card-title-row">
                        <h3 className="explore-card-title" title={result.title}>
                          {result.title}
                        </h3>
                        <span
                          className={`repo-provider-meta ${providerMeta.variant !== "default" ? `provider-${providerMeta.variant}` : ""}`}
                        >
                          {providerMeta.label}
                        </span>
                      </div>
                      {result.author && (
                        <span className="explore-card-author" title={result.author}>
                          {t("explore.byAuthor", { author: result.author })}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="explore-card-desc">
                    {result.description || result.id}
                  </p>

                  <div className="explore-card-meta">
                    <span
                      className="explore-meta-pill mono"
                      title={
                        isStars
                          ? t("explore.starsTitle")
                          : t("explore.downloadsTitle")
                      }
                    >
                      {isStars ? (
                        <Star size={11} aria-hidden="true" />
                      ) : (
                        <ArrowDownToLine size={11} aria-hidden="true" />
                      )}
                      {formatCompactCount(result.popularity)}
                    </span>

                    {result.language && (
                      <span className="explore-meta-pill">
                        {result.language}
                      </span>
                    )}

                    {visibleLoaders.map((loader) => (
                      <span key={loader} className="explore-meta-pill subtle">
                        {formatLoaderLabel(loader)}
                      </span>
                    ))}
                  </div>

                  <div className="explore-card-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm explore-open-btn"
                      onClick={() => void api.openExternalUrl(result.url)}
                      title={t("explore.openWeb")}
                      aria-label={t("explore.openWeb")}
                    >
                      <ExternalLink size={13} aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      className={`btn btn-sm explore-add-btn ${tracked ? "btn-secondary is-tracked" : "btn-primary"}`}
                      disabled={tracked || isAdding}
                      onClick={() => void handleAddClick(result)}
                    >
                      {tracked
                        ? t("explore.trackedBtn")
                        : isAdding
                          ? t("explore.addingBtn")
                          : t("explore.addBtn")}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
