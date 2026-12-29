import type { ProviderKind, ReleaseInfo, TrackedRepo } from "../types";

export const DEFAULT_GITHUB_BASE_URL = "https://github.com";
export const DEFAULT_CODEBERG_BASE_URL = "https://codeberg.org";
export const DEFAULT_GITLAB_BASE_URL = "https://gitlab.com";
export const DEFAULT_MODRINTH_BASE_URL = "https://modrinth.com";
export const DEFAULT_HANGAR_BASE_URL = "https://hangar.papermc.io";
export const DEFAULT_CURSEFORGE_BASE_URL = "https://www.curseforge.com";

export type ProviderPreset =
  | "github"
  | "codeberg"
  | "gitlab"
  | "modrinth"
  | "hangar"
  | "curseforge"
  | "gitea-custom"
  | "gitlab-custom";

export type ProviderBadgeVariant =
  | "modrinth"
  | "curseforge"
  | "hangar"
  | "default";

export type SidebarPlatformGroupId =
  | "github"
  | "gitlab"
  | "codeberg"
  | "gitea"
  | "modrinth"
  | "hangar"
  | "curseforge";

export const SIDEBAR_PLATFORM_ORDER: readonly SidebarPlatformGroupId[] = [
  "github",
  "gitlab",
  "codeberg",
  "gitea",
  "modrinth",
  "hangar",
  "curseforge",
] as const;

export interface SidebarPlatformGroupMeta {
  id: SidebarPlatformGroupId;
  label: string;
  variant: ProviderBadgeVariant;
}

const SIDEBAR_PLATFORM_META: Record<
  SidebarPlatformGroupId,
  SidebarPlatformGroupMeta
> = {
  github: { id: "github", label: "GitHub", variant: "default" },
  gitlab: { id: "gitlab", label: "GitLab", variant: "default" },
  codeberg: { id: "codeberg", label: "Codeberg", variant: "default" },
  gitea: { id: "gitea", label: "Gitea / Forgejo", variant: "default" },
  modrinth: { id: "modrinth", label: "Modrinth", variant: "modrinth" },
  hangar: { id: "hangar", label: "Hangar", variant: "hangar" },
  curseforge: { id: "curseforge", label: "CurseForge", variant: "curseforge" },
};

export function getSidebarPlatformGroupId(
  repo: Pick<TrackedRepo, "provider" | "baseUrl">,
): SidebarPlatformGroupId {
  if (repo.provider === "modrinth") return "modrinth";
  if (repo.provider === "hangar") return "hangar";
  if (repo.provider === "curseforge") return "curseforge";
  if (repo.provider === "github") return "github";
  if (repo.provider === "gitlab") return "gitlab";
  const hostLower = extractHost(repo.baseUrl).toLowerCase();
  if (hostLower === "codeberg.org") return "codeberg";
  return "gitea";
}

export interface SidebarPlatformGroup {
  meta: SidebarPlatformGroupMeta;
  items: TrackedRepo[];
  updateCount: number;
}

export function groupReposByPlatform(
  repos: TrackedRepo[],
): SidebarPlatformGroup[] {
  const buckets = new Map<SidebarPlatformGroupId, TrackedRepo[]>();
  for (const repo of repos) {
    const groupId = getSidebarPlatformGroupId(repo);
    const list = buckets.get(groupId);
    if (list) {
      list.push(repo);
    } else {
      buckets.set(groupId, [repo]);
    }
  }

  const groups: SidebarPlatformGroup[] = [];
  for (const id of SIDEBAR_PLATFORM_ORDER) {
    const items = buckets.get(id);
    if (!items || items.length === 0) continue;
    groups.push({
      meta: SIDEBAR_PLATFORM_META[id],
      items,
      updateCount: items.filter((r) => r.hasUpdate).length,
    });
  }
  return groups;
}

export interface ProviderPresetOption {
  id: ProviderPreset;
  label: string;
  provider: ProviderKind;
  defaultBaseUrl: string;
  isCustom: boolean;
}

