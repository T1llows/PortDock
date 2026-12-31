import type { AssetInfo, ReleaseInfo } from "../types";

export type ChangeCategory = "breaking" | "features" | "fixes" | "other";

export interface ReleaseChangeItem {
  id: string;
  text: string;
  category: ChangeCategory;
  releaseTag: string;
  releaseId: string;
}

export interface AssetSizeChange {
  name: string;
  previousName: string;
  fromSize: number;
  toSize: number;
  deltaBytes: number;
}

export interface AssetDiff {
  added: AssetInfo[];
  removed: AssetInfo[];
  changed: AssetSizeChange[];
}

export interface CompatibilityDiff {
  addedLoaders: string[];
  removedLoaders: string[];
  addedGameVersions: string[];
  removedGameVersions: string[];
}

export interface ReleaseDiffResult {
  fromRelease: ReleaseInfo | null;
  toRelease: ReleaseInfo | null;
  releasesInRange: ReleaseInfo[];
  versionJumpCount: number;
  daysElapsed: number | null;
  isSameVersion: boolean;
  isReversed: boolean;
  categories: Record<ChangeCategory, ReleaseChangeItem[]>;
  totalChanges: number;
  assetDiff: AssetDiff;
  compatibilityDiff: CompatibilityDiff;
  hasAssetOrCompatChanges: boolean;
}

const MS_PER_DAY = 86_400_000;
const MIN_USEFUL_CHARS = 10;

// Non-changelog heading detection (donations, funding, install, links, credits, etc.)
const IGNORED_HEADING_STRICT_RE =
  /\b(donat(?:e|ion|ions)|sponsor(?:s|ship)?|funding|pix|ko-?fi|patreon|paypal|apoy\w*|donac\w*|install(?:ation|ing)?|how\s+to|usage|requirements?|prerequisites?|downloads?|links?|community|discord|credits?|thanks|acknowledg\w*|checksums?|sha-?256|sha-?512|instruc\w*|requisit\w*|descarg\w*|cr[eé]dit\w*|new\s+contributors?)\b/i;

// "support" in headings like "## Support" or "## Support me" should be ignored,
// while preserving changelog headings like "## Added Linux support" or "## New controller support".
const IGNORED_HEADING_SUPPORT_RE = /\bsupport\b|\bsoporte\b/i;
const CHANGELOG_HEADING_ACTION_RE =
  /\b(added|add|new|features?|feat|fixed|fix|bug\s*fixes?|improved|improvements?|changed|breaking|removed|deprecated|novedad\w*|correcc\w*|mejor\w*)\b/i;

// Generic wrapper headings (e.g. GitHub auto-generated "What's Changed") should
// fall through to per-item intent classification instead of forcing "other".
const GENERIC_CHANGELOG_HEADING_RE =
  /^(?:what(?:'|’)?s\s+changed|what\s+changed|change\s*log|release\s+notes|changes|summary\s+of\s+changes|lista\s+de\s+cambios|notas\s+de\s+(?:la\s+)?versi[oó]n|resumen\s+de\s+cambios)\b/i;

// Heading classification (Priority 1)
const HEADING_BREAKING_RE =
  /\b(breaking|removed|deprecated|incompatib\w*|eliminad\w*|obsolet\w*|ruptura|dropped)\b/i;
const HEADING_FEATURES_RE =
  /\b(added|add|new|features?|feat|novedad\w*|añadid\w*|anadid\w*|agregad\w*|nuev\w*)\b/i;
const HEADING_FIXES_RE =
  /\b(fixed|fix|bug\s*fixes?|bugfixes?|bugs|correcci[oó]n|correcciones|corregid\w*|arregl\w*|hotfix|patches)\b/i;
const HEADING_OTHER_RE =
  /\b(changed|improved|improvements?|performance|perf|optimiz\w*|refactor\w*|updated?|mejoras?|mejorad\w*)\b/i;

// Explicit item overrides & intent matching (Priority 2)
const CONVENTIONAL_BREAKING_RE = /^[a-z]+(?:\([^)]+\))?!\s*:/i;
const CONVENTIONAL_PREFIX_RE =
  /^(feat|fix|perf|refactor|chore|docs|style|test|build|ci|improv|update|change|revert)(?:\([^)]+\))?\s*:\s*/i;

