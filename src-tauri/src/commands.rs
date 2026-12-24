use chrono::Utc;
use serde::Serialize;
use std::sync::Mutex;
use tauri::State;
use uuid::Uuid;

use crate::providers::{
    parse_repo_input, FetchReleasesResult, ProviderRegistry, ReadmeInfo, ReleaseInfo,
};
use crate::storage::{compute_has_update, AppSettings, AppStore, Storage, TrackedRepo};

pub struct AppState {
    pub storage: Storage,
    pub providers: ProviderRegistry,
    pub store: Mutex<AppStore>,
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
) -> Result<TrackedRepo, String> {
    let (provider_kind, repo_ref) =
        parse_repo_input(&input, provider.as_deref()).map_err(|e| e.to_string())?;

    // Ensure the provider is registered before persisting.
    state
        .providers
        .get(&provider_kind)
        .map_err(|e| e.to_string())?;

    let display_alias = alias
        .map(|a| a.trim().to_string())
        .filter(|a| !a.is_empty())
        .unwrap_or_else(|| repo_ref.repo.clone());

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;

    let already_exists = store.repositories.iter().any(|r| {
        r.provider == provider_kind
            && r.owner.eq_ignore_ascii_case(&repo_ref.owner)
            && r.repo.eq_ignore_ascii_case(&repo_ref.repo)
    });

    if already_exists {
        return Err(format!(
            "El repositorio '{}/{}' ya está en la lista",
            repo_ref.owner, repo_ref.repo
        ));
    }

    let tracked = TrackedRepo {
        id: Uuid::new_v4().to_string(),
        alias: display_alias,
        provider: provider_kind,
        owner: repo_ref.owner,
        repo: repo_ref.repo,
        etag: None,
        installed_version: None,
        latest_version: None,
        has_update: false,
        last_checked_at: None,
        cached_releases: Vec::new(),
    };

    store.repositories.push(tracked.clone());
    state.storage.save(&store)?;

    Ok(tracked)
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

async fn check_single_repo(state: &AppState, id: &str) -> Result<CheckUpdateResponse, String> {
    let (provider_kind, owner, repo_name, etag, token) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        (
            target.provider.clone(),
            target.owner.clone(),
            target.repo.clone(),
            target.etag.clone(),
            store.settings.github_token.clone(),
        )
    };

    let provider = state
        .providers
        .get(&provider_kind)
        .map_err(|e| e.to_string())?;

    let result = provider
        .fetch_releases(&owner, &repo_name, etag.as_deref(), token.as_deref())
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
) -> Result<Option<ReadmeInfo>, String> {
    let (provider_kind, owner, repo_name, token) = {
        let store = state
            .store
            .lock()
            .map_err(|_| "Estado interno bloqueado".to_string())?;

        let target = store
            .repositories
            .iter()
            .find(|r| r.id == id)
            .ok_or_else(|| "Repositorio no encontrado".to_string())?;

        (
            target.provider.clone(),
            target.owner.clone(),
            target.repo.clone(),
            store.settings.github_token.clone(),
        )
    };

    let provider = state
        .providers
        .get(&provider_kind)
        .map_err(|e| e.to_string())?;

    provider
        .fetch_readme(&owner, &repo_name, token.as_deref())
        .await
        .map_err(|e| e.to_string())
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
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let normalized = AppSettings {
        github_token: settings
            .github_token
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty()),
    };

    let mut store = state
        .store
        .lock()
        .map_err(|_| "Estado interno bloqueado".to_string())?;
    store.settings = normalized.clone();
    state.storage.save(&store)?;

    Ok(normalized)
}

#[tauri::command]
pub fn get_data_dir_path(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.storage.data_dir().to_string_lossy().to_string())
}
