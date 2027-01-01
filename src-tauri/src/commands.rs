use chrono::Utc;
use serde::Serialize;
use std::collections::HashMap;
#[cfg(desktop)]
use std::path::Path;
use std::path::PathBuf;
#[cfg(desktop)]
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

use crate::archive::sanitize_path_segment;
#[cfg(desktop)]
use crate::downloader::resolve_repo_install_dir;
use crate::downloader::{
    dir_has_contents, download_and_install, finalize_install, is_no_extract_asset,
    resolve_base_install_dir, resolve_default_install_dir, resolve_default_minecraft_modpacks_dir,
    resolve_default_minecraft_mods_dir, resolve_effective_project_type,
    resolve_repo_install_dir_for_asset, DownloadOutcome, DownloadRequest, DownloadResult,
    InstallStrategy, PendingChecksumInstall,
};
use crate::providers::{
    infer_project_type_from_coords, parse_repo_input, FetchReadmeResult, FetchReleasesResult,
    ProviderKind, ProviderRegistry, ReadmeInfo, ReleaseInfo,
};
use crate::search::{self, OnlineSearchResponse, SearchCache, SearchCacheKey, SearchTokens};
use crate::storage::{
    clamp_check_interval, compute_has_update, effective_language, normalize_language, AppSettings,
    AppStore, AppearanceSettings, Storage, SyncAccountProfile, TrackedRepo,
};
use crate::sync;
use crate::virustotal::{
    self, VirusTotalCache, VirusTotalError, VirusTotalScanResult, VirusTotalScanStatus,
};