export const PROVIDER_PRESET_OPTIONS: ProviderPresetOption[] = [
  {
    id: "github",
    label: "GitHub",
    provider: "github",
    defaultBaseUrl: DEFAULT_GITHUB_BASE_URL,
    isCustom: false,
  },
  {
    id: "codeberg",
    label: "Codeberg",
    provider: "gitea",
    defaultBaseUrl: DEFAULT_CODEBERG_BASE_URL,
    isCustom: false,
  },
  {
    id: "gitlab",
    label: "GitLab",
    provider: "gitlab",
    defaultBaseUrl: DEFAULT_GITLAB_BASE_URL,
    isCustom: false,
  },
  {
    id: "modrinth",
    label: "Modrinth",
    provider: "modrinth",
    defaultBaseUrl: DEFAULT_MODRINTH_BASE_URL,
    isCustom: false,
  },
  {
    id: "hangar",
    label: "Hangar (PaperMC)",
    provider: "hangar",
    defaultBaseUrl: DEFAULT_HANGAR_BASE_URL,
    isCustom: false,
  },
  {
    id: "curseforge",
    label: "CurseForge",
    provider: "curseforge",
    defaultBaseUrl: DEFAULT_CURSEFORGE_BASE_URL,
    isCustom: false,
  },
  {
    id: "gitea-custom",
    label: "Gitea / Forgejo (Host personalizado)",
    provider: "gitea",
    defaultBaseUrl: "",
    isCustom: true,
  },
  {
    id: "gitlab-custom",
    label: "GitLab (Host personalizado)",
    provider: "gitlab",
    defaultBaseUrl: "",
    isCustom: true,
  },
];

export const MC_LOADER_OPTIONS: string[] = [
  "fabric",
  "forge",
  "neoforge",
  "quilt",
  "paper",
  "velocity",
  "waterfall",
  "spigot",
  "purpur",
  "folia",
];

export const MC_COMMON_VERSIONS: string[] = [
  "1.21.4",
  "1.21.3",
  "1.21.1",
  "1.21",
  "1.20.6",
  "1.20.4",
  "1.20.1",
  "1.19.4",
  "1.19.2",
  "1.18.2",
  "1.16.5",
];

const LOADER_LABELS: Record<string, string> = {
  fabric: "Fabric",
  forge: "Forge",
  neoforge: "NeoForge",
  quilt: "Quilt",
  paper: "Paper",
  velocity: "Velocity",
  waterfall: "Waterfall",
  spigot: "Spigot",
  purpur: "Purpur",
  folia: "Folia",
  bukkit: "Bukkit",
  bungeecord: "BungeeCord",
  liteloader: "LiteLoader",
  rift: "Rift",
  datapack: "Datapack",
  minecraft: "Minecraft",
};

export function isMinecraftProvider(
  kind: ProviderKind | ProviderPreset,
): boolean {
  return kind === "modrinth" || kind === "hangar" || kind === "curseforge";
}

export function formatLoaderLabel(loader: string): string {
  const lower = loader.trim().toLowerCase();
  if (!lower) return loader;
  return (
    LOADER_LABELS[lower] ?? lower.charAt(0).toUpperCase() + lower.slice(1)
  );
}

function compareMcVersionsDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10));
  const pb = b.split(".").map((n) => parseInt(n, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number.isFinite(pa[i]) ? pa[i] : -1;
    const nb = Number.isFinite(pb[i]) ? pb[i] : -1;
    if (na !== nb) return nb - na;
  }
  return b.localeCompare(a);
}

export function formatGameVersionsPill(
  versions: string[] | undefined,
): { short: string; full: string } | null {
  if (!versions || versions.length === 0) return null;
  const unique = Array.from(
    new Set(versions.map((v) => v.trim()).filter(Boolean)),
  );
  if (unique.length === 0) return null;

  const sorted = [...unique].sort(compareMcVersionsDesc);
  const full = sorted.join(", ");

  if (sorted.length === 1) {
    return { short: `MC ${sorted[0]}`, full };
  }

  const newest = sorted[0];
  const oldest = sorted[sorted.length - 1];
  const bothSemver =
    /^\d+\.\d+(\.\d+)?$/.test(newest) && /^\d+\.\d+(\.\d+)?$/.test(oldest);

  if (bothSemver && sorted.length >= 2) {
    return {
      short: `MC ${oldest} – ${newest}`,
      full,
    };
  }

  return {
    short: `MC ${newest} (+${sorted.length - 1})`,
    full,
  };
}

