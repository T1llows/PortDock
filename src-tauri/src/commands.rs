use chrono::Utc;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::downloader::{
    dir_has_contents, download_and_install, finalize_install, resolve_base_install_dir,
    resolve_default_install_dir, resolve_repo_install_dir, DownloadOutcome, DownloadRequest,
    DownloadResult, InstallStrategy, PendingChecksumInstall,
};
use crate::providers::{
    parse_repo_input, FetchReadmeResult, FetchReleasesResult, ProviderRegistry, ReadmeInfo,
    ReleaseInfo,
};
use crate::storage::{
    clamp_check_interval, compute_has_update, effective_language, normalize_language, AppSettings,
    AppStore, AppearanceSettings, Storage, TrackedRepo,
};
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
pub struct ExistingInstallInfo {
    pub exists: bool,
    pub install_path: String,
    pub current_version: Option<String>,
}

fn find_latest_version(releases: &[ReleaseInfo]) -> Option<String> {
    releases
        .iter()
        .find(|r| !r.draft && !r.prerelease)
        .or_else(|| releases.iter().find(|r| !r.draft))
        .map(|r| r.tag_name.clone())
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
    };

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

    let target = store
        .repositories
        .iter_mut()
        .find(|r| r.id == id)
        .ok_or_else(|| "Repositorio no encontrado".to_string())?;

    let coordinates_changed = target.provider != parsed.provider
        || !target.base_url.eq_ignore_ascii_case(&parsed.base_url)
        || !target.owner.eq_ignore_ascii_case(&parsed.owner)
        || !target.repo.eq_ignore_ascii_case(&parsed.repo);

    target.alias = display_alias;
    target.provider = parsed.provider;
    target.base_url = parsed.base_url;
    target.owner = parsed.owner;
    target.repo = parsed.repo;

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
    }

    let updated = target.clone();
    state.storage.save(&store)?;

    Ok(updated)
}

#[tauri::command]
pub fn remove_repository(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let before = store.repositories.len();
    store.repositories.retain(|r| r.id != id);

    if store.repositories.len() == before {
        return Err("Repositorio no encontrado".to_string());
    }

    state.storage.save(&store)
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
        FetchReleasesResult::Modified { releases, etag } => {
            target.latest_version = find_latest_version(&releases);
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
pub fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || (!trimmed.starts_with("https://") && !trimmed.starts_with("http://"))
        || trimmed.chars().any(char::is_control)
    {
        return Err("URL externa no válida o protocolo no permitido.".to_string());
    }

    #[cfg(target_os = "windows")]
    Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", trimmed])
        .spawn()
        .map_err(|e| format!("No se pudo abrir el enlace externo: {e}"))?;

    #[cfg(target_os = "macos")]
    Command::new("open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("No se pudo abrir el enlace externo: {e}"))?;

    #[cfg(all(unix, not(target_os = "macos")))]
    Command::new("xdg-open")
        .arg(trimmed)
        .spawn()
        .map_err(|e| format!("No se pudo abrir el enlace externo: {e}"))?;

    Ok(())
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

#[cfg(target_os = "windows")]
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

#[cfg(not(target_os = "windows"))]
fn is_running_in_msix() -> bool {
    false
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> Result<bool, String> {
    if is_running_in_msix() {
        return Ok(false);
    }
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch()
        .is_enabled()
        .map_err(|e| format!("No se pudo consultar el inicio con el sistema: {e}"))
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    if is_running_in_msix() {
        return Err(
            "En la versión de Microsoft Store (MSIX), el inicio con Windows se gestiona desde Configuración de Windows → Aplicaciones → Inicio."
                .to_string(),
        );
    }
    use tauri_plugin_autostart::ManagerExt;
    let manager = app.autolaunch();
    let result = if enabled {
        manager.enable()
    } else {
        manager.disable()
    };
    result.map_err(|e| format!("No se pudo cambiar el inicio con el sistema: {e}"))?;
    manager
        .is_enabled()
        .map_err(|e| format!("No se pudo verificar el inicio con el sistema: {e}"))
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

#[tauri::command]
pub fn check_existing_installation(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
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

    let install_dir = resolve_repo_install_dir(&app, &store.settings, target);
    let exists = dir_has_contents(&install_dir);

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
        let target_install_dir = resolve_repo_install_dir(&app, &store.settings, target);
        let target_install_dir_str = target_install_dir.to_string_lossy().to_string();

        let matched_release = target
            .cached_releases
            .iter()
            .find(|r| r.tag_name == release_tag);
        let release_assets = matched_release
            .map(|r| r.assets.clone())
            .unwrap_or_default();
        let asset_digest = release_assets
            .iter()
            .find(|a| a.download_url == download_url || a.name == asset_name)
            .and_then(|a| a.digest.clone());

        let request = DownloadRequest {
            download_id: download_id.clone(),
            repo_id: target.id.clone(),
            repo_name: target.repo.clone(),
            current_version: target.installed_version.clone(),
            release_tag: release_tag.clone(),
            asset_name,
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

    let (install_path, backup_path, extracted, checksum) = match result? {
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
            });
        }
        DownloadOutcome::Completed {
            install_path,
            backup_path,
            extracted,
            checksum,
        } => (install_path, backup_path, extracted, checksum),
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

    let (install_path, backup_path, extracted) = result?;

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
pub fn open_data_dir(state: State<'_, AppState>) -> Result<String, String> {
    let data_dir = state.storage.data_dir().to_path_buf();
    if !data_dir.exists() {
        std::fs::create_dir_all(&data_dir)
            .map_err(|e| format!("No se pudo crear la carpeta {}: {e}", data_dir.display()))?;
    }
    open_path_in_os_explorer(&data_dir)?;
    Ok(data_dir.to_string_lossy().to_string())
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
pub fn open_repo_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<String, String> {
    let install_dir = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;
        resolve_repo_install_dir(&app, &store.settings, target)
    };

    let folder_to_open = if install_dir.exists() {
        install_dir
    } else {
        std::fs::create_dir_all(&install_dir)
            .map_err(|e| format!("No se pudo crear la carpeta {}: {e}", install_dir.display()))?;
        install_dir
    };

    open_path_in_os_explorer(&folder_to_open)?;

    Ok(folder_to_open.to_string_lossy().to_string())
}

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

#[cfg(target_os = "windows")]
fn is_executable_candidate(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "exe" | "bat" | "cmd" | "lnk"
    )
}

#[cfg(unix)]
fn is_executable_candidate(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.is_file() && (m.permissions().mode() & 0o111 != 0))
        .unwrap_or(false)
}

#[tauri::command]
pub fn list_repo_executables(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<String>, String> {
    let install_dir = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;
        resolve_repo_install_dir(&app, &store.settings, target)
    };

    let mut executables = Vec::new();
    collect_executables(&install_dir, 0, 3, &mut executables);
    executables.sort();
    Ok(executables)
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
pub fn launch_repo_port(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let exec_path_str = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;
        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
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

#[tauri::command]
pub async fn pick_directory(initial_dir: Option<String>) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new();
        if let Some(dir) = initial_dir.as_deref().filter(|d| !d.trim().is_empty()) {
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

#[tauri::command]
pub async fn pick_executable_file(initial_dir: Option<String>) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new();
        if let Some(dir) = initial_dir.as_deref().filter(|d| !d.trim().is_empty()) {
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