pub struct AppState {
    pub storage: Storage,
    pub providers: ProviderRegistry,
    pub store: Mutex<AppStore>,
    pub active_downloads: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub pending_checksum_installs: Mutex<HashMap<String, PendingChecksumInstall>>,
    /// Wakes the background checker when interval/enable settings change.
    pub settings_changed: Arc<tokio::sync::Notify>,
    pub vt_cache: Mutex<VirusTotalCache>,
    pub search_cache: Mutex<SearchCache>,
    /// Serializes concurrent cloud sync runs.
    pub sync_lock: Arc<tokio::sync::Mutex<()>>,
    /// Cancellation handle for an in-flight OAuth device login poll.
    pub active_device_poll: Mutex<Option<sync::DevicePollCancellation>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckUpdateResponse {
    pub repo: TrackedRepo,
    pub not_modified: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckAllItem {
    pub id: String,
    pub repo: Option<TrackedRepo>,
    pub not_modified: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadmeResponse {
    pub repo: TrackedRepo,
    pub readme: Option<ReadmeInfo>,
    pub not_modified: bool,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub platform: String,
    pub is_mobile: bool,
}

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        platform: std::env::consts::OS.to_string(),
        is_mobile: cfg!(mobile),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExistingInstallInfo {
    pub exists: bool,
    pub install_path: String,
    pub current_version: Option<String>,
}

fn normalize_filter_value(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

fn release_matches_mod_filters(
    release: &ReleaseInfo,
    preferred_loader: Option<&str>,
    preferred_game_version: Option<&str>,
    include_prereleases: bool,
) -> bool {
    if release.draft {
        return false;
    }

    if let Some(loader) = preferred_loader {
        let matches_loader = release
            .loaders
            .iter()
            .any(|l| l.eq_ignore_ascii_case(loader));
        if !matches_loader {
            return false;
        }
    }

    if let Some(game_ver) = preferred_game_version {
        let matches_game_ver = release
            .game_versions
            .iter()
            .any(|v| v.eq_ignore_ascii_case(game_ver));
        if !matches_game_ver {
            return false;
        }
    }

    if !include_prereleases {
        let is_channel_prerelease = release
            .channel
            .as_deref()
            .is_some_and(|ch| !ch.eq_ignore_ascii_case("release"));
        if release.prerelease || is_channel_prerelease {
            return false;
        }
    }

    true
}

pub(crate) fn find_latest_compatible_version(
    releases: &[ReleaseInfo],
    preferred_loader: Option<&str>,
    preferred_game_version: Option<&str>,
    include_prereleases: bool,
) -> Option<String> {
    let loader = normalize_filter_value(preferred_loader);
    let game_ver = normalize_filter_value(preferred_game_version);
    let has_mod_filters = loader.is_some() || game_ver.is_some();

    if let Some(found) = releases.iter().find(|r| {
        release_matches_mod_filters(
            r,
            loader.as_deref(),
            game_ver.as_deref(),
            include_prereleases,
        )
    }) {
        return Some(found.tag_name.clone());
    }

    // Legacy fallback for GitHub/GitLab/Gitea repos with no mod metadata and no active filters:
    // if only prereleases exist, keep reporting the newest non-draft release.
    let has_any_mod_metadata = releases
        .iter()
        .any(|r| !r.loaders.is_empty() || !r.game_versions.is_empty() || r.channel.is_some());
    if !has_mod_filters && !has_any_mod_metadata {
        return releases
            .iter()
            .find(|r| !r.draft)
            .map(|r| r.tag_name.clone());
    }

    None
}

#[tauri::command]
pub fn list_repositories(state: State<'_, AppState>) -> Result<Vec<TrackedRepo>, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    Ok(store.repositories.clone())
}

#[tauri::command]
pub fn add_repository(
    state: State<'_, AppState>,
    input: String,
    alias: Option<String>,
    provider: Option<String>,
    base_url: Option<String>,
) -> Result<TrackedRepo, String> {
    let parsed = parse_repo_input(&input, provider.as_deref(), base_url.as_deref())
        .map_err(|e| e.to_string())?;

    // Ensure the provider is registered before persisting.
    state
        .providers
        .get(&parsed.provider)
        .map_err(|e| e.to_string())?;

    let display_alias = alias
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
        .unwrap_or_else(|| parsed.repo.clone());

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let already_exists = store.repositories.iter().any(|r| {
        r.provider == parsed.provider
            && r.base_url.eq_ignore_ascii_case(&parsed.base_url)
            && r.owner.eq_ignore_ascii_case(&parsed.owner)
            && r.repo.eq_ignore_ascii_case(&parsed.repo)
    });

    if already_exists {
        return Err(format!(
            "El repositorio '{}/{}' ({}) ya está en la lista",
            parsed.owner, parsed.repo, parsed.base_url
        ));
    }

    let now = Utc::now().to_rfc3339();
    let initial_project_type = infer_project_type_from_coords(&parsed.provider, &parsed.owner);
    let tracked = TrackedRepo {
        id: Uuid::new_v4().to_string(),
        alias: display_alias,
        provider: parsed.provider,
        base_url: parsed.base_url,
        owner: parsed.owner,
        repo: parsed.repo,
        etag: None,
        installed_version: None,
        latest_version: None,
        has_update: false,
        last_checked_at: None,
        cached_releases: Vec::new(),
        cached_readme: None,
        readme_etag: None,
        readme_missing: false,
        readme_fetched_at: None,
        install_path: None,
        custom_install_dir: None,
        executable_path: None,
        preferred_loader: None,
        preferred_game_version: None,
        include_prereleases: false,
        installed_file_name: None,
        project_type: initial_project_type,
        updated_at: Some(now),
    };

    let canonical_key = sync::canonical_key_for_repo(&tracked);
    store.deleted_repos.remove(&canonical_key);
    store.repositories.push(tracked.clone());
    state.storage.save(&store)?;

    Ok(tracked)
}

#[tauri::command]
pub fn update_repository(
    state: State<'_, AppState>,
    id: String,
    input: String,
    alias: Option<String>,
    provider: Option<String>,
    base_url: Option<String>,
) -> Result<TrackedRepo, String> {
    let parsed = parse_repo_input(&input, provider.as_deref(), base_url.as_deref())
        .map_err(|e| e.to_string())?;

    state
        .providers
        .get(&parsed.provider)
        .map_err(|e| e.to_string())?;

    let display_alias = alias
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
        .unwrap_or_else(|| parsed.repo.clone());

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let duplicate = store.repositories.iter().any(|r| {
        r.id != id
            && r.provider == parsed.provider
            && r.base_url.eq_ignore_ascii_case(&parsed.base_url)
            && r.owner.eq_ignore_ascii_case(&parsed.owner)
            && r.repo.eq_ignore_ascii_case(&parsed.repo)
    });

    if duplicate {
        return Err(format!(
            "Ya existe otro repositorio '{}/{}' ({}) en la lista",
            parsed.owner, parsed.repo, parsed.base_url
        ));
    }

    let (old_key, new_key, updated, now) = {
        let now = Utc::now().to_rfc3339();
        let target = store
            .repositories
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        let old_key = sync::canonical_key_for_repo(target);
        let coordinates_changed = target.provider != parsed.provider
            || !target.base_url.eq_ignore_ascii_case(&parsed.base_url)
            || !target.owner.eq_ignore_ascii_case(&parsed.owner)
            || !target.repo.eq_ignore_ascii_case(&parsed.repo);

        target.alias = display_alias;
        target.provider = parsed.provider;
        target.base_url = parsed.base_url;
        target.owner = parsed.owner;
        target.repo = parsed.repo;
        target.updated_at = Some(now.clone());

        if coordinates_changed {
            target.etag = None;
            target.latest_version = None;
            target.has_update = false;
            target.last_checked_at = None;
            target.cached_releases = Vec::new();
            target.cached_readme = None;
            target.readme_etag = None;
            target.readme_missing = false;
            target.readme_fetched_at = None;
            target.project_type = infer_project_type_from_coords(&target.provider, &target.owner);
        }

        let new_key = sync::canonical_key_for_repo(target);
        (old_key, new_key, target.clone(), now)
    };

    if old_key != new_key {
        store.deleted_repos.insert(old_key, now);
        store.deleted_repos.remove(&new_key);
    }

    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub fn remove_repository(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let Some(pos) = store.repositories.iter().position(|r| r.id == id) else {
        return Err("Repositorio no encontrado".to_string());
    };

    let removed = store.repositories.remove(pos);
    let canonical_key = sync::canonical_key_for_repo(&removed);
    store
        .deleted_repos
        .insert(canonical_key, Utc::now().to_rfc3339());

    state.storage.save(&store)
}

fn reorder_repo_list(repos: Vec<TrackedRepo>, ordered_ids: &[String]) -> Vec<TrackedRepo> {
    let mut slots: Vec<Option<TrackedRepo>> = repos.into_iter().map(Some).collect();
    let index_by_id: HashMap<String, usize> = slots
        .iter()
        .enumerate()
        .filter_map(|(idx, slot)| slot.as_ref().map(|repo| (repo.id.clone(), idx)))
        .collect();

    let mut reordered = Vec::with_capacity(slots.len());
    for id in ordered_ids {
        if let Some(&idx) = index_by_id.get(id) {
            if let Some(repo) = slots[idx].take() {
                reordered.push(repo);
            }
        }
    }

    for slot in slots {
        if let Some(repo) = slot {
            reordered.push(repo);
        }
    }

    reordered
}

#[tauri::command]
pub fn reorder_repositories(
    state: State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<Vec<TrackedRepo>, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let old_indices: HashMap<String, usize> = store
        .repositories
        .iter()
        .enumerate()
        .map(|(idx, r)| (r.id.clone(), idx))
        .collect();

    let current = std::mem::take(&mut store.repositories);
    let mut reordered = reorder_repo_list(current, &ordered_ids);
    let now = Utc::now().to_rfc3339();
    for (new_idx, repo) in reordered.iter_mut().enumerate() {
        if old_indices.get(&repo.id).copied() != Some(new_idx) {
            repo.updated_at = Some(now.clone());
        }
    }
    store.repositories = reordered;
    state.storage.save(&store)?;

    Ok(store.repositories.clone())
}

pub(crate) async fn check_single_repo(
    state: &AppState,
    id: &str,
) -> Result<CheckUpdateResponse, String> {
    let (provider_kind, base_url, owner, repo_name, etag, token) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        let token = store
            .settings
            .resolve_token_for(&target.provider, &target.base_url);

        (
            target.provider.clone(),
            target.base_url.clone(),
            target.owner.clone(),
            target.repo.clone(),
            target.etag.clone(),
            token,
        )
    };

    let provider = state
        .providers
        .get(&provider_kind)
        .map_err(|e| e.to_string())?;

    let result = provider
        .fetch_releases(
            &base_url,
            &owner,
            &repo_name,
            etag.as_deref(),
            token.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    let now = Utc::now().to_rfc3339();
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    let not_modified = match result {
        FetchReleasesResult::Modified {
            releases,
            etag,
            project_type,
        } => {
            target.project_type = project_type.or_else(|| target.project_type.clone());
            target.latest_version = find_latest_compatible_version(
                &releases,
                target.preferred_loader.as_deref(),
                target.preferred_game_version.as_deref(),
                target.include_prereleases,
            );
            target.has_update = compute_has_update(
                target.installed_version.as_deref(),
                target.latest_version.as_deref(),
            );
            target.etag = etag;
            target.cached_releases = releases;
            false
        }
        FetchReleasesResult::NotModified => true,
    };

    target.last_checked_at = Some(now);
    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(CheckUpdateResponse {
        repo: updated,
        not_modified,
    })
}

#[tauri::command]
pub async fn check_repo_updates(
    state: State<'_, AppState>,
    id: String,
) -> Result<CheckUpdateResponse, String> {
    check_single_repo(&state, &id).await
}

#[tauri::command]
pub async fn check_all_updates(state: State<'_, AppState>) -> Result<Vec<CheckAllItem>, String> {
    let ids: Vec<String> = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        store.repositories.iter().map(|r| r.id.clone()).collect()
    };

    let mut results = Vec::with_capacity(ids.len());
    for id in ids {
        match check_single_repo(&state, &id).await {
            Ok(resp) => results.push(CheckAllItem {
                id,
                repo: Some(resp.repo),
                not_modified: resp.not_modified,
                error: None,
            }),
            Err(err) => results.push(CheckAllItem {
                id,
                repo: None,
                not_modified: false,
                error: Some(err),
            }),
        }
    }

    Ok(results)
}

#[tauri::command]
pub fn set_installed_version(
    state: State<'_, AppState>,
    id: String,
    version: Option<String>,
) -> Result<TrackedRepo, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    target.installed_version = version
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    target.has_update = compute_has_update(
        target.installed_version.as_deref(),
        target.latest_version.as_deref(),
    );
    target.updated_at = Some(Utc::now().to_rfc3339());

    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub fn set_repo_mod_filters(
    state: State<'_, AppState>,
    id: String,
    preferred_loader: Option<String>,
    preferred_game_version: Option<String>,
    include_prereleases: bool,
) -> Result<TrackedRepo, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    target.preferred_loader = normalize_filter_value(preferred_loader.as_deref());
    target.preferred_game_version = normalize_filter_value(preferred_game_version.as_deref());
    target.include_prereleases = include_prereleases;

    target.latest_version = find_latest_compatible_version(
        &target.cached_releases,
        target.preferred_loader.as_deref(),
        target.preferred_game_version.as_deref(),
        target.include_prereleases,
    );
    target.has_update = compute_has_update(
        target.installed_version.as_deref(),
        target.latest_version.as_deref(),
    );
    target.updated_at = Some(Utc::now().to_rfc3339());

    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub async fn fetch_repo_readme(
    state: State<'_, AppState>,
    id: String,
    force_refresh: Option<bool>,
) -> Result<ReadmeResponse, String> {
    let force = force_refresh.unwrap_or(false);

    let (provider_kind, base_url, owner, repo_name, readme_etag, token, cached_response) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        let cached = if !force && (target.cached_readme.is_some() || target.readme_missing) {
            Some(ReadmeResponse {
                repo: target.clone(),
                readme: target.cached_readme.clone(),
                not_modified: false,
                from_cache: true,
            })
        } else {
            None
        };

        let token = store
            .settings
            .resolve_token_for(&target.provider, &target.base_url);

        (
            target.provider.clone(),
            target.base_url.clone(),
            target.owner.clone(),
            target.repo.clone(),
            target.readme_etag.clone(),
            token,
            cached,
        )
    };

    if let Some(resp) = cached_response {
        return Ok(resp);
    }

    let provider = state
        .providers
        .get(&provider_kind)
        .map_err(|e| e.to_string())?;

    let result = provider
        .fetch_readme(
            &base_url,
            &owner,
            &repo_name,
            readme_etag.as_deref(),
            token.as_deref(),
        )
        .await
        .map_err(|e| e.to_string())?;

    let now = Utc::now().to_rfc3339();
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    let not_modified = match result {
        FetchReadmeResult::Found(mut info) => {
            target.readme_etag = info.etag.clone();
            info.fetched_at = Some(now.clone());
            target.cached_readme = Some(info);
            target.readme_missing = false;
            target.readme_fetched_at = Some(now);
            false
        }
        FetchReadmeResult::NotFound => {
            target.cached_readme = None;
            target.readme_etag = None;
            target.readme_missing = true;
            target.readme_fetched_at = Some(now);
            false
        }
        FetchReadmeResult::NotModified => {
            target.readme_fetched_at = Some(now);
            true
        }
    };

    let updated = target.clone();
    let readme = target.cached_readme.clone();
    state.storage.save(&store)?;

    Ok(ReadmeResponse {
        repo: updated,
        readme,
        not_modified,
        from_cache: false,
    })
}

#[tauri::command]
pub fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || (!trimmed.starts_with("https://") && !trimmed.starts_with("http://"))
        || trimmed.chars().any(char::is_control)
    {
        return Err("URL externa no válida o protocolo no permitido.".to_string());
    }

    app.opener()
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("No se pudo abrir el enlace externo: {e}"))
}

#[tauri::command]
pub async fn scan_asset_virustotal(
    state: State<'_, AppState>,
    download_url: String,
    sha256: Option<String>,
) -> Result<VirusTotalScanResult, VirusTotalError> {
    let url = virustotal::validate_download_url(&download_url)?;

    let api_key = {
        let store = state
            .store
            .lock()
            .map_err(|_| VirusTotalError::ApiError("Estado interno bloqueado".to_string()))?;
        store
            .settings
            .virustotal_api_key
            .clone()
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty())
    }
    .ok_or_else(|| {
        VirusTotalError::MissingApiKey(
            "Configura tu API key gratuita de VirusTotal en Ajustes para analizar archivos."
                .to_string(),
        )
    })?;