const EXPLICIT_FIX_START_RE =
  /^(?:crash\s+fix(?:es)?|hotfix|bug\s*fix(?:es)?|fix(?:ed|es|ing)?|corregid[oa]s?|corrige|arregl(?:a|o|ad[oa]s?)|solucion(?:a|o|ad[oa]s?))(?:\([^)]+\))?(?:\s*[:\-–—]|\s+|$)/i;
const STRONG_FIX_CONTEXT_RE =
  /\b(?:crash\s+fix(?:es)?|bug\s*fix(?:es)?|hotfix|regression\s+fix|fixed\s+(?:a|an|the)\s+(?:bug|crash|issue|error|glitch|leak|hang|freeze)|corregid[oa]\s+(?:un|una|el|la)\s+(?:error|bug|fallo|crasheo)|arreglad[oa]\s+(?:un|una|el|la)\s+(?:error|bug|fallo))\b/i;

const EXPLICIT_BREAKING_START_RE =
  /^(?:breaking(?:\s+change)?|removed?|deprecated?|eliminad[oa]s?|incompatib\w*|dropped)(?:\s*[:\-–—]|\s+)/i;
const STRONG_BREAKING_CONTEXT_RE =
  /\b(?:breaking\s+change|no\s+longer\s+supported|dropped\s+support|ya\s+no\s+es\s+compatible|incompatible\s+con)\b/i;

const EXPLICIT_FEATURE_START_RE =
  /^(?:added|add(?:s)?|new|feature|introduced?|implemented?|support\s+for|añadid[oa]s?|añade|anadid[oa]s?|agregad[oa]s?|agrega|nuev[oa]s?|implementad[oa]s?|implementa|soporte\s+para|incorporad[oa]s?|incorpora)(?:\s*[:\-–—]|\s+)/i;

