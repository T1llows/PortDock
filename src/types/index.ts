export type ProviderKind = "github" | "gitea" | "gitlab";

export interface AssetInfo {
  id: string;
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string | null;
  downloadCount: number | null;
  digest?: string | null;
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
}

export interface AppearanceSettings {
  presetId: string;
  primaryColor: string | null;
  secondaryColor: string | null;
}

export interface AppSettings {
  githubToken: string | null;
  virustotalApiKey: string | null;
  baseInstallDir: string | null;
  autoExtractZip: boolean;
  deleteZipAfterExtract: boolean;
  themeOnboardingCompleted: boolean;
  downloadSetupCompleted: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
  backgroundCheckEnabled: boolean;
  checkIntervalMinutes: number;
  notificationsEnabled: boolean;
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
  | "backingUp"
  | "extracting"
  | "completed"
  | "cancelled"
  | "error";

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
}

export interface ExistingInstallInfo {
  exists: boolean;
  installPath: string;
  currentVersion: string | null;
}

export interface DownloadResult {
  repo: TrackedRepo;
  installPath: string;
  backupPath: string | null;
  extracted: boolean;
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
