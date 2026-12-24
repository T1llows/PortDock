import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  CheckAllItem,
  CheckUpdateResponse,
  ReadmeInfo,
  TrackedRepo,
} from "../types";

export const api = {
  listRepositories(): Promise<TrackedRepo[]> {
    return invoke<TrackedRepo[]>("list_repositories");
  },

  addRepository(
    input: string,
    alias?: string,
    provider?: string,
  ): Promise<TrackedRepo> {
    return invoke<TrackedRepo>("add_repository", {
      input,
      alias: alias?.trim() || null,
      provider: provider || null,
    });
  },

  removeRepository(id: string): Promise<void> {
    return invoke<void>("remove_repository", { id });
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

  fetchRepoReadme(id: string): Promise<ReadmeInfo | null> {
    return invoke<ReadmeInfo | null>("fetch_repo_readme", { id });
  },

  getSettings(): Promise<AppSettings> {
    return invoke<AppSettings>("get_settings");
  },

  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return invoke<AppSettings>("save_settings", { settings });
  },

  getDataDirPath(): Promise<string> {
    return invoke<string>("get_data_dir_path");
  },
};
