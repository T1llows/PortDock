import type { ProviderKind, TrackedRepo } from "../types";

export const DEFAULT_GITHUB_BASE_URL = "https://github.com";
export const DEFAULT_CODEBERG_BASE_URL = "https://codeberg.org";
export const DEFAULT_GITLAB_BASE_URL = "https://gitlab.com";

export type ProviderPreset =
  | "github"
  | "codeberg"
  | "gitlab"
  | "gitea-custom"
  | "gitlab-custom";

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
  if (provider === "github" || host === "github.com") return "github";
  if (provider === "gitea" && host === "codeberg.org") return "codeberg";
  if (provider === "gitlab" && host === "gitlab.com") return "gitlab";
  if (provider === "gitlab") return "gitlab-custom";
  return "gitea-custom";
}

export function getRepoWebUrl(
  repo: Pick<TrackedRepo, "baseUrl" | "owner" | "repo">,
): string {
  return `${normalizeBaseUrl(repo.baseUrl)}/${repo.owner}/${repo.repo}`;
}

export function getProviderDisplayInfo(
  repo: Pick<TrackedRepo, "provider" | "baseUrl">,
): { label: string; host: string; fullLabel: string } {
  const host = extractHost(repo.baseUrl);
  const hostLower = host.toLowerCase();

  let label: string;
  if (repo.provider === "github") {
    label = "GitHub";
  } else if (repo.provider === "gitlab") {
    label = "GitLab";
  } else if (hostLower === "codeberg.org") {
    label = "Codeberg";
  } else {
    label = "Gitea";
  }

  return {
    label,
    host,
    fullLabel: hostLower === "github.com" || hostLower === "codeberg.org" || hostLower === "gitlab.com"
      ? label
      : `${label} · ${host}`,
  };
}

export interface ParsedPastedUrl {
  preset: ProviderPreset;
  baseUrl: string;
  slug: string;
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
  const looksLikeHostUrl =
    hasScheme || (parts.length >= 3 && parts[0].replace(/^www\./i, "").includes("."));

  if (!looksLikeHostUrl || parts.length < 3) return null;

  const scheme = /^http:\/\//i.test(trimmed) ? "http" : "https";
  const hostNoWww = parts[0].replace(/^www\./i, "");
  const hostLower = hostNoWww.toLowerCase();
  const pathRest = parts.slice(1).join("/");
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
    preset = currentPreset === "gitlab-custom" || currentPreset === "gitlab"
      ? "gitlab-custom"
      : "gitea-custom";
    baseUrl = `${scheme}://${hostNoWww}`;
  }

  let owner: string;
  let repoRaw: string;

  if ((preset === "gitlab" || preset === "gitlab-custom") && pathParts.length >= 3) {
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