    let normalized_sha256 = virustotal::normalize_sha256(sha256.as_deref());

    if let Ok(cache) = state.vt_cache.lock() {
        if let Some(hit) = cache.get(&url, normalized_sha256.as_deref()) {
            return Ok(hit);
        }
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap_or_default();

    let result =
        virustotal::scan_asset(&client, &api_key, &url, normalized_sha256.as_deref()).await?;

    if result.status != VirusTotalScanStatus::Pending {
        if let Ok(mut cache) = state.vt_cache.lock() {
            let _ = cache.insert_and_save(&url, normalized_sha256.as_deref(), &result);
        }
    }

    Ok(result)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    Ok(store.settings.clone())
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let mut normalized = AppSettings {
        github_token: settings.github_token,
        provider_tokens: settings.provider_tokens,
        custom_host_tokens: settings.custom_host_tokens,
        virustotal_api_key: settings
            .virustotal_api_key
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty()),
        base_install_dir: settings
            .base_install_dir
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty()),
        minecraft_mods_dir: settings
            .minecraft_mods_dir
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty()),
        minecraft_modpacks_dir: settings
            .minecraft_modpacks_dir
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty()),
        auto_extract_zip: settings.auto_extract_zip,
        delete_zip_after_extract: settings.delete_zip_after_extract,
        verify_sha256: settings.verify_sha256,
        theme_onboarding_completed: settings.theme_onboarding_completed,
        download_setup_completed: settings.download_setup_completed,
        close_to_tray: settings.close_to_tray,
        minimize_to_tray: settings.minimize_to_tray,
        background_check_enabled: settings.background_check_enabled,
        check_interval_minutes: clamp_check_interval(settings.check_interval_minutes),
        notifications_enabled: settings.notifications_enabled,
        show_home_on_start: settings.show_home_on_start,
        // Appearance is persisted only through `save_appearance`.
        appearance: AppearanceSettings::default(),
        language: normalize_language(settings.language.as_deref()),
        language_onboarding_completed: settings.language_onboarding_completed,
    };
    normalized.normalize_and_migrate_tokens();

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    let normalized = AppSettings {
        appearance: store.settings.appearance.clone(),
        ..normalized
    };
    store.settings = normalized.clone();
    state.storage.save(&store)?;
    drop(store);

    if let Ok(mut cache) = state.search_cache.lock() {
        cache.clear();
    }

    crate::background::update_tray_language(
        &app,
        effective_language(normalized.language.as_deref()),
    );
    state.settings_changed.notify_one();

    Ok(normalized)
}

