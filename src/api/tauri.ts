import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppearanceSettings,
  AppSettings,
  CheckAllItem,
  CheckUpdateResponse,
  DefaultMinecraftDirs,
  DeviceLoginCheckResult,
  DeviceLoginStart,
  DownloadProgressEvent,
  DownloadResult,
  ExistingInstallInfo,
  InstallStrategy,
  OnlineSearchResponse,
  PlatformInfo,
  ReadmeResponse,
  SyncAccountProfile,
  SyncNowResult,
  SyncStatus,
  TrackedRepo,
  UpdateFoundEvent,
  VirusTotalScanResult,
} from "../types";

export const api = {
  listRepositories(): Promise<TrackedRepo[]> {
    return invoke<TrackedRepo[]>("list_repositories");
  },

  addRepository(
    input: string,
    alias?: string,
    provider?: string,
    baseUrl?: string,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("add_repository", {
      input,
      alias: alias?.trim() || null,
      provider: provider || null,
      baseUrl: baseUrl?.trim() || null,
    });
  },

  updateRepository(
    id: string,
    input: string,
    alias?: string,
    provider?: string,
    baseUrl?: string,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("update_repository", {
      id,
      input,
      alias: alias?.trim() || null,
      provider: provider || null,
      baseUrl: baseUrl?.trim() || null,
    });
  },

  removeRepository(id: string): Promise<void> {
    return invoke<void>("remove_repository", { id });
  },

  reorderRepositories(orderedIds: string[]): Promise<TrackedRepo[]> {
    return invoke<TrackedRepo[]>("reorder_repositories", { orderedIds });
  },

  checkRepoUpdates(id: string): Promise<CheckUpdateResponse> {
    return invoke<CheckUpdateResponse>("check_repo_updates", { id });
  },

  checkAllUpdates(): Promise<CheckAllItem[]> {
    return invoke<CheckAllItem[]>("check_all_updates");
  },

  setInstalledVersion(
    id: string,
    version: string | null,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("set_installed_version", { id, version });
  },

  fetchRepoReadme(
    id: string,
    forceRefresh = false,
  ): Promise<ReadmeResponse> {
    return invoke<ReadmeResponse>("fetch_repo_readme", { id, forceRefresh });
  },

  openExternalUrl(url: string): Promise<void> {
    return invoke<void>("open_external_url", { url });
  },

  searchOnlineProjects(params: {
    query: string;
    providers: string[];
    mcProjectType?: string | null;
    limitPerProvider?: number;
    sort?: string | null;
  }): Promise<OnlineSearchResponse> {
    return invoke<OnlineSearchResponse>("search_online_projects", {
      query: params.query,
      providers: params.providers,
      mcProjectType: params.mcProjectType ?? null,
      limitPerProvider: params.limitPerProvider ?? null,
      sort: params.sort ?? null,
    });
  },

  scanAssetVirusTotal(
    downloadUrl: string,
    sha256?: string | null,
  ): Promise<VirusTotalScanResult> {
    return invoke<VirusTotalScanResult>("scan_asset_virustotal", {
      downloadUrl,
      sha256: sha256 ?? null,
    });
  },

  getSettings(): Promise<AppSettings> {
    return invoke<AppSettings>("get_settings");
  },

  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return invoke<AppSettings>("save_settings", { settings });
  },

  setLanguage(language: "es" | "en"): Promise<"es" | "en"> {
    return invoke<"es" | "en">("set_language", { language });
  },

  saveAppearance(appearance: AppearanceSettings): Promise<AppearanceSettings> {
    return invoke<AppearanceSettings>("save_appearance", { appearance });
  },

  getAutostart(): Promise<boolean> {
    return invoke<boolean>("get_autostart");
  },

  setAutostart(enabled: boolean): Promise<boolean> {
    return invoke<boolean>("set_autostart", { enabled });
  },

  onUpdateFound(
    handler: (event: UpdateFoundEvent) => void,
  ): Promise<UnlistenFn> {
    return listen<UpdateFoundEvent>("update-found", (ev) => {
      handler(ev.payload);
    });
  },

  onReposRefreshed(handler: () => void): Promise<UnlistenFn> {
    return listen<null>("repos-refreshed", () => {
      handler();
    });
  },

  getDataDirPath(): Promise<string> {
    return invoke<string>("get_data_dir_path");
  },

  openDataDir(): Promise<string> {
    return invoke<string>("open_data_dir");
  },

  clearVirusTotalCache(): Promise<number> {
    return invoke<number>("clear_virustotal_cache");
  },

  getDefaultInstallDir(): Promise<string> {
    return invoke<string>("get_default_install_dir");
  },

  getDefaultMinecraftDirs(): Promise<DefaultMinecraftDirs> {
    return invoke<DefaultMinecraftDirs>("get_default_minecraft_dirs");
  },

  resolveRepoDownloadDir(
    repoId: string,
    assetName?: string | null,
  ): Promise<string> {
    return invoke<string>("resolve_repo_download_dir", {
      repoId,
      assetName: assetName ?? null,
    });
  },

  openDownloadedFile(path: string): Promise<void> {
    return invoke<void>("open_downloaded_file", { path });
  },

  checkExistingInstallation(
    repoId: string,
    assetName?: string | null,
  ): Promise<ExistingInstallInfo> {
    return invoke<ExistingInstallInfo>("check_existing_installation", {
      repoId,
      assetName: assetName ?? null,
    });
  },

  downloadAndInstallAsset(params: {
    downloadId: string;
    repoId: string;
    releaseTag: string;
    assetName: string;
    downloadUrl: string;
    assetSize: number;
    strategy: InstallStrategy;
  }): Promise<DownloadResult> {
    return invoke<DownloadResult>("download_and_install_asset", params);
  },

  confirmPendingDownload(downloadId: string): Promise<DownloadResult> {
    return invoke<DownloadResult>("confirm_pending_download", { downloadId });
  },

  discardPendingDownload(downloadId: string): Promise<void> {
    return invoke<void>("discard_pending_download", { downloadId });
  },

  cancelDownload(downloadId: string): Promise<void> {
    return invoke<void>("cancel_download", { downloadId });
  },

  onDownloadProgress(
    handler: (event: DownloadProgressEvent) => void,
  ): Promise<UnlistenFn> {
    return listen<DownloadProgressEvent>("download-progress", (ev) => {
      handler(ev.payload);
    });
  },

  openRepoFolder(id: string): Promise<string> {
    return invoke<string>("open_repo_folder", { id });
  },

  listRepoExecutables(id: string): Promise<string[]> {
    return invoke<string[]>("list_repo_executables", { id });
  },

  setRepoCustomInstallDir(
    id: string,
    customInstallDir: string | null,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("set_repo_custom_install_dir", {
      id,
      customInstallDir: customInstallDir?.trim() || null,
    });
  },

  setRepoModFilters(
    id: string,
    preferredLoader: string | null,
    preferredGameVersion: string | null,
    includePrereleases: boolean,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("set_repo_mod_filters", {
      id,
      preferredLoader: preferredLoader?.trim() || null,
      preferredGameVersion: preferredGameVersion?.trim() || null,
      includePrereleases,
    });
  },

  setRepoExecutable(
    id: string,
    executablePath: string | null,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("set_repo_executable", { id, executablePath });
  },

  launchRepoPort(id: string): Promise<void> {
    return invoke<void>("launch_repo_port", { id });
  },

  pickDirectory(initialDir?: string | null): Promise<string | null> {
    return invoke<string | null>("pick_directory", {
      initialDir: initialDir || null,
    });
  },

  pickExecutableFile(initialDir?: string | null): Promise<string | null> {
    return invoke<string | null>("pick_executable_file", {
      initialDir: initialDir || null,
    });
  },

  getPlatformInfo(): Promise<PlatformInfo> {
    return invoke<PlatformInfo>("get_platform_info");
  },

  syncStartDeviceLogin(): Promise<DeviceLoginStart> {
    return invoke<DeviceLoginStart>("sync_start_device_login");
  },

  syncCheckDeviceLogin(
    deviceCode: string,
    interval?: number,
  ): Promise<DeviceLoginCheckResult> {
    return invoke<DeviceLoginCheckResult>("sync_check_device_login", {
      deviceCode,
      interval: interval ?? null,
    });
  },

  syncPollDeviceLogin(
    deviceCode: string,
    interval?: number,
  ): Promise<SyncAccountProfile> {
    return invoke<SyncAccountProfile>("sync_poll_device_login", {
      deviceCode,
      interval: interval ?? null,
    });
  },

  syncDisconnect(): Promise<SyncStatus> {
    return invoke<SyncStatus>("sync_disconnect");
  },

  syncGetStatus(): Promise<SyncStatus> {
    return invoke<SyncStatus>("sync_get_status");
  },

  syncSetAutoSync(enabled: boolean): Promise<SyncStatus> {
    return invoke<SyncStatus>("sync_set_auto_sync", { enabled });
  },

  syncNow(): Promise<SyncNowResult> {
    return invoke<SyncNowResult>("sync_now");
  },
};