export function releaseMatchesModFilters(
  release: ReleaseInfo,
  preferredLoader: string | null | undefined,
  preferredGameVersion: string | null | undefined,
  includePrereleases: boolean,
): boolean {
  if (release.draft) return false;

  const loader = preferredLoader?.trim();
  if (loader) {
    const matchesLoader = (release.loaders ?? []).some(
      (l) => l.toLowerCase() === loader.toLowerCase(),
    );
    if (!matchesLoader) return false;
  }

  const gameVer = preferredGameVersion?.trim();
  if (gameVer) {
    const matchesGameVer = (release.gameVersions ?? []).some(
      (v) => v.toLowerCase() === gameVer.toLowerCase(),
    );
    if (!matchesGameVer) return false;
  }

  if (!includePrereleases) {
    const isChannelPrerelease =
      release.channel != null &&
      release.channel.trim() !== "" &&
      release.channel.toLowerCase() !== "release";
    if (release.prerelease || isChannelPrerelease) {
      return false;
    }
  }

  return true;
}

export function getPresetOption(preset: ProviderPreset): ProviderPresetOption {
  return (
    PROVIDER_PRESET_OPTIONS.find((opt) => opt.id === preset) ??
    PROVIDER_PRESET_OPTIONS[0]
  );
}

export function normalizeBaseUrl(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_GITHUB_BASE_URL;
}