#[tauri::command]
pub fn set_language(
    app: AppHandle,
    state: State<'_, AppState>,
    language: String,
) -> Result<String, String> {
    let lang = normalize_language(Some(&language))
        .ok_or_else(|| format!("Idioma no soportado: {language}"))?;

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.settings.language = Some(lang.clone());
    state.storage.save(&store)?;
    drop(store);

    crate::background::update_tray_language(&app, &lang);

    Ok(lang)
}

#[tauri::command]
pub fn save_appearance(
    state: State<'_, AppState>,
    appearance: AppearanceSettings,
) -> Result<AppearanceSettings, String> {
    let normalized = appearance.normalized();

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.settings.appearance = normalized.clone();
    state.storage.save(&store)?;

    Ok(normalized)
}

#[cfg(all(desktop, target_os = "windows"))]
fn is_running_in_msix() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(
            package_full_name_length: *mut u32,
            package_full_name: *mut u16,
        ) -> i32;
    }

    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    let mut len: u32 = 0;
    let rc = unsafe { GetCurrentPackageFullName(&mut len, std::ptr::null_mut()) };
    rc != APPMODEL_ERROR_NO_PACKAGE
}

#[cfg(all(desktop, not(target_os = "windows")))]
fn is_running_in_msix() -> bool {
    false
}

#[tauri::command]
pub fn get_autostart(_app: AppHandle) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        if is_running_in_msix() {
            return Ok(false);
        }
        use tauri_plugin_autostart::ManagerExt;
        _app.autolaunch()
            .is_enabled()
            .map_err(|e| format!("No se pudo consultar el inicio con el sistema: {e}"))
    }
    #[cfg(mobile)]
    {
        Ok(false)
    }
}

#[tauri::command]
pub fn set_autostart(_app: AppHandle, _enabled: bool) -> Result<bool, String> {
    #[cfg(desktop)]
    {
        if is_running_in_msix() {
            return Err(
                "En la versión de Microsoft Store (MSIX), el inicio con Windows se gestiona desde Configuración de Windows → Aplicaciones → Inicio."
                    .to_string(),
            );
        }
        use tauri_plugin_autostart::ManagerExt;
        let manager = _app.autolaunch();
        let result = if _enabled {
            manager.enable()
        } else {
            manager.disable()
        };
        result.map_err(|e| format!("No se pudo cambiar el inicio con el sistema: {e}"))?;
        manager
            .is_enabled()
            .map_err(|e| format!("No se pudo verificar el inicio con el sistema: {e}"))
    }
    #[cfg(mobile)]
    {
        Err("El inicio automático con el sistema solo está disponible en escritorio.".to_string())
    }
}

#[tauri::command]
pub async fn run_background_check_now(app: AppHandle) -> Result<(), String> {
    crate::background::run_check_cycle(&app, true).await;
    Ok(())
}

