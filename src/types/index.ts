export type ProviderKind = "github";

export interface AssetInfo {
  id: string;
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string | null;
  downloadCount: number | null;
}

export interface ReleaseInfo {
  id: string;
  tagName: string;
  name: string;
  body: string | null;
  htmlUrl: string;
  publishedAt: string | null;
  prerelease: boolean;
  draft: boolean;
  assets: AssetInfo[];
}

export interface ReadmeInfo {
  content: string;
  htmlUrl: string | null;
}

export interface TrackedRepo {
  id: string;
  alias: string;
  provider: ProviderKind;
  owner: string;
  repo: string;
  etag: string | null;
  installedVersion: string | null;
  latestVersion: string | null;
  hasUpdate: boolean;
  lastCheckedAt: string | null;
  cachedReleases: ReleaseInfo[];
}

export interface AppSettings {
  githubToken: string | null;
}

export interface CheckUpdateResponse {
  repo: TrackedRepo;
  notModified: boolean;
}

export interface CheckAllItem {
  id: string;
  repo: TrackedRepo | null;
  notModified: boolean;
  error: string | null;
}
