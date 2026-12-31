import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  FileDiff,
  FileMinus2,
  FilePlus2,
  FileText,
  GitCompareArrows,
  Layers,
  Plus,
  Sliders,
  Wrench,
  X,
} from "lucide-react";
import { useExitTransition } from "../hooks/useExitTransition";
import { useI18n, type TranslationKey } from "../i18n";
import type { ReleaseInfo, TrackedRepo } from "../types";
import {
  formatLoaderLabel,
  getReleaseMarkdownUrls,
} from "../utils/providers";
import {
  compareReleases,
  normalizeReleaseTag,
  pickDefaultCompareTags,
  type ChangeCategory,
} from "../utils/releaseDiff";
import { MarkdownViewer } from "./MarkdownViewer";

interface ReleaseCompareModalProps {
  repo: TrackedRepo;
  releases: ReleaseInfo[];
  initialFromTag?: string;
  initialToTag?: string;
  onClose: () => void;
}

const CATEGORY_ORDER: ChangeCategory[] = [
  "breaking",
  "features",
  "fixes",
  "other",
];

const CATEGORY_TITLE_KEYS: Record<ChangeCategory, TranslationKey> = {
  breaking: "compare.catBreaking",
  features: "compare.catFeatures",
  fixes: "compare.catFixes",
  other: "compare.catOther",
};

const CATEGORY_COLLAPSE_LIMIT = 6;

function CategoryIcon({ category }: { category: ChangeCategory }) {
  switch (category) {
    case "breaking":
      return <AlertTriangle size={14} aria-hidden="true" />;
    case "features":
      return <Plus size={14} aria-hidden="true" />;
    case "fixes":
      return <Wrench size={14} aria-hidden="true" />;
    case "other":
      return <Sliders size={14} aria-hidden="true" />;
  }
}

function findLatestTag(releases: ReleaseInfo[]): string | null {
  if (releases.length === 0) return null;
  const latest =
    releases.find((r) => !r.draft && !r.prerelease) ??
    releases.find((r) => !r.draft) ??
    releases[0];
  return latest.tagName;
}