#[tauri::command]
pub fn get_data_dir_path(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.storage.data_dir().to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_default_install_dir(app: AppHandle) -> Result<String, String> {
    Ok(resolve_default_install_dir(&app)
        .to_string_lossy()
        .to_string())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultMinecraftDirs {
    pub mods_dir: String,
    pub modpacks_dir: String,
}

#[tauri::command]
pub fn get_default_minecraft_dirs(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DefaultMinecraftDirs, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    let mods_dir = resolve_default_minecraft_mods_dir(&app)
        .to_string_lossy()
        .to_string();
    let modpacks_dir = resolve_default_minecraft_modpacks_dir(&app, &store.settings)
        .to_string_lossy()
        .to_string();
    Ok(DefaultMinecraftDirs {
        mods_dir,
        modpacks_dir,
    })
}

#[tauri::command]
pub fn resolve_repo_download_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    asset_name: Option<String>,
) -> Result<String, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    let target = store
        .repositories
        .iter()
        .find(|r| r.id == repo_id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;
    Ok(
        resolve_repo_install_dir_for_asset(&app, &store.settings, target, asset_name.as_deref())
            .to_string_lossy()
            .to_string(),
    )
}

#[tauri::command]
pub fn check_existing_installation(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    asset_name: Option<String>,
) -> Result<ExistingInstallInfo, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter()
        .find(|r| r.id == repo_id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    let install_dir =
        resolve_repo_install_dir_for_asset(&app, &store.settings, target, asset_name.as_deref());
    let is_mod_provider = matches!(
        target.provider,
        ProviderKind::Modrinth | ProviderKind::Hangar | ProviderKind::CurseForge
    );
    let preserve_siblings = asset_name.as_deref().is_some_and(|name| {
        let effective = resolve_effective_project_type(target, Some(name));
        is_no_extract_asset(name, effective.as_deref())
    });
    let exists = if is_mod_provider || preserve_siblings || target.installed_file_name.is_some() {
        target
            .installed_file_name
            .as_deref()
            .map(sanitize_path_segment)
            .is_some_and(|name| install_dir.join(name).is_file())
    } else {
        dir_has_contents(&install_dir)
    };

    Ok(ExistingInstallInfo {
        exists,
        install_path: install_dir.to_string_lossy().to_string(),
        current_version: target.installed_version.clone(),
    })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn download_and_install_asset(
    app: AppHandle,
    state: State<'_, AppState>,
    download_id: String,
    repo_id: String,
    release_tag: String,
    asset_name: String,
    download_url: String,
    asset_size: u64,
    strategy: InstallStrategy,
) -> Result<DownloadResult, String> {
    let (req, current_repo_clone, target_install_dir_str) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter()
            .find(|r| r.id == repo_id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        let base_install_dir = resolve_base_install_dir(&app, &store.settings);
        let target_install_dir =
            resolve_repo_install_dir_for_asset(&app, &store.settings, target, Some(&asset_name));
        let target_install_dir_str = target_install_dir.to_string_lossy().to_string();
        let effective_project_type = resolve_effective_project_type(target, Some(&asset_name));
        let no_extract = is_no_extract_asset(&asset_name, effective_project_type.as_deref());

        let matched_release = target
            .cached_releases
            .iter()
            .find(|r| r.tag_name == release_tag);
        let release_assets = matched_release
            .map(|r| r.assets.clone())
            .unwrap_or_default();
        let matched_asset = release_assets
            .iter()
            .find(|a| a.download_url == download_url || a.name == asset_name);

        if matched_asset.is_some_and(|a| a.external_only) {
            return Err(
                "Este archivo solo puede descargarse desde la página externa del proveedor."
                    .to_string(),
            );
        }

        let asset_digest = matched_asset.and_then(|a| a.digest.clone());
        let previous_installed_file = target.installed_file_name.clone();

        let request = DownloadRequest {
            download_id: download_id.clone(),
            repo_id: target.id.clone(),
            repo_name: target.repo.clone(),
            current_version: target.installed_version.clone(),
            release_tag: release_tag.clone(),
            asset_name: asset_name.clone(),
            download_url,
            asset_size,
            strategy,
            base_install_dir,
            target_install_dir,
            auto_extract_zip: store.settings.auto_extract_zip,
            delete_zip_after_extract: store.settings.delete_zip_after_extract,
            verify_sha256: store.settings.verify_sha256,
            asset_digest,
            release_assets,
            provider: target.provider.clone(),
            repo_base_url: target.base_url.clone(),
            auth_token: store
                .settings
                .resolve_token_for(&target.provider, &target.base_url),
            previous_installed_file,
            preserve_sibling_files: no_extract,
            skip_extract: no_extract,
        };

        (request, target.clone(), target_install_dir_str)
    };

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut active = state
            .active_downloads
            .lock()
            .map_err(|_| "Registro de descargas bloqueado".to_string())?;
        active.insert(download_id.clone(), Arc::clone(&cancel_flag));
    }

    let result = download_and_install(app, req, cancel_flag).await;

    if let Ok(mut active) = state.active_downloads.lock() {
        active.remove(&download_id);
    }

    let (install_path, backup_path, extracted, checksum, saved_file_path) = match result? {
        DownloadOutcome::MismatchPaused { pending } => {
            let pending = *pending;
            let checksum = pending.checksum.clone();
            let mut pending_map = state
                .pending_checksum_installs
                .lock()
                .map_err(|_| "Registro de descargas pendientes bloqueado".to_string())?;
            pending_map.insert(download_id.clone(), pending);

            return Ok(DownloadResult {
                repo: current_repo_clone,
                install_path: target_install_dir_str,
                backup_path: None,
                extracted: false,
                checksum,
                pending_download_id: Some(download_id),
                saved_file_path: None,
            });
        }
        DownloadOutcome::Completed {
            install_path,
            backup_path,
            extracted,
            checksum,
            saved_file_path,
        } => (
            install_path,
            backup_path,
            extracted,
            checksum,
            saved_file_path,
        ),
    };

    let updated_repo = {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter_mut()
            .find(|r| r.id == repo_id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        target.installed_version = Some(release_tag);
        target.has_update = compute_has_update(
            target.installed_version.as_deref(),
            target.latest_version.as_deref(),
        );
        target.install_path = Some(install_path.clone());
        target.installed_file_name = (!extracted).then(|| sanitize_path_segment(&asset_name));

        let updated = target.clone();
        state.storage.save(&store)?;
        updated
    };

    Ok(DownloadResult {
        repo: updated_repo,
        install_path,
        backup_path,
        extracted,
        checksum,
        pending_download_id: None,
        saved_file_path,
    })
}

#[tauri::command]
pub async fn confirm_pending_download(
    app: AppHandle,
    state: State<'_, AppState>,
    download_id: String,
) -> Result<DownloadResult, String> {
    let pending = {
        let mut pending_map = state
            .pending_checksum_installs
            .lock()
            .map_err(|_| "Registro de descargas pendientes bloqueado".to_string())?;
        pending_map
            .remove(&download_id)
            .ok_or_else(|| "Descarga pendiente no encontrada".to_string())?
    };

    let repo_id = pending.repo_id.clone();
    let release_tag = pending.release_tag.clone();
    let asset_name = pending.asset_name.clone();
    let checksum = pending.checksum.clone();

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut active = state
            .active_downloads
            .lock()
            .map_err(|_| "Registro de descargas bloqueado".to_string())?;
        active.insert(download_id.clone(), Arc::clone(&cancel_flag));
    }

    let result = finalize_install(app, pending, cancel_flag).await;

    if let Ok(mut active) = state.active_downloads.lock() {
        active.remove(&download_id);
    }

    let (install_path, backup_path, extracted, saved_file_path) = result?;

    let updated_repo = {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter_mut()
            .find(|r| r.id == repo_id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        target.installed_version = Some(release_tag);
        target.has_update = compute_has_update(
            target.installed_version.as_deref(),
            target.latest_version.as_deref(),
        );
        target.install_path = Some(install_path.clone());
        target.installed_file_name = (!extracted).then(|| sanitize_path_segment(&asset_name));

        let updated = target.clone();
        state.storage.save(&store)?;
        updated
    };

    Ok(DownloadResult {
        repo: updated_repo,
        install_path,
        backup_path,
        extracted,
        checksum,
        pending_download_id: None,
        saved_file_path,
    })
}

#[tauri::command]
pub async fn discard_pending_download(
    state: State<'_, AppState>,
    download_id: String,
) -> Result<(), String> {
    let pending = {
        let mut pending_map = state
            .pending_checksum_installs
            .lock()
            .map_err(|_| "Registro de descargas pendientes bloqueado".to_string())?;
        pending_map.remove(&download_id)
    };

    if let Some(p) = pending {
        if let Err(err) = tokio::fs::remove_file(&p.staged_file_path).await {
            if err.kind() != std::io::ErrorKind::NotFound {
                return Err(format!(
                    "No se pudo eliminar el archivo temporal {}: {err}",
                    p.staged_file_path.display()
                ));
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>, download_id: String) -> Result<(), String> {
    let active = state
        .active_downloads
        .lock()
        .map_err(|_| "Registro de descargas bloqueado".to_string())?;

    if let Some(flag) = active.get(&download_id) {
        flag.store(true, Ordering::Relaxed);
    }

    Ok(())
}

#[cfg(desktop)]
fn open_path_in_os_explorer(folder_to_open: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    Command::new("explorer")
        .arg(folder_to_open)
        .spawn()
        .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;

    #[cfg(target_os = "macos")]
    Command::new("open")
        .arg(folder_to_open)
        .spawn()
        .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;

    #[cfg(all(unix, not(target_os = "macos")))]
    Command::new("xdg-open")
        .arg(folder_to_open)
        .spawn()
        .map_err(|e| format!("No se pudo abrir la carpeta: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn open_data_dir(_state: State<'_, AppState>) -> Result<String, String> {
    #[cfg(desktop)]
    {
        let data_dir = _state.storage.data_dir().to_path_buf();
        if !data_dir.exists() {
            std::fs::create_dir_all(&data_dir)
                .map_err(|e| format!("No se pudo crear la carpeta {}: {e}", data_dir.display()))?;
        }
        open_path_in_os_explorer(&data_dir)?;
        Ok(data_dir.to_string_lossy().to_string())
    }
    #[cfg(mobile)]
    {
        Err("Abrir carpetas del sistema no está disponible en dispositivos móviles.".to_string())
    }
}

#[tauri::command]
pub fn clear_virustotal_cache(state: State<'_, AppState>) -> Result<usize, String> {
    let mut cache = state
        .vt_cache
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    cache.clear()
}

#[tauri::command]
pub fn open_downloaded_file(app: AppHandle, path: String) -> Result<(), String> {
    let file_path = PathBuf::from(path.trim());
    if !file_path.is_file() {
        return Err("El archivo descargado no existe.".to_string());
    }
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    if !matches!(ext.as_deref(), Some("mrpack" | "zip" | "jar" | "apk")) {
        return Err("Solo se permiten paquetes .mrpack, .zip, .jar o .apk.".to_string());
    }

    #[cfg(desktop)]
    {
        let _ = app;
        open_path_in_os_explorer(&file_path)
    }

    #[cfg(mobile)]
    {
        app.opener()
            .open_path(file_path.to_string_lossy().as_ref(), None::<&str>)
            .map_err(|e| format!("No se pudo abrir el archivo descargado: {e}"))
    }
}

#[tauri::command]
pub fn open_repo_folder(
    _app: AppHandle,
    _state: State<'_, AppState>,
    _id: String,
) -> Result<String, String> {
    #[cfg(desktop)]
    {
        let install_dir = {
            let store = _state
                .store
                .lock()
                .map_err(|_| "Estado interno bloqueado".to_string())?;
            let target = store
                .repositories
                .iter()
                .find(|r| r.id == _id)
                .ok_or_else(|| "Repositorio no encontrado".to_string())?;
            resolve_repo_install_dir(&_app, &store.settings, target)
        };

        let folder_to_open = if install_dir.exists() {
            install_dir
        } else {
            std::fs::create_dir_all(&install_dir).map_err(|e| {
                format!("No se pudo crear la carpeta {}: {e}", install_dir.display())
            })?;
            install_dir
        };

        open_path_in_os_explorer(&folder_to_open)?;

        Ok(folder_to_open.to_string_lossy().to_string())
    }
    #[cfg(mobile)]
    {
        Err("Abrir carpetas del sistema no está disponible en dispositivos móviles.".to_string())
    }
}

#[cfg(desktop)]
fn collect_executables(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<String>) {
    if depth > max_depth || !dir.is_dir() {
        return;
    }

    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_executables(&path, depth + 1, max_depth, out);
        } else if is_executable_candidate(&path) {
            out.push(path.to_string_lossy().to_string());
        }
    }
}

#[cfg(all(desktop, target_os = "windows"))]
fn is_executable_candidate(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "exe" | "bat" | "cmd" | "lnk"
    )
}

#[cfg(all(desktop, unix))]
fn is_executable_candidate(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.is_file() && (m.permissions().mode() & 0o111 != 0))
        .unwrap_or(false)
}

#[tauri::command]
pub fn list_repo_executables(
    _app: AppHandle,
    _state: State<'_, AppState>,
    _id: String,
) -> Result<Vec<String>, String> {
    #[cfg(desktop)]
    {
        let install_dir = {
            let store = _state
                .store
                .lock()
                .map_err(|_| "Estado interno bloqueado".to_string())?;
            let target = store
                .repositories
                .iter()
                .find(|r| r.id == _id)
                .ok_or_else(|| "Repositorio no encontrado".to_string())?;
            resolve_repo_install_dir(&_app, &store.settings, target)
        };

        let mut executables = Vec::new();
        collect_executables(&install_dir, 0, 3, &mut executables);
        executables.sort();
        Ok(executables)
    }
    #[cfg(mobile)]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
pub fn set_repo_custom_install_dir(
    state: State<'_, AppState>,
    id: String,
    custom_install_dir: Option<String>,
) -> Result<TrackedRepo, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    target.custom_install_dir = custom_install_dir
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty());

    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub fn set_repo_executable(
    state: State<'_, AppState>,
    id: String,
    executable_path: Option<String>,
) -> Result<TrackedRepo, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    target.executable_path = executable_path
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty());

    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub fn launch_repo_port(_state: State<'_, AppState>, _id: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let exec_path_str = {
            let store = _state
                .store
                .lock()
                .map_err(|_| "Estado interno bloqueado".to_string())?;
            let target = store
                .repositories
                .iter()
                .find(|r| r.id == _id)
                .ok_or_else(|| "Repositorio no encontrado".to_string())?;
            target.executable_path.clone().ok_or_else(|| {
                "No hay un ejecutable principal configurado para este port.".to_string()
            })?
        };

        let exec_path = PathBuf::from(&exec_path_str);
        if !exec_path.exists() {
            return Err(format!(
                "El ejecutable ya no existe: {}",
                exec_path.display()
            ));
        }

        let parent_dir = exec_path.parent().unwrap_or_else(|| Path::new("."));

        #[cfg(target_os = "windows")]
        {
            let ext = exec_path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();

            if matches!(ext.as_str(), "bat" | "cmd" | "lnk") {
                Command::new("cmd")
                    .args(["/C", "start", ""])
                    .arg(&exec_path)
                    .current_dir(parent_dir)
                    .spawn()
                    .map_err(|e| format!("No se pudo ejecutar el port: {e}"))?;
            } else {
                Command::new(&exec_path)
                    .current_dir(parent_dir)
                    .spawn()
                    .map_err(|e| format!("No se pudo ejecutar el port: {e}"))?;
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            Command::new(&exec_path)
                .current_dir(parent_dir)
                .spawn()
                .map_err(|e| format!("No se pudo ejecutar el port: {e}"))?;
        }

        Ok(())
    }

    #[cfg(mobile)]
    {
        Err(
            "La ejecución directa de binarios de escritorio no está disponible en dispositivos móviles."
                .to_string(),
        )
    }
}

#[tauri::command]
pub async fn pick_directory(_initial_dir: Option<String>) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        tokio::task::spawn_blocking(move || {
            let mut dialog = rfd::FileDialog::new();
            if let Some(dir) = _initial_dir.as_deref().filter(|d| !d.trim().is_empty()) {
                let path = Path::new(dir);
                if path.exists() {
                    dialog = dialog.set_directory(path);
                }
            }
            dialog
                .pick_folder()
                .map(|p| p.to_string_lossy().to_string())
        })
        .await
        .map_err(|e| format!("Error al abrir selector de carpeta: {e}"))
    }
    #[cfg(mobile)]
    {
        Err(
            "El selector nativo de carpetas no está disponible en dispositivos móviles."
                .to_string(),
        )
    }
}