export function extractHost(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  try {
    return new URL(normalized).host.replace(/^www\./i, "");
  } catch {
    return normalized
      .replace(/^https?:\/\//i, "")
      .replace(/^www\./i, "")
      .split("/")[0];
  }
}

export function detectPresetFromRepo(
  provider: ProviderKind,
  baseUrl: string,
): ProviderPreset {
  const host = extractHost(baseUrl).toLowerCase();
  if (provider === "modrinth" || host === "modrinth.com") return "modrinth";
  if (provider === "hangar" || host === "hangar.papermc.io") return "hangar";
  if (provider === "curseforge" || host === "curseforge.com") {
    return "curseforge";
  }
  if (provider === "github" || host === "github.com") return "github";
  if (provider === "gitea" && host === "codeberg.org") return "codeberg";
  if (provider === "gitlab" && host === "gitlab.com") return "gitlab";
  if (provider === "gitlab") return "gitlab-custom";
  return "gitea-custom";
}

export function getRepoWebUrl(
  repo: Pick<TrackedRepo, "provider" | "baseUrl" | "owner" | "repo">,
): string {
  const base = normalizeBaseUrl(repo.baseUrl);
  if (repo.provider === "curseforge") {
    if (
      repo.owner.toLowerCase() === "minecraft" &&
      /^\d+$/.test(repo.repo.trim())
    ) {
      return `${base}/projects/${repo.repo.trim()}`;
    }
    return `${base}/minecraft/${repo.owner}/${repo.repo}`;
  }
  return `${base}/${repo.owner}/${repo.repo}`;
}

export function getProviderDisplayInfo(
  repo: Pick<TrackedRepo, "provider" | "baseUrl">,
): {
  label: string;
  host: string;
  fullLabel: string;
  variant: ProviderBadgeVariant;
  isCustomHost: boolean;
} {
  const host = extractHost(repo.baseUrl);
  const hostLower = host.toLowerCase();

  let label: string;
  let variant: ProviderBadgeVariant = "default";

  if (repo.provider === "modrinth") {
    label = "Modrinth";
    variant = "modrinth";
  } else if (repo.provider === "hangar") {
    label = "Hangar";
    variant = "hangar";
  } else if (repo.provider === "curseforge") {
    label = "CurseForge";
    variant = "curseforge";
  } else if (repo.provider === "github") {
    label = "GitHub";
  } else if (repo.provider === "gitlab") {
    label = "GitLab";
  } else if (hostLower === "codeberg.org") {
    label = "Codeberg";
  } else {
    label = "Gitea";
  }

  const isKnownHost =
    hostLower === "github.com" ||
    hostLower === "codeberg.org" ||
    hostLower === "gitlab.com" ||
    hostLower === "modrinth.com" ||
    hostLower === "hangar.papermc.io" ||
    hostLower === "curseforge.com";

  return {
    label,
    host,
    fullLabel: isKnownHost ? label : `${label} · ${host}`,
    variant,
    isCustomHost: !isKnownHost,
  };
}

export interface ParsedPastedUrl {
  preset: ProviderPreset;
  baseUrl: string;
  slug: string;
}

function normalizeModrinthCategory(raw: string): string {
  switch (raw.trim().toLowerCase()) {
    case "mod":
    case "mods":
      return "mod";
    case "plugin":
    case "plugins":
      return "plugin";
    case "shader":
    case "shaders":
      return "shader";
    case "modpack":
    case "modpacks":
      return "modpack";
    case "resourcepack":
    case "resourcepacks":
      return "resourcepack";
    case "datapack":
    case "datapacks":
      return "datapack";
    default:
      return "project";
  }
}

/**
 * Detects provider, base URL, and `owner/repo` when the user pastes a full repository URL.
 * Returns `null` if the value looks like a shorthand `owner/repo` or is incomplete.
 */
export function parsePastedRepoUrl(
  raw: string,
  currentPreset: ProviderPreset,
): ParsedPastedUrl | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasScheme = /^https?:\/\//i.test(trimmed);
  const cleaned = trimmed
    .replace(/^https?:\/\//i, "")
    .split(/[?#]/)[0]
    .replace(/\/+$/, "");

  const parts = cleaned.split("/").filter(Boolean);
  const hostNoWww = (parts[0] ?? "").replace(/^www\./i, "");
  const hostLower = hostNoWww.toLowerCase();

  const looksLikeHostUrl =
    hasScheme ||
    (parts.length >= 2 &&
      (hostLower === "modrinth.com" ||
        hostLower === "hangar.papermc.io" ||
        hostLower === "curseforge.com")) ||
    (parts.length >= 3 && hostNoWww.includes("."));

  if (!looksLikeHostUrl || parts.length < 2) return null;

  const pathPartsRaw = parts.slice(1).filter(Boolean);
  if (pathPartsRaw.length === 0) return null;

  // Modrinth: /mod/<slug>, /plugin/<slug>, ..., or /<slug>
  if (hostLower === "modrinth.com") {
    if (pathPartsRaw.length === 1) {
      return {
        preset: "modrinth",
        baseUrl: DEFAULT_MODRINTH_BASE_URL,
        slug: `project/${pathPartsRaw[0]}`,
      };
    }
    const category = normalizeModrinthCategory(pathPartsRaw[0]);
    const slug = pathPartsRaw[1];
    if (!slug) return null;
    return {
      preset: "modrinth",
      baseUrl: DEFAULT_MODRINTH_BASE_URL,
      slug: `${category}/${slug}`,
    };
  }

  // Hangar: /<author>/<slug>
  if (hostLower === "hangar.papermc.io") {
    if (pathPartsRaw.length < 2) return null;
    return {
      preset: "hangar",
      baseUrl: DEFAULT_HANGAR_BASE_URL,
      slug: `${pathPartsRaw[0]}/${pathPartsRaw[1]}`,
    };
  }

  // CurseForge: /minecraft/<class>/<slug>, /projects/<id>, or /<class>/<slug>
  if (hostLower === "curseforge.com") {
    if (
      pathPartsRaw.length >= 2 &&
      pathPartsRaw[0].toLowerCase() === "projects" &&
      /^\d+$/.test(pathPartsRaw[1])
    ) {
      return {
        preset: "curseforge",
        baseUrl: DEFAULT_CURSEFORGE_BASE_URL,
        slug: `minecraft/${pathPartsRaw[1]}`,
      };
    }
    if (
      pathPartsRaw.length >= 3 &&
      pathPartsRaw[0].toLowerCase() === "minecraft"
    ) {
      return {
        preset: "curseforge",
        baseUrl: DEFAULT_CURSEFORGE_BASE_URL,
        slug: `${pathPartsRaw[1].toLowerCase()}/${pathPartsRaw[2]}`,
      };
    }
    if (pathPartsRaw.length >= 2) {
      return {
        preset: "curseforge",
        baseUrl: DEFAULT_CURSEFORGE_BASE_URL,
        slug: `${pathPartsRaw[0].toLowerCase()}/${pathPartsRaw[1]}`,
      };
    }
    return null;
  }

  if (parts.length < 3) return null;

  const scheme = /^http:\/\//i.test(trimmed) ? "http" : "https";
  const pathRest = pathPartsRaw.join("/");
  const beforeMarker = pathRest.split("/-/")[0];
  const pathParts = beforeMarker.split("/").filter(Boolean);

  if (pathParts.length < 2) return null;

  let preset: ProviderPreset;
  let baseUrl: string;

  if (hostLower === "github.com") {
    preset = "github";
    baseUrl = DEFAULT_GITHUB_BASE_URL;
  } else if (hostLower === "codeberg.org") {
    preset = "codeberg";
    baseUrl = DEFAULT_CODEBERG_BASE_URL;
  } else if (hostLower === "gitlab.com") {
    preset = "gitlab";
    baseUrl = DEFAULT_GITLAB_BASE_URL;
  } else {
    preset =
      currentPreset === "gitlab-custom" || currentPreset === "gitlab"
        ? "gitlab-custom"
        : "gitea-custom";
    baseUrl = `${scheme}://${hostNoWww}`;
  }

  let owner: string;
  let repoRaw: string;

  if (
    (preset === "gitlab" || preset === "gitlab-custom") &&
    pathParts.length >= 3
  ) {
    const stopMarkers = new Set([
      "releases",
      "tags",
      "blob",
      "tree",
      "raw",
      "issues",
      "merge_requests",
    ]);
    const stopIdx = pathParts.findIndex((p) => stopMarkers.has(p));
    if (stopIdx >= 2) {
      owner = pathParts.slice(0, stopIdx - 1).join("/");
      repoRaw = pathParts[stopIdx - 1];
    } else {
      owner = pathParts.slice(0, -1).join("/");
      repoRaw = pathParts[pathParts.length - 1];
    }
  } else {
    owner = pathParts[0];
    repoRaw = pathParts[1];
  }

  const repo = repoRaw.replace(/\.git$/i, "");
  if (!owner || !repo) return null;

  return {
    preset,
    baseUrl,
    slug: `${owner}/${repo}`,
  };
}

export function getDirectoryUrl(
  fileUrl: string | null | undefined,
): string | undefined {
  if (!fileUrl) return undefined;
  const lastSlash = fileUrl.lastIndexOf("/");
  if (lastSlash === -1) return undefined;
  return fileUrl.slice(0, lastSlash + 1);
}

export function getRawRepoRootUrl(
  repo: Pick<TrackedRepo, "provider" | "baseUrl" | "owner" | "repo">,
  downloadUrl: string | null | undefined,
): string {
  const base = normalizeBaseUrl(repo.baseUrl);

  if (isMinecraftProvider(repo.provider)) {
    return `${base}/`;
  }

  if (repo.provider === "github") {
    if (downloadUrl) {
      const prefix = `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/`;
      if (downloadUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
        const rest = downloadUrl.slice(prefix.length);
        const branch = rest.split("/")[0];
        if (branch) {
          return `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${branch}/`;
        }
      }
    }
    return `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/HEAD/`;
  }

  if (repo.provider === "gitea") {
    if (downloadUrl) {
      const prefix = `${base}/${repo.owner}/${repo.repo}/raw/branch/`;
      if (downloadUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
        const rest = downloadUrl.slice(prefix.length);
        const branch = rest.split("/")[0];
        if (branch) {
          return `${base}/${repo.owner}/${repo.repo}/raw/branch/${branch}/`;
        }
      }
    }
    return `${base}/${repo.owner}/${repo.repo}/raw/branch/main/`;
  }

  // GitLab
  if (downloadUrl) {
    const prefix = `${base}/${repo.owner}/${repo.repo}/-/raw/`;
    if (downloadUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
      const rest = downloadUrl.slice(prefix.length);
      const branch = rest.split("/")[0];
      if (branch) {
        return `${base}/${repo.owner}/${repo.repo}/-/raw/${branch}/`;
      }
    }
  }
  return `${base}/${repo.owner}/${repo.repo}/-/raw/main/`;
}

export function getHtmlRepoRootUrl(
  repo: Pick<TrackedRepo, "provider" | "baseUrl" | "owner" | "repo">,
  htmlUrl: string | null | undefined,
): string {
  const base = normalizeBaseUrl(repo.baseUrl);

  if (isMinecraftProvider(repo.provider)) {
    return `${base}/`;
  }

  if (repo.provider === "github") {
    if (htmlUrl) {
      const prefix = `https://github.com/${repo.owner}/${repo.repo}/blob/`;
      if (htmlUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
        const rest = htmlUrl.slice(prefix.length);
        const branch = rest.split("/")[0];
        if (branch) {
          return `https://github.com/${repo.owner}/${repo.repo}/blob/${branch}/`;
        }
      }
    }
    return `https://github.com/${repo.owner}/${repo.repo}/blob/HEAD/`;
  }

  if (repo.provider === "gitea") {
    if (htmlUrl) {
      const prefix = `${base}/${repo.owner}/${repo.repo}/src/branch/`;
      if (htmlUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
        const rest = htmlUrl.slice(prefix.length);
        const branch = rest.split("/")[0];
        if (branch) {
          return `${base}/${repo.owner}/${repo.repo}/src/branch/${branch}/`;
        }
      }
    }
    return `${base}/${repo.owner}/${repo.repo}/src/branch/main/`;
  }

  // GitLab
  if (htmlUrl) {
    const prefix = `${base}/${repo.owner}/${repo.repo}/-/blob/`;
    if (htmlUrl.toLowerCase().startsWith(prefix.toLowerCase())) {
      const rest = htmlUrl.slice(prefix.length);
      const branch = rest.split("/")[0];
      if (branch) {
        return `${base}/${repo.owner}/${repo.repo}/-/blob/${branch}/`;
      }
    }
  }
  return `${base}/${repo.owner}/${repo.repo}/-/blob/main/`;
}

export function getReleaseMarkdownUrls(
  repo: Pick<TrackedRepo, "provider" | "baseUrl" | "owner" | "repo">,
  releaseTag: string,
): { rawBaseUrl: string; htmlBaseUrl: string } {
  const base = normalizeBaseUrl(repo.baseUrl);
  if (isMinecraftProvider(repo.provider)) {
    return {
      rawBaseUrl: `${base}/`,
      htmlBaseUrl: `${base}/`,
    };
  }
  if (repo.provider === "github") {
    return {
      rawBaseUrl: `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/${releaseTag}/`,
      htmlBaseUrl: `https://github.com/${repo.owner}/${repo.repo}/blob/${releaseTag}/`,
    };
  }
  if (repo.provider === "gitea") {
    return {
      rawBaseUrl: `${base}/${repo.owner}/${repo.repo}/raw/tag/${releaseTag}/`,
      htmlBaseUrl: `${base}/${repo.owner}/${repo.repo}/src/tag/${releaseTag}/`,
    };
  }
  return {
    rawBaseUrl: `${base}/${repo.owner}/${repo.repo}/-/raw/${releaseTag}/`,
    htmlBaseUrl: `${base}/${repo.owner}/${repo.repo}/-/blob/${releaseTag}/`,
  };
}