export function ReleaseCompareModal({
  repo,
  releases,
  initialFromTag,
  initialToTag,
  onClose,
}: ReleaseCompareModalProps) {
  const { t, formatDate, formatBytes } = useI18n();
  const { closing, requestClose } = useExitTransition(onClose);

  const defaults = useMemo(
    () => pickDefaultCompareTags(releases, repo.installedVersion),
    [releases, repo.installedVersion],
  );

  const [fromTag, setFromTag] = useState(
    () => initialFromTag ?? defaults?.fromTag ?? releases[releases.length - 1]?.tagName ?? "",
  );
  const [toTag, setToTag] = useState(
    () => initialToTag ?? defaults?.toTag ?? releases[0]?.tagName ?? "",
  );
  const [showRawNotes, setShowRawNotes] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<
    Partial<Record<ChangeCategory, boolean>>
  >({});

  useEffect(() => {
    setExpandedCategories({});
  }, [fromTag, toTag]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        requestClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [requestClose]);

  const latestTag = useMemo(() => findLatestTag(releases), [releases]);
  const installedNorm = normalizeReleaseTag(repo.installedVersion);
  const latestNorm = normalizeReleaseTag(latestTag);

  const diff = useMemo(
    () => compareReleases(releases, fromTag, toTag),
    [releases, fromTag, toTag],
  );

  function formatOptionLabel(release: ReleaseInfo): string {
    const tagNorm = normalizeReleaseTag(release.tagName);
    const suffixes: string[] = [];
    if (installedNorm && tagNorm === installedNorm) {
      suffixes.push(t("compare.tagInstalledSuffix"));
    }
    if (latestNorm && tagNorm === latestNorm) {
      suffixes.push(t("compare.tagLatestSuffix"));
    }
    return suffixes.length > 0
      ? `${release.tagName} (${suffixes.join(" · ")})`
      : release.tagName;
  }

  function handleSwap() {
    setFromTag(toTag);
    setToTag(fromTag);
  }

  const jumpText =
    diff.versionJumpCount === 1
      ? t("compare.versionsOne")
      : t("compare.versionsMany", { count: diff.versionJumpCount });

  const daysText =
    diff.daysElapsed === null
      ? null
      : diff.daysElapsed === 0
        ? t("compare.sameDay")
        : diff.daysElapsed === 1
          ? t("compare.daysOne")
          : t("compare.daysMany", { count: diff.daysElapsed });

  const rangeSummary = daysText ? `${jumpText} · ${daysText}` : jumpText;
  const showOriginTag = diff.releasesInRange.length > 1;

  const breakingCount = diff.categories.breaking.length;
  const featuresCount = diff.categories.features.length;
  const fixesCount = diff.categories.fixes.length;
  const otherCount = diff.categories.other.length;

  function toggleCategoryExpanded(category: ChangeCategory) {
    setExpandedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  }

  return (
    <div
      className={`modal-backdrop ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="release-compare-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="modal modal-compare">
        <div className="modal-header">
          <div className="compare-title-block">
            <GitCompareArrows
              size={17}
              className="compare-title-icon"
              aria-hidden="true"
            />
            <div className="compare-title-text">
              <h2 id="release-compare-title">{t("compare.title")}</h2>
              <span className="compare-repo-subtitle">{repo.alias}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => requestClose()}
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <div className="compare-controls">
          <label className="compare-select-field">
            <span className="compare-select-label">
              {t("compare.fromLabel")}
            </span>
            <select
              className="compare-select"
              value={fromTag}
              onChange={(e) => setFromTag(e.target.value)}
            >
              {releases.map((release) => (
                <option key={release.id} value={release.tagName}>
                  {formatOptionLabel(release)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="btn btn-secondary btn-icon compare-swap-btn"
            onClick={handleSwap}
            title={t("compare.swapTitle")}
            aria-label={t("compare.swapTitle")}
          >
            <ArrowLeftRight size={14} aria-hidden="true" />
          </button>

          <label className="compare-select-field">
            <span className="compare-select-label">{t("compare.toLabel")}</span>
            <select
              className="compare-select"
              value={toTag}
              onChange={(e) => setToTag(e.target.value)}
            >
              {releases.map((release) => (
                <option key={release.id} value={release.tagName}>
                  {formatOptionLabel(release)}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!diff.isSameVersion && (
          <div className="compare-pills" role="status">
            <span className="compare-pill is-range mono">{rangeSummary}</span>
            {diff.isReversed && (
              <span className="compare-pill is-reversed">
                {t("compare.reversedOrder")}
              </span>
            )}
            {breakingCount > 0 && (
              <span className="compare-pill is-breaking">
                {breakingCount === 1
                  ? t("compare.pillBreakingOne")
                  : t("compare.pillBreakingMany", { count: breakingCount })}
              </span>
            )}
            {featuresCount > 0 && (
              <span className="compare-pill is-features">
                {featuresCount === 1
                  ? t("compare.pillFeaturesOne")
                  : t("compare.pillFeaturesMany", { count: featuresCount })}
              </span>
            )}
            {fixesCount > 0 && (
              <span className="compare-pill is-fixes">
                {fixesCount === 1
                  ? t("compare.pillFixesOne")
                  : t("compare.pillFixesMany", { count: fixesCount })}
              </span>
            )}
            {otherCount > 0 && (
              <span className="compare-pill is-other">
                {otherCount === 1
                  ? t("compare.pillOtherOne")
                  : t("compare.pillOtherMany", {
                      count: otherCount,
                    })}
              </span>
            )}
          </div>
        )}

        <div className="compare-body">
          {diff.isSameVersion ? (
            <div className="compare-empty">
              <GitCompareArrows size={24} aria-hidden="true" />
              <p>{t("compare.sameVersion")}</p>
            </div>
          ) : (
            <>
              {diff.totalChanges === 0 ? (
                <div className="compare-empty compare-empty-compact">
                  <p>{t("compare.noStructuredChanges")}</p>
                </div>
              ) : (
                CATEGORY_ORDER.map((category) => {
                  const items = diff.categories[category];
                  if (items.length === 0) return null;
                  const isExpanded = Boolean(expandedCategories[category]);
                  const hiddenCount = Math.max(
                    0,
                    items.length - CATEGORY_COLLAPSE_LIMIT,
                  );
                  const visibleItems = isExpanded
                    ? items
                    : items.slice(0, CATEGORY_COLLAPSE_LIMIT);
                  return (
                    <section
                      key={category}
                      className={`compare-section is-${category}`}
                    >
                      <header className="compare-section-header">
                        <span className="compare-section-title">
                          <CategoryIcon category={category} />
                          <span>{t(CATEGORY_TITLE_KEYS[category])}</span>
                        </span>
                        <span className="compare-section-count mono">
                          {items.length}
                        </span>
                      </header>
                      <ul className="compare-list">
                        {visibleItems.map((item) => (
                          <li key={item.id} className="compare-list-item">
                            <span className="compare-item-text">
                              {item.text}
                            </span>
                            {showOriginTag && (
                              <span className="compare-item-tag mono">
                                {item.releaseTag}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          className="compare-expand-btn"
                          aria-expanded={isExpanded}
                          onClick={() => toggleCategoryExpanded(category)}
                        >
                          {isExpanded ? (
                            <>
                              <ChevronUp size={13} aria-hidden="true" />
                              {t("compare.showLess")}
                            </>
                          ) : (
                            <>
                              <ChevronDown size={13} aria-hidden="true" />
                              {t("compare.showMore", { count: hiddenCount })}
                            </>
                          )}
                        </button>
                      )}
                    </section>
                  );
                })
              )}

              {diff.hasAssetOrCompatChanges && (
                <section className="compare-section compare-assets-section">
                  <header className="compare-section-header">
                    <span className="compare-section-title">
                      <Layers size={14} aria-hidden="true" />
                      <span>{t("compare.assetsAndCompatTitle")}</span>
                    </span>
                  </header>

                  <div className="compare-assets-grid">
                    {diff.assetDiff.added.length > 0 && (
                      <div className="compare-diff-group">
                        <span className="compare-diff-label is-added">
                          <FilePlus2 size={13} aria-hidden="true" />
                          {t("compare.assetsAdded")}
                        </span>
                        <ul className="compare-diff-list">
                          {diff.assetDiff.added.map((asset) => (
                            <li key={asset.id} className="compare-diff-row">
                              <span className="compare-diff-name mono">
                                {asset.name}
                              </span>
                              <span className="compare-diff-meta mono">
                                {formatBytes(asset.size)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {diff.assetDiff.removed.length > 0 && (
                      <div className="compare-diff-group">
                        <span className="compare-diff-label is-removed">
                          <FileMinus2 size={13} aria-hidden="true" />
                          {t("compare.assetsRemoved")}
                        </span>
                        <ul className="compare-diff-list">
                          {diff.assetDiff.removed.map((asset) => (
                            <li key={asset.id} className="compare-diff-row">
                              <span className="compare-diff-name mono">
                                {asset.name}
                              </span>
                              <span className="compare-diff-meta mono">
                                {formatBytes(asset.size)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {diff.assetDiff.changed.length > 0 && (
                      <div className="compare-diff-group">
                        <span className="compare-diff-label is-changed">
                          <FileDiff size={13} aria-hidden="true" />
                          {t("compare.assetsSizeChanged")}
                        </span>
                        <ul className="compare-diff-list">
                          {diff.assetDiff.changed.map((change) => {
                            const sign = change.deltaBytes > 0 ? "+" : "-";
                            return (
                              <li
                                key={`${change.previousName}-${change.name}`}
                                className="compare-diff-row"
                              >
                                <span className="compare-diff-name mono">
                                  {change.name}
                                </span>
                                <span className="compare-diff-meta mono">
                                  {formatBytes(change.fromSize)} →{" "}
                                  {formatBytes(change.toSize)} ({sign}
                                  {formatBytes(Math.abs(change.deltaBytes))})
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}

                    {(diff.compatibilityDiff.addedLoaders.length > 0 ||
                      diff.compatibilityDiff.removedLoaders.length > 0 ||
                      diff.compatibilityDiff.addedGameVersions.length > 0 ||
                      diff.compatibilityDiff.removedGameVersions.length >
                        0) && (
                      <div className="compare-compat-groups">
                        {diff.compatibilityDiff.addedLoaders.length > 0 && (
                          <div className="compare-compat-row">
                            <span className="compare-diff-label is-added">
                              {t("compare.compatLoadersAdded")}
                            </span>
                            <div className="compare-compat-pills">
                              {diff.compatibilityDiff.addedLoaders.map(
                                (loader) => (
                                  <span
                                    key={loader}
                                    className="compare-pill is-features"
                                  >
                                    +{formatLoaderLabel(loader)}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        )}

                        {diff.compatibilityDiff.removedLoaders.length > 0 && (
                          <div className="compare-compat-row">
                            <span className="compare-diff-label is-removed">
                              {t("compare.compatLoadersRemoved")}
                            </span>
                            <div className="compare-compat-pills">
                              {diff.compatibilityDiff.removedLoaders.map(
                                (loader) => (
                                  <span
                                    key={loader}
                                    className="compare-pill is-breaking"
                                  >
                                    -{formatLoaderLabel(loader)}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        )}

                        {diff.compatibilityDiff.addedGameVersions.length >
                          0 && (
                          <div className="compare-compat-row">
                            <span className="compare-diff-label is-added">
                              {t("compare.compatVersionsAdded")}
                            </span>
                            <div className="compare-compat-pills">
                              {diff.compatibilityDiff.addedGameVersions.map(
                                (ver) => (
                                  <span
                                    key={ver}
                                    className="compare-pill is-features mono"
                                  >
                                    +{ver}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        )}

                        {diff.compatibilityDiff.removedGameVersions.length >
                          0 && (
                          <div className="compare-compat-row">
                            <span className="compare-diff-label is-removed">
                              {t("compare.compatVersionsRemoved")}
                            </span>
                            <div className="compare-compat-pills">
                              {diff.compatibilityDiff.removedGameVersions.map(
                                (ver) => (
                                  <span
                                    key={ver}
                                    className="compare-pill is-breaking mono"
                                  >
                                    -{ver}
                                  </span>
                                ),
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {diff.releasesInRange.length > 0 && (
                <div className="compare-raw-section">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm compare-toggle-btn"
                    onClick={() => setShowRawNotes((prev) => !prev)}
                    aria-expanded={showRawNotes}
                  >
                    <FileText size={14} aria-hidden="true" />
                    {showRawNotes
                      ? t("compare.hideOriginalNotes")
                      : t("compare.showOriginalNotes")}
                    {showRawNotes ? (
                      <ChevronUp size={14} aria-hidden="true" />
                    ) : (
                      <ChevronDown size={14} aria-hidden="true" />
                    )}
                  </button>

                  {showRawNotes && (
                    <div className="compare-raw-notes">
                      {[...diff.releasesInRange].reverse().map((release) => {
                        const urls = getReleaseMarkdownUrls(
                          repo,
                          release.tagName,
                        );
                        return (
                          <article
                            key={release.id}
                            className="compare-raw-card"
                          >
                            <header className="compare-raw-header">
                              <span className="badge badge-tag mono">
                                {release.tagName}
                              </span>
                              <strong className="compare-raw-title">
                                {release.name}
                              </strong>
                              {release.publishedAt && (
                                <span className="compare-raw-date">
                                  {formatDate(release.publishedAt)}
                                </span>
                              )}
                            </header>
                            {release.body && release.body.trim().length > 0 ? (
                              <div className="markdown-surface compare-raw-md">
                                <MarkdownViewer
                                  content={release.body}
                                  rawBaseUrl={urls.rawBaseUrl}
                                  rawRootUrl={urls.rawBaseUrl}
                                  htmlBaseUrl={urls.htmlBaseUrl}
                                  htmlRootUrl={urls.htmlBaseUrl}
                                />
                              </div>
                            ) : (
                              <p className="compare-raw-empty">
                                {t("compare.originalNotesEmpty")}
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