#[tauri::command]
pub async fn search_online_projects(
    state: State<'_, AppState>,
    query: String,
    providers: Vec<String>,
    mc_project_type: Option<String>,
    limit_per_provider: Option<u8>,
    sort: Option<String>,
) -> Result<OnlineSearchResponse, String> {
    let trimmed_query = query.trim().to_string();
    let normalized_providers = search::normalize_providers(&providers);
    if trimmed_query.is_empty() || normalized_providers.is_empty() {
        return Ok(OnlineSearchResponse::default());
    }

    let limit = search::clamp_limit(limit_per_provider);
    let cache_key = SearchCacheKey::new(
        &trimmed_query,
        &normalized_providers,
        mc_project_type.as_deref(),
        limit,
        sort.as_deref(),
    );

    if let Ok(mut cache) = state.search_cache.lock() {
        if let Some(cached) = cache.get(&cache_key) {
            return Ok(cached);
        }
    }

    let tokens = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        SearchTokens {
            github: store.settings.provider_tokens.github.clone(),
            gitlab: store.settings.provider_tokens.gitlab.clone(),
            codeberg: store.settings.provider_tokens.codeberg.clone(),
            curseforge: store.settings.provider_tokens.curseforge.clone(),
        }
    };

    let response = search::execute_online_search(
        &trimmed_query,
        &normalized_providers,
        mc_project_type.as_deref(),
        limit,
        sort.as_deref(),
        &tokens,
    )
    .await;

    if let Ok(mut cache) = state.search_cache.lock() {
        cache.insert(cache_key, response.clone());
    }

    Ok(response)
}