// Line noise filters (tested on both raw text before URL stripping and cleaned text)
const NOISE_PROMO_RE =
  /(?:ko-?fi\.com|patreon\.com|\bpaypal\b|buymeacoffee|discord\.gg|t\.me\/|opencollective|chave\s+aleat[oó]ria|\bpix\b)/i;

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
const BOLD_HEADING_RE = /^\*\*([^*]+)\*\*\s*:?$/;
const BULLET_RE = /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/;
const CHECKBOX_RE = /^\[[ xX]\]\s+/;
const FULL_CHANGELOG_RE = /^(?:\*\*)?full changelog(?:\*\*)?\s*:/i;
const URL_ONLY_RE = /^https?:\/\/\S+$/i;
const PR_OR_COMMIT_ONLY_RE = /^(?:#\d+|[0-9a-f]{7,40})$/i;
const HR_RE = /^(?:[-*_]\s*){3,}$/;
const VERSION_TOKEN_RE = /v?\d+(?:\.\d+)+(?:[-+._][a-z0-9]+)?/gi;
const ALNUM_STRIP_RE = /[^a-z0-9áéíóúüñãõçàèìòùâêîôû]/gi;

export function normalizeReleaseTag(tag: string | null | undefined): string {
  return (tag ?? "").trim().replace(/^v/i, "").toLowerCase();
}

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Ordena las releases de más antigua a más reciente usando `publishedAt` cuando
 * es válido, con desempate por orden inverso del array de entrada (ya que la
 * caché suele llegar de más reciente a más antigua).
 */
export function sortReleasesChronological(
  releases: ReleaseInfo[],
): ReleaseInfo[] {
  return releases
    .map((release, index) => ({
      release,
      index,
      ts: parseTimestamp(release.publishedAt),
    }))
    .sort((a, b) => {
      if (a.ts !== null && b.ts !== null && a.ts !== b.ts) {
        return a.ts - b.ts;
      }
      return b.index - a.index;
    })
    .map((entry) => entry.release);
}

function findReleaseIndex(sorted: ReleaseInfo[], tag: string): number {
  const exact = sorted.findIndex((r) => r.tagName === tag);
  if (exact !== -1) return exact;
  const normalized = normalizeReleaseTag(tag);
  if (!normalized) return -1;
  return sorted.findIndex((r) => normalizeReleaseTag(r.tagName) === normalized);
}

function findLatestRelease(releases: ReleaseInfo[]): ReleaseInfo | null {
  if (releases.length === 0) return null;
  return (
    releases.find((r) => !r.draft && !r.prerelease) ??
    releases.find((r) => !r.draft) ??
    releases[0]
  );
}

export function pickDefaultCompareTags(
  releases: ReleaseInfo[],
  installedVersion: string | null,
): { fromTag: string; toTag: string } | null {
  if (releases.length < 2) return null;

  const sorted = sortReleasesChronological(releases);
  const latest = findLatestRelease(releases) ?? sorted[sorted.length - 1];
  const latestIdx = sorted.findIndex((r) => r.id === latest.id);

  if (installedVersion && installedVersion.trim().length > 0) {
    const installedIdx = findReleaseIndex(sorted, installedVersion);
    if (installedIdx !== -1 && sorted[installedIdx].id !== latest.id) {
      return {
        fromTag: sorted[installedIdx].tagName,
        toTag: latest.tagName,
      };
    }
  }

  if (latestIdx > 0) {
    return {
      fromTag: sorted[latestIdx - 1].tagName,
      toTag: latest.tagName,
    };
  }

  return {
    fromTag: sorted[0].tagName,
    toTag: sorted[1].tagName,
  };
}

function stripHeadingFormatting(heading: string): string {
  return heading
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .trim();
}

function isIgnoredHeading(heading: string): boolean {
  const cleaned = stripHeadingFormatting(heading);
  if (!cleaned) return false;
  if (IGNORED_HEADING_STRICT_RE.test(cleaned)) return true;
  if (
    IGNORED_HEADING_SUPPORT_RE.test(cleaned) &&
    !CHANGELOG_HEADING_ACTION_RE.test(cleaned)
  ) {
    return true;
  }
  return false;
}

function classifyHeading(heading: string): ChangeCategory | null {
  const cleaned = stripHeadingFormatting(heading);
  if (!cleaned) return null;
  if (GENERIC_CHANGELOG_HEADING_RE.test(cleaned)) return null;
  if (HEADING_BREAKING_RE.test(cleaned)) return "breaking";
  if (HEADING_FIXES_RE.test(cleaned)) return "fixes";
  if (HEADING_FEATURES_RE.test(cleaned)) return "features";
  if (HEADING_OTHER_RE.test(cleaned)) return "other";
  return null;
}

function classifyItem(
  text: string,
  headingCategory: ChangeCategory | null,
): ChangeCategory {
  // Explicit fix override applies even inside another clear author heading
  if (EXPLICIT_FIX_START_RE.test(text)) {
    return "fixes";
  }

  // Priority 1: Author's explicit section heading
  if (headingCategory) {
    return headingCategory;
  }

  // Priority 2: Intent inferred strictly from the item text
  if (
    CONVENTIONAL_BREAKING_RE.test(text) ||
    EXPLICIT_BREAKING_START_RE.test(text) ||
    STRONG_BREAKING_CONTEXT_RE.test(text)
  ) {
    return "breaking";
  }

  const prefixMatch = text.match(CONVENTIONAL_PREFIX_RE);
  if (prefixMatch) {
    const prefix = prefixMatch[1].toLowerCase();
    if (prefix === "fix") return "fixes";
    if (prefix === "feat") return "features";
    if (STRONG_FIX_CONTEXT_RE.test(text)) return "fixes";
    return "other";
  }

  if (STRONG_FIX_CONTEXT_RE.test(text)) {
    return "fixes";
  }

  if (EXPLICIT_FEATURE_START_RE.test(text)) {
    return "features";
  }

  return "other";
}

function cleanChangeText(raw: string): string {
  let text = raw.trim();
  text = text.replace(CHECKBOX_RE, "");

  // Convert Markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");

  // Remove inline HTML tags
  text = text.replace(/<[^>]+>/g, " ");

  // Remove GitHub auto-generated trailer noise
  text = text.replace(/\s+by\s+@[\w.-]+\s+in\s+https?:\/\/\S+/gi, "");
  text = text.replace(/\s+in\s+https?:\/\/\S+/gi, "");
  text = text.replace(/\s*\(https?:\/\/[^)]+\)/gi, "");

  // Strip surrounding bold/backtick wrappers
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/`([^`]+)`/g, "$1");

  // Collapse whitespace
  text = text.replace(/\s+/g, " ").trim();

  // Strip trailing standalone PR number only if there is meaningful text before it
  const withoutTrailingPr = text.replace(/\s+\(#\d+\)$/, "").trim();
  if (withoutTrailingPr.length >= MIN_USEFUL_CHARS) {
    text = withoutTrailingPr;
  }

  return text;
}

function isNoiseLine(raw: string, cleaned: string): boolean {
  if (!cleaned) return true;
  if (FULL_CHANGELOG_RE.test(raw.trim()) || FULL_CHANGELOG_RE.test(cleaned)) {
    return true;
  }
  if (URL_ONLY_RE.test(raw.trim()) || URL_ONLY_RE.test(cleaned)) return true;
  if (PR_OR_COMMIT_ONLY_RE.test(cleaned)) return true;
  if (HR_RE.test(cleaned)) return true;

  // Discard donation/social/promo lines (check raw before URLs are stripped)
  if (NOISE_PROMO_RE.test(raw) || NOISE_PROMO_RE.test(cleaned)) return true;

  // Discard empty labels/headers ending in ":" without content after them
  if (cleaned.endsWith(":")) return true;

  // Discard lines with fewer than 10 useful alphanumeric characters
  const alnum = cleaned.replace(ALNUM_STRIP_RE, "");
  return alnum.length < MIN_USEFUL_CHARS;
}

function dedupeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(ALNUM_STRIP_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Collects normalized keys for every line and bullet in the base release body
 * so repeated instructions, requirements, and footers are excluded from newer
 * releases automatically.
 */
function extractBaselineKeys(body: string | null): Set<string> {
  const keys = new Set<string>();
  if (!body || !body.trim()) return keys;

  const withoutComments = body.replace(/<!--[\s\S]*?-->/g, "");
  const lines = withoutComments.split(/\r?\n/);

  let inCodeBlock = false;
  let currentBullet = "";

  const addKey = (raw: string) => {
    const cleaned = cleanChangeText(raw);
    const key = dedupeKey(cleaned);
    if (key) keys.add(key);
  };

  const flushBullet = () => {
    if (!currentBullet) return;
    addKey(currentBullet);
    currentBullet = "";
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      flushBullet();
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;
    if (!trimmed) {
      flushBullet();
      continue;
    }

    const bulletMatch = rawLine.match(BULLET_RE);
    if (bulletMatch) {
      flushBullet();
      currentBullet = bulletMatch[1];
      addKey(bulletMatch[1]);
      continue;
    }

    if (currentBullet && /^\s{2,}/.test(rawLine)) {
      currentBullet += ` ${trimmed}`;
      addKey(trimmed);
      continue;
    }

    flushBullet();
    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      addKey(headingMatch[2]);
      continue;
    }
    addKey(trimmed);
  }

  flushBullet();
  return keys;
}

interface RawExtractedItem {
  text: string;
  headingCategory: ChangeCategory | null;
}

function extractReleaseItems(body: string | null): RawExtractedItem[] {
  if (!body || !body.trim()) return [];

  // Strip HTML comments first
  const withoutComments = body.replace(/<!--[\s\S]*?-->/g, "");
  const lines = withoutComments.split(/\r?\n/);

  const bulletItems: RawExtractedItem[] = [];
  const fallbackLines: RawExtractedItem[] = [];

  let inCodeBlock = false;
  let headingCategory: ChangeCategory | null = null;
  let ignoredSectionLevel: number | null = null;
  let currentBullet: {
    raw: string;
    headingCategory: ChangeCategory | null;
  } | null = null;

  const flushBullet = () => {
    if (!currentBullet) return;
    const cleaned = cleanChangeText(currentBullet.raw);
    if (!isNoiseLine(currentBullet.raw, cleaned)) {
      bulletItems.push({
        text: cleaned,
        headingCategory: currentBullet.headingCategory,
      });
    }
    currentBullet = null;
  };

  const handleHeading = (level: number, title: string) => {
    flushBullet();

    // Stay inside an ignored parent section until a heading of same or higher level appears
    if (ignoredSectionLevel !== null && level > ignoredSectionLevel) {
      return;
    }

    if (isIgnoredHeading(title)) {
      ignoredSectionLevel = level;
      headingCategory = null;
      return;
    }

    ignoredSectionLevel = null;
    headingCategory = classifyHeading(title);
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      flushBullet();
      inCodeBlock = !inCodeBlock;
      continue;
    }

    if (inCodeBlock) continue;

    if (!trimmed) {
      flushBullet();
      continue;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      handleHeading(headingMatch[1].length, headingMatch[2]);
      continue;
    }

    const boldHeadingMatch = trimmed.match(BOLD_HEADING_RE);
    if (boldHeadingMatch) {
      const label = boldHeadingMatch[1];
      if (isIgnoredHeading(label) || classifyHeading(label) !== null) {
        handleHeading(7, label);
        continue;
      }
      if (trimmed.endsWith(":")) {
        flushBullet();
        continue;
      }
    }

    // Skip all lines inside ignored non-changelog sections
    if (ignoredSectionLevel !== null) {
      flushBullet();
      continue;
    }

    if (HR_RE.test(trimmed)) {
      flushBullet();
      continue;
    }

    const bulletMatch = rawLine.match(BULLET_RE);
    if (bulletMatch) {
      flushBullet();
      currentBullet = {
        raw: bulletMatch[1],
        headingCategory,
      };
      continue;
    }

    // Continuation line indented under the current bullet
    if (currentBullet && /^\s{2,}/.test(rawLine)) {
      currentBullet.raw += ` ${trimmed}`;
      continue;
    }

    flushBullet();

    const cleanedFallback = cleanChangeText(trimmed);
    if (!isNoiseLine(trimmed, cleanedFallback)) {
      fallbackLines.push({
        text: cleanedFallback,
        headingCategory,
      });
    }
  }

  flushBullet();

  return bulletItems.length > 0 ? bulletItems : fallbackLines;
}

function normalizeAssetPattern(name: string): string {
  return name.toLowerCase().replace(VERSION_TOKEN_RE, "<ver>");
}

function computeAssetDiff(
  fromRelease: ReleaseInfo | null,
  toRelease: ReleaseInfo | null,
): AssetDiff {
  const fromAssets = fromRelease?.assets ?? [];
  const toAssets = toRelease?.assets ?? [];

  const added: AssetInfo[] = [];
  const removed: AssetInfo[] = [];
  const changed: AssetSizeChange[] = [];

  const fromByName = new Map<string, AssetInfo>();
  for (const asset of fromAssets) {
    fromByName.set(asset.name, asset);
  }

  const matchedFromNames = new Set<string>();
  const unmatchedTo: AssetInfo[] = [];

  // Pass 1: exact filename match
  for (const asset of toAssets) {
    const prev = fromByName.get(asset.name);
    if (prev) {
      matchedFromNames.add(prev.name);
      const deltaBytes = asset.size - prev.size;
      if (deltaBytes !== 0) {
        changed.push({
          name: asset.name,
          previousName: prev.name,
          fromSize: prev.size,
          toSize: asset.size,
          deltaBytes,
        });
      }
    } else {
      unmatchedTo.push(asset);
    }
  }

  // Pass 2: version-agnostic pattern match (e.g. app-1.0.zip -> app-1.1.zip)
  const unmatchedFromByPattern = new Map<string, AssetInfo[]>();
  for (const asset of fromAssets) {
    if (matchedFromNames.has(asset.name)) continue;
    const key = normalizeAssetPattern(asset.name);
    const list = unmatchedFromByPattern.get(key) ?? [];
    list.push(asset);
    unmatchedFromByPattern.set(key, list);
  }

  for (const asset of unmatchedTo) {
    const key = normalizeAssetPattern(asset.name);
    const candidates = unmatchedFromByPattern.get(key);
    if (candidates && candidates.length > 0) {
      const prev = candidates.shift()!;
      matchedFromNames.add(prev.name);
      const deltaBytes = asset.size - prev.size;
      if (deltaBytes !== 0) {
        changed.push({
          name: asset.name,
          previousName: prev.name,
          fromSize: prev.size,
          toSize: asset.size,
          deltaBytes,
        });
      }
    } else {
      added.push(asset);
    }
  }

  for (const asset of fromAssets) {
    if (!matchedFromNames.has(asset.name)) {
      removed.push(asset);
    }
  }

  return { added, removed, changed };
}

function diffStringSets(
  fromList: string[] | undefined,
  toList: string[] | undefined,
): { added: string[]; removed: string[] } {
  const fromMap = new Map<string, string>();
  const toMap = new Map<string, string>();

  for (const item of fromList ?? []) {
    const trimmed = item.trim();
    if (trimmed) fromMap.set(trimmed.toLowerCase(), trimmed);
  }
  for (const item of toList ?? []) {
    const trimmed = item.trim();
    if (trimmed) toMap.set(trimmed.toLowerCase(), trimmed);
  }

  const added: string[] = [];
  const removed: string[] = [];

  for (const [key, value] of toMap) {
    if (!fromMap.has(key)) added.push(value);
  }
  for (const [key, value] of fromMap) {
    if (!toMap.has(key)) removed.push(value);
  }

  return { added, removed };
}

function emptyCategories(): Record<ChangeCategory, ReleaseChangeItem[]> {
  return {
    breaking: [],
    features: [],
    fixes: [],
    other: [],
  };
}

export function compareReleases(
  releases: ReleaseInfo[],
  fromTag: string,
  toTag: string,
): ReleaseDiffResult {
  const sorted = sortReleasesChronological(releases);
  const fromIdx = findReleaseIndex(sorted, fromTag);
  const toIdx = findReleaseIndex(sorted, toTag);

  const fromRelease = fromIdx !== -1 ? sorted[fromIdx] : null;
  const toRelease = toIdx !== -1 ? sorted[toIdx] : null;

  if (!fromRelease || !toRelease) {
    return {
      fromRelease,
      toRelease,
      releasesInRange: [],
      versionJumpCount: 0,
      daysElapsed: null,
      isSameVersion: false,
      isReversed: false,
      categories: emptyCategories(),
      totalChanges: 0,
      assetDiff: { added: [], removed: [], changed: [] },
      compatibilityDiff: {
        addedLoaders: [],
        removedLoaders: [],
        addedGameVersions: [],
        removedGameVersions: [],
      },
      hasAssetOrCompatChanges: false,
    };
  }

  const isSameVersion = fromRelease.id === toRelease.id;
  const isReversed = fromIdx > toIdx;
  const versionJumpCount = Math.abs(toIdx - fromIdx);

  const releasesInRange = isSameVersion
    ? []
    : isReversed
      ? sorted.slice(toIdx + 1, fromIdx + 1)
      : sorted.slice(fromIdx + 1, toIdx + 1);

  const fromTs = parseTimestamp(fromRelease.publishedAt);
  const toTs = parseTimestamp(toRelease.publishedAt);
  const daysElapsed =
    fromTs !== null && toTs !== null
      ? Math.round(Math.abs(toTs - fromTs) / MS_PER_DAY)
      : null;

  const categories = emptyCategories();
  const baseRelease = isReversed ? toRelease : fromRelease;
  const baseKeys = isSameVersion
    ? new Set<string>()
    : extractBaselineKeys(baseRelease.body);
  const seenKeys = new Set<string>();
  let totalChanges = 0;

  if (!isSameVersion) {
    // Walk newest-first inside the range so deduplication keeps the latest release tag reference
    const orderedForExtraction = [...releasesInRange].reverse();
    for (const release of orderedForExtraction) {
      const items = extractReleaseItems(release.body);
      for (let i = 0; i < items.length; i++) {
        const raw = items[i];
        const key = dedupeKey(raw.text);
        if (!key || baseKeys.has(key) || seenKeys.has(key)) continue;
        seenKeys.add(key);

        const category = classifyItem(raw.text, raw.headingCategory);
        categories[category].push({
          id: `${release.id}-${i}-${key.slice(0, 24)}`,
          text: raw.text,
          category,
          releaseTag: release.tagName,
          releaseId: release.id,
        });
        totalChanges += 1;
      }
    }
  }

  const assetDiff = isSameVersion
    ? { added: [], removed: [], changed: [] }
    : computeAssetDiff(fromRelease, toRelease);

  const loaderDiff = isSameVersion
    ? { added: [], removed: [] }
    : diffStringSets(fromRelease.loaders, toRelease.loaders);

  const mcVersionDiff = isSameVersion
    ? { added: [], removed: [] }
    : diffStringSets(fromRelease.gameVersions, toRelease.gameVersions);

  const compatibilityDiff: CompatibilityDiff = {
    addedLoaders: loaderDiff.added,
    removedLoaders: loaderDiff.removed,
    addedGameVersions: mcVersionDiff.added,
    removedGameVersions: mcVersionDiff.removed,
  };

  const hasAssetOrCompatChanges =
    assetDiff.added.length +
      assetDiff.removed.length +
      assetDiff.changed.length +
      compatibilityDiff.addedLoaders.length +
      compatibilityDiff.removedLoaders.length +
      compatibilityDiff.addedGameVersions.length +
      compatibilityDiff.removedGameVersions.length >
    0;

  return {
    fromRelease,
    toRelease,
    releasesInRange,
    versionJumpCount,
    daysElapsed,
    isSameVersion,
    isReversed,
    categories,
    totalChanges,
    assetDiff,
    compatibilityDiff,
    hasAssetOrCompatChanges,
  };
}
