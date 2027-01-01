export type ProviderKind =
  | "github"
  | "gitea"
  | "gitlab"
  | "modrinth"
  | "hangar"
  | "curseforge";

export interface AssetInfo {
  id: string;
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string | null;
  downloadCount: number | null;
  digest?: string | null;
  externalOnly?: boolean;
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
  gameVersions?: string[];
  loaders?: string[];
  channel?: string | null;
}

export interface ReadmeInfo {
  content: string;
  htmlUrl: string | null;
  downloadUrl: string | null;
  path: string | null;
  etag: string | null;
  fetchedAt: string | null;
}

export interface TrackedRepo {
  id: string;
  alias: string;
  provider: ProviderKind;
  baseUrl: string;
  owner: string;
  repo: string;
  etag: string | null;
  installedVersion: string | null;
  latestVersion: string | null;
  hasUpdate: boolean;
  lastCheckedAt: string | null;
  cachedReleases: ReleaseInfo[];
  cachedReadme: ReadmeInfo | null;
  readmeEtag: string | null;
  readmeMissing: boolean;
  readmeFetchedAt: string | null;
  installPath: string | null;
  customInstallDir: string | null;
  executablePath: string | null;
  preferredLoader?: string | null;
  preferredGameVersion?: string | null;
  includePrereleases?: boolean;
  installedFileName?: string | null;
  projectType?: string | null;
}

export interface AppearanceSettings {
  presetId: string;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface ProviderTokens {
  github: string | null;
  gitlab: string | null;
  codeberg: string | null;
  curseforge: string | null;
}

export interface AppSettings {
  providerTokens: ProviderTokens;
  customHostTokens: Record<string, string>;
  virustotalApiKey: string | null;
  baseInstallDir: string | null;
  minecraftModsDir: string | null;
  minecraftModpacksDir: string | null;
  autoExtractZip: boolean;
  deleteZipAfterExtract: boolean;
  verifySha256: boolean;
  themeOnboardingCompleted: boolean;
  downloadSetupCompleted: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
  backgroundCheckEnabled: boolean;
  checkIntervalMinutes: number;
  notificationsEnabled: boolean;
  showHomeOnStart: boolean;
  appearance: AppearanceSettings;
  language: "es" | "en" | null;
  languageOnboardingCompleted: boolean;
}

export interface UpdateFoundEvent {
  repoId: string;
  alias: string;
  version: string;
}

export interface ReadmeResponse {
  repo: TrackedRepo;
  readme: ReadmeInfo | null;
  notModified: boolean;
  fromCache: boolean;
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

export type InstallStrategy = "fresh" | "replace" | "backup";

export type DownloadStage =
  | "downloading"
  | "verifying"
  | "checksumMismatch"
  | "backingUp"
  | "extracting"
  | "completed"
  | "cancelled"
  | "error";

export type ChecksumAlgorithm = "sha256" | "sha512";

export type ChecksumVerification =
  | { status: "verified"; sha256: string; algorithm?: ChecksumAlgorithm | null }
  | {
      status: "mismatch";
      expected: string;
      actual: string;
      algorithm?: ChecksumAlgorithm | null;
    }
  | { status: "unavailable"; actual: string }
  | { status: "skipped" };

export interface DownloadProgressEvent {
  downloadId: string;
  repoId: string;
  releaseTag: string;
  assetName: string;
  stage: DownloadStage;
  downloadedBytes: number;
  totalBytes: number | null;
  percentage: number;
  speedBytesPerSec: number;
  message: string | null;
  checksum?: ChecksumVerification | null;
  savedFilePath?: string | null;
}

export interface DefaultMinecraftDirs {
  modsDir: string;
  modpacksDir: string;
}

export interface ExistingInstallInfo {
  exists: boolean;
  installPath: string;
  currentVersion: string | null;
}

export type OnlineSearchProvider =
  | "github"
  | "modrinth"
  | "hangar"
  | "curseforge"
  | "gitlab"
  | "codeberg";

export type ExploreSortField =
  | "relevance"
  | "updated"
  | "popularity"
  | "downloads"
  | "name";

export type ExploreSortDirection = "desc" | "asc";

export interface OnlineSearchResult {
  provider: OnlineSearchProvider | string;
  id: string;
  title: string;
  author: string;
  description: string;
  url: string;
  icon_url: string | null;
  banner_url: string | null;
  language: string | null;
  popularity: number;
  popularity_kind: "stars" | "downloads" | string;
  project_type: string | null;
  loaders: string[];
  updated_at?: string | null;
  downloads?: number | null;
  stars?: number | null;
}

export interface OnlineSearchResponse {
  results: OnlineSearchResult[];
  errors_by_provider: Record<string, string>;
}

export interface DownloadResult {
  repo: TrackedRepo;
  installPath: string;
  backupPath: string | null;
  extracted: boolean;
  checksum: ChecksumVerification;
  pendingDownloadId: string | null;
  savedFilePath?: string | null;
}

export type VirusTotalScanStatus =
  | "clean"
  | "suspicious"
  | "malicious"
  | "pending";

export type VirusTotalScanMode = "file_hash" | "url";

export interface VirusTotalScanResult {
  status: VirusTotalScanStatus;
  scan_mode: VirusTotalScanMode;
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  total_engines: number;
  permalink: string;
  cached: boolean;
  last_analysis_date?: number | null;
}

export type VirusTotalErrorCode =
  | "MissingApiKey"
  | "InvalidApiKey"
  | "RateLimited"
  | "InvalidInput"
  | "Network"
  | "ApiError";

export interface VirusTotalError {
  code: VirusTotalErrorCode;
  message: string;
}

export interface PlatformInfo {
  platform: string;
  isMobile: boolean;
}

export interface SyncAccountProfile {
  login: string;
  name: string | null;
  avatar_url: string | null;
}

export interface DeviceLoginStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type DeviceLoginCheckResult =
  | { status: "authorized"; account: SyncAccountProfile }
  | { status: "pending"; interval: number }
  | { status: "slow_down"; interval: number }
  | { status: "expired" }
  | { status: "denied" }
  | { status: "retry"; message: string };

export interface SyncStatus {
  connected: boolean;
  account: SyncAccountProfile | null;
  auto_sync: boolean;
  last_synced_at: string | null;
  gist_id: string | null;
}

export interface SyncNowResult {
  gist_id: string;
  last_synced_at: string;
  total_repositories: number;
  added_local: number;
  updated_local: number;
  removed_local: number;
  uploaded_repositories: number;
}