#[tauri::command]
pub async fn pick_executable_file(_initial_dir: Option<String>) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        tokio::task::spawn_blocking(move || {
            let mut dialog = rfd::FileDialog::new();
            if let Some(dir) = _initial_dir.as_deref().filter(|d| !d.trim().is_empty()) {
                let path = Path::new(dir);
                if path.exists() {
                    dialog = dialog.set_directory(path);
                }
            }
            #[cfg(target_os = "windows")]
            {
                dialog = dialog.add_filter("Ejecutables", &["exe", "bat", "cmd", "lnk"]);
            }
            dialog.pick_file().map(|p| p.to_string_lossy().to_string())
        })
        .await
        .map_err(|e| format!("Error al abrir selector de ejecutable: {e}"))
    }
    #[cfg(mobile)]
    {
        Err("La selección de ejecutables solo está disponible en escritorio.".to_string())
    }
}

fn build_sync_status(sync_state: &crate::storage::SyncState) -> sync::SyncStatus {
    sync::SyncStatus {
        connected: sync_state.is_connected(),
        account: sync_state.account.clone(),
        auto_sync: sync_state.auto_sync,
        last_synced_at: sync_state.last_synced_at.clone(),
        gist_id: sync_state.gist_id.clone(),
    }
}

#[tauri::command]
pub async fn sync_start_device_login(
    state: State<'_, AppState>,
) -> Result<sync::DeviceLoginStart, String> {
    if let Ok(mut guard) = state.active_device_poll.lock() {
        if let Some(previous) = guard.take() {
            previous.cancel();
        }
    }

    let client = sync::build_http_client();
    sync::start_device_login(&client)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_check_device_login(
    state: State<'_, AppState>,
    device_code: String,
    interval: Option<u64>,
) -> Result<sync::DeviceLoginCheckResult, String> {
    let (check_result, maybe_token) =
        sync::check_device_login_once(&device_code, interval.unwrap_or(5))
            .await
            .map_err(|e| e.to_string())?;

    if let (sync::DeviceLoginCheckResult::Authorized { ref account }, Some(token)) =
        (&check_result, maybe_token)
    {
        let mut store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        store.sync.access_token = Some(token);
        store.sync.account = Some(account.clone());
        state.storage.save(&store)?;
    }

    Ok(check_result)
}

#[tauri::command]
pub async fn sync_poll_device_login(
    state: State<'_, AppState>,
    device_code: String,
    interval: Option<u64>,
) -> Result<SyncAccountProfile, String> {
    let cancel = sync::DevicePollCancellation::new();
    {
        let mut guard = state
            .active_device_poll
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        if let Some(previous) = guard.replace(cancel.clone()) {
            previous.cancel();
        }
    }

    let client = sync::build_http_client();
    let result =
        sync::poll_device_login(&client, &device_code, interval.unwrap_or(5), &cancel).await;

    if let Ok(mut guard) = state.active_device_poll.lock() {
        // Clear only if this call is still the active poll.
        if guard.as_ref().is_some_and(|c| c.same_handle(&cancel)) {
            *guard = None;
        }
    }

    let (token, profile) = result.map_err(|e| e.to_string())?;

    if cancel.is_cancelled() {
        return Err(sync::SyncError::Cancelled.to_string());
    }

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.sync.access_token = Some(token);
    store.sync.account = Some(profile.clone());
    state.storage.save(&store)?;

    Ok(profile)
}

#[tauri::command]
pub fn sync_disconnect(state: State<'_, AppState>) -> Result<sync::SyncStatus, String> {
    if let Ok(mut guard) = state.active_device_poll.lock() {
        if let Some(active) = guard.take() {
            active.cancel();
        }
    }

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.sync.clear();
    let status = build_sync_status(&store.sync);
    state.storage.save(&store)?;

    Ok(status)
}

#[tauri::command]
pub fn sync_get_status(state: State<'_, AppState>) -> Result<sync::SyncStatus, String> {
    let store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    Ok(build_sync_status(&store.sync))
}

#[tauri::command]
pub fn sync_set_auto_sync(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<sync::SyncStatus, String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.sync.auto_sync = enabled;
    let status = build_sync_status(&store.sync);
    state.storage.save(&store)?;

    Ok(status)
}

#[tauri::command]
pub async fn sync_now(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<sync::SyncNowResult, String> {
    sync::sync_now_internal(&app, &state)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mock_release(
        tag: &str,
        prerelease: bool,
        channel: Option<&str>,
        loaders: &[&str],
        game_versions: &[&str],
    ) -> ReleaseInfo {
        ReleaseInfo {
            id: tag.to_string(),
            tag_name: tag.to_string(),
            name: tag.to_string(),
            body: None,
            html_url: "https://example.com".to_string(),
            published_at: None,
            prerelease,
            draft: false,
            assets: Vec::new(),
            game_versions: game_versions.iter().map(|s| s.to_string()).collect(),
            loaders: loaders.iter().map(|s| s.to_string()).collect(),
            channel: channel.map(|s| s.to_string()),
        }
    }

    #[test]
    fn filters_releases_by_loader_game_version_and_channel() {
        let releases = vec![
            mock_release("0.7.0-beta.1", true, Some("beta"), &["fabric"], &["1.21.4"]),
            mock_release(
                "0.6.5-neoforge",
                false,
                Some("release"),
                &["neoforge"],
                &["1.21.4"],
            ),
            mock_release(
                "0.6.0-fabric-1.21.1",
                false,
                Some("release"),
                &["fabric"],
                &["1.21.1"],
            ),
            mock_release(
                "0.5.9-fabric-1.21.4",
                false,
                Some("release"),
                &["fabric"],
                &["1.21.4"],
            ),
        ];

        assert_eq!(
            find_latest_compatible_version(&releases, Some("fabric"), Some("1.21.4"), false)
                .as_deref(),
            Some("0.5.9-fabric-1.21.4")
        );
        assert_eq!(
            find_latest_compatible_version(&releases, Some("fabric"), Some("1.21.4"), true)
                .as_deref(),
            Some("0.7.0-beta.1")
        );
        assert_eq!(
            find_latest_compatible_version(&releases, Some("neoforge"), Some("1.21.4"), false)
                .as_deref(),
            Some("0.6.5-neoforge")
        );
        assert_eq!(
            find_latest_compatible_version(&releases, Some("quilt"), Some("1.21.4"), true),
            None
        );
    }

    #[test]
    fn legacy_releases_fall_back_to_prerelease_when_no_filters_or_mod_metadata() {
        let releases = vec![mock_release("v0.1.0-alpha", true, None, &[], &[])];
        assert_eq!(
            find_latest_compatible_version(&releases, None, None, false).as_deref(),
            Some("v0.1.0-alpha")
        );
    }

    fn mock_repo(id: &str) -> TrackedRepo {
        TrackedRepo {
            id: id.to_string(),
            alias: format!("Repo {id}"),
            provider: ProviderKind::GitHub,
            base_url: "https://github.com".to_string(),
            owner: "owner".to_string(),
            repo: id.to_string(),
            etag: None,
            installed_version: None,
            latest_version: None,
            has_update: false,
            last_checked_at: None,
            cached_releases: Vec::new(),
            cached_readme: None,
            readme_etag: None,
            readme_missing: false,
            readme_fetched_at: None,
            install_path: None,
            custom_install_dir: None,
            executable_path: None,
            preferred_loader: None,
            preferred_game_version: None,
            include_prereleases: false,
            installed_file_name: None,
            project_type: None,
            updated_at: None,
        }
    }

    #[test]
    fn reorder_repo_list_handles_full_reorder() {
        let repos = vec![mock_repo("a"), mock_repo("b"), mock_repo("c")];
        let ordered = vec!["c".to_string(), "a".to_string(), "b".to_string()];
        let result: Vec<String> = reorder_repo_list(repos, &ordered)
            .into_iter()
            .map(|r| r.id)
            .collect();
        assert_eq!(result, vec!["c", "a", "b"]);
    }

    #[test]
    fn reorder_repo_list_preserves_omitted_ids_at_end() {
        let repos = vec![
            mock_repo("a"),
            mock_repo("b"),
            mock_repo("c"),
            mock_repo("d"),
        ];
        let ordered = vec!["c".to_string(), "a".to_string()];
        let result: Vec<String> = reorder_repo_list(repos, &ordered)
            .into_iter()
            .map(|r| r.id)
            .collect();
        assert_eq!(result, vec!["c", "a", "b", "d"]);
    }

    #[test]
    fn reorder_repo_list_ignores_duplicates_and_unknown_ids() {
        let repos = vec![mock_repo("a"), mock_repo("b"), mock_repo("c")];
        let ordered = vec![
            "unknown".to_string(),
            "b".to_string(),
            "b".to_string(),
            "c".to_string(),
            "ghost".to_string(),
        ];
        let result: Vec<String> = reorder_repo_list(repos, &ordered)
            .into_iter()
            .map(|r| r.id)
            .collect();
        assert_eq!(result, vec!["b", "c", "a"]);
    }
}
