use chrono::Local;
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, USER_AGENT};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256, Sha512};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

use crate::archive::{
    build_backup_dir_name, extract_zip_archive, move_dir_to_backup, move_file_to_backup,
    sanitize_path_segment,
};
use crate::checksum::{
    compare_expected_checksum, format_hex, resolve_expected_checksum, ChecksumVerification,
};
use crate::providers::{
    auth_header_for_provider, infer_project_type_from_coords, url_matches_repo_host, AssetInfo,
    ProviderKind,
};
use crate::storage::{AppSettings, TrackedRepo};

pub const DOWNLOAD_PROGRESS_EVENT: &str = "download-progress";
#[cfg(desktop)]
const DEFAULT_BASE_FOLDER_NAME: &str = "PortDock_Ports";
const EMIT_INTERVAL: Duration = Duration::from_millis(100);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InstallStrategy {
    Fresh,
    Replace,
    Backup,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DownloadStage {
    Downloading,
    Verifying,
    ChecksumMismatch,
    BackingUp,
    Extracting,
    Completed,
    Cancelled,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub download_id: String,
    pub repo_id: String,
    pub release_tag: String,
    pub asset_name: String,
    pub stage: DownloadStage,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percentage: f64,
    pub speed_bytes_per_sec: f64,
    pub message: Option<String>,
    #[serde(default)]
    pub checksum: Option<ChecksumVerification>,
    #[serde(default)]
    pub saved_file_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub repo: TrackedRepo,
    pub install_path: String,
    pub backup_path: Option<String>,
    pub extracted: bool,
    pub checksum: ChecksumVerification,
    pub pending_download_id: Option<String>,
    #[serde(default)]
    pub saved_file_path: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PendingChecksumInstall {
    pub download_id: String,
    pub repo_id: String,
    pub repo_name: String,
    pub current_version: Option<String>,
    pub release_tag: String,
    pub asset_name: String,
    pub strategy: InstallStrategy,
    pub base_install_dir: PathBuf,
    pub target_install_dir: PathBuf,
    pub auto_extract_zip: bool,
    pub delete_zip_after_extract: bool,
    pub staged_file_path: PathBuf,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub checksum: ChecksumVerification,
    pub previous_installed_file: Option<String>,
    pub preserve_sibling_files: bool,
    pub skip_extract: bool,
}

pub enum DownloadOutcome {
    Completed {
        install_path: String,
        backup_path: Option<String>,
        extracted: bool,
        checksum: ChecksumVerification,
        saved_file_path: Option<String>,
    },
    MismatchPaused {
        pending: Box<PendingChecksumInstall>,
    },
}

pub struct DownloadRequest {
    pub download_id: String,
    pub repo_id: String,
    pub repo_name: String,
    pub current_version: Option<String>,
    pub release_tag: String,
    pub asset_name: String,
    pub download_url: String,
    pub asset_size: u64,
    pub strategy: InstallStrategy,
    pub base_install_dir: PathBuf,
    pub target_install_dir: PathBuf,
    pub auto_extract_zip: bool,
    pub delete_zip_after_extract: bool,
    pub verify_sha256: bool,
    pub asset_digest: Option<String>,
    pub release_assets: Vec<AssetInfo>,
    pub provider: ProviderKind,
    pub repo_base_url: String,
    pub auth_token: Option<String>,
    pub previous_installed_file: Option<String>,
    pub preserve_sibling_files: bool,
    pub skip_extract: bool,
}

/// Returns `true` for Minecraft mod/plugin package archives (`.jar`, `.mrpack`)
/// that must never be auto-extracted into the destination folder.
pub fn is_mod_package_asset(asset_name: &str) -> bool {
    let lower = asset_name.trim().to_ascii_lowercase();
    lower.ends_with(".jar") || lower.ends_with(".mrpack")
}

/// Returns `true` when a Minecraft download must be saved verbatim without extraction
/// and without removing sibling files in a shared folder (`mods/`, `resourcepacks/`,
/// `shaderpacks/`, `Modpacks/`).
pub fn is_no_extract_minecraft_download(asset_name: &str, project_type: Option<&str>) -> bool {
    if is_mod_package_asset(asset_name) {
        return true;
    }
    matches!(
        project_type
            .map(|s| s.trim().to_ascii_lowercase())
            .as_deref(),
        Some("mod" | "resourcepack" | "shader" | "modpack")
    )
}

/// Returns `true` for Android application packages (`.apk`) that must never be auto-extracted.
pub fn is_android_package_asset(asset_name: &str) -> bool {
    asset_name.trim().to_ascii_lowercase().ends_with(".apk")
}

/// Returns `true` when an asset must be saved verbatim without extraction
/// and without removing sibling files (`.apk`, `.jar`, `.mrpack`, resource packs, shaders, modpacks).
pub fn is_no_extract_asset(asset_name: &str, project_type: Option<&str>) -> bool {
    is_android_package_asset(asset_name) || is_no_extract_minecraft_download(asset_name, project_type)
}

/// Returns `true` only for extractable `.zip` archives (explicitly excluding `.jar`, `.mrpack` and `.apk`).
pub fn is_extractable_zip_asset(asset_name: &str) -> bool {
    let lower = asset_name.trim().to_ascii_lowercase();
    lower.ends_with(".zip") && !is_mod_package_asset(&lower) && !is_android_package_asset(&lower)
}

/// Resolves the default installation directory:
/// - Desktop: `<Desktop>/PortDock_Ports`.
/// - Mobile (Android/iOS): accessible download dir, falling back to `<app_data_dir>/downloads`.
pub fn resolve_default_install_dir(app: &AppHandle) -> PathBuf {
    #[cfg(mobile)]
    {
        if let Ok(downloads) = app.path().download_dir() {
            return downloads;
        }
        return app
            .path()
            .app_data_dir()
            .or_else(|_| app.path().app_local_data_dir())
            .unwrap_or_else(|_| std::env::temp_dir())
            .join("downloads");
    }

    #[cfg(desktop)]
    {
        if let Ok(desktop) = app.path().desktop_dir() {
            return desktop.join(DEFAULT_BASE_FOLDER_NAME);
        }
        if let Ok(home) = app.path().home_dir() {
            return home.join("Desktop").join(DEFAULT_BASE_FOLDER_NAME);
        }
        app.path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join(DEFAULT_BASE_FOLDER_NAME)
    }
}

/// Resolves the configured base installation directory, falling back to `<Desktop>/PortDock_Ports`.
pub fn resolve_base_install_dir(app: &AppHandle, settings: &AppSettings) -> PathBuf {
    settings
        .base_install_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| resolve_default_install_dir(app))
}

/// Resolves the default Minecraft `mods` folder for the current OS.
/// On Windows: `%APPDATA%\.minecraft\mods`.
pub fn resolve_default_minecraft_mods_dir(app: &AppHandle) -> PathBuf {
    #[cfg(mobile)]
    {
        resolve_default_install_dir(app).join("mods")
    }

    #[cfg(all(desktop, target_os = "windows"))]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            return PathBuf::from(appdata).join(".minecraft").join("mods");
        }
        if let Ok(config_dir) = app.path().config_dir() {
            return config_dir.join(".minecraft").join("mods");
        }
        if let Ok(home) = app.path().home_dir() {
            return home
                .join("AppData")
                .join("Roaming")
                .join(".minecraft")
                .join("mods");
        }
        app.path()
            .app_local_data_dir()
            .unwrap_or_else(|_| std::env::temp_dir())
            .join(".minecraft")
            .join("mods")
    }

    #[cfg(all(desktop, target_os = "macos"))]
    {
        if let Ok(home) = app.path().home_dir() {
            return home
                .join("Library")
                .join("Application Support")
                .join("minecraft")
                .join("mods");
        }
        resolve_default_install_dir(app).join("mods")
    }

    #[cfg(all(desktop, not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Ok(home) = app.path().home_dir() {
            return home.join(".minecraft").join("mods");
        }
        resolve_default_install_dir(app).join("mods")
    }
}

/// Resolves the configured Minecraft `mods` directory, falling back to the OS default.
pub fn resolve_minecraft_mods_dir(app: &AppHandle, settings: &AppSettings) -> PathBuf {
    settings
        .minecraft_mods_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| resolve_default_minecraft_mods_dir(app))
}

/// Resolves the default Minecraft modpacks folder: `<PortDock_base>/Modpacks`.
pub fn resolve_default_minecraft_modpacks_dir(app: &AppHandle, settings: &AppSettings) -> PathBuf {
    resolve_base_install_dir(app, settings).join("Modpacks")
}

/// Resolves the configured Minecraft modpacks directory, falling back to `<PortDock_base>/Modpacks`.
pub fn resolve_minecraft_modpacks_dir(app: &AppHandle, settings: &AppSettings) -> PathBuf {
    settings
        .minecraft_modpacks_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| resolve_default_minecraft_modpacks_dir(app, settings))
}

/// Derives a sibling `.minecraft` subfolder (`resourcepacks` / `shaderpacks`) from `mods_dir`.
/// If `mods_dir` ends with `mods` (case-insensitive) and has a parent, uses `<parent>/<folder_name>`.
/// Otherwise falls back to `<mods_dir>/<folder_name>`.
pub fn resolve_minecraft_sibling_dir(mods_dir: &Path, folder_name: &str) -> PathBuf {
    let is_mods_leaf = mods_dir
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.eq_ignore_ascii_case("mods"));

    if is_mods_leaf {
        if let Some(parent) = mods_dir.parent() {
            if !parent.as_os_str().is_empty() {
                return parent.join(folder_name);
            }
        }
    }
    mods_dir.join(folder_name)
}

/// Determines the effective Minecraft project type for routing and extraction behavior.
pub fn resolve_effective_project_type(
    repo: &TrackedRepo,
    asset_name: Option<&str>,
) -> Option<String> {
    if let Some(name) = asset_name {
        if name.trim().to_ascii_lowercase().ends_with(".mrpack") {
            return Some("modpack".to_string());
        }
    }

    if let Some(pt) = repo
        .project_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(pt.to_ascii_lowercase());
    }

    if let Some(inferred) = infer_project_type_from_coords(&repo.provider, &repo.owner) {
        return Some(inferred);
    }

    if let Some(name) = asset_name {
        if name.trim().to_ascii_lowercase().ends_with(".jar")
            && matches!(
                repo.provider,
                ProviderKind::Modrinth | ProviderKind::CurseForge
            )
        {
            return Some("mod".to_string());
        }
    }

    None
}

/// Resolves the installation directory for a specific repository and optional asset filename.
/// Priority:
/// 1) `custom_install_dir` (always respected when set by the user).
/// 2) Smart Minecraft routing by `project_type` / asset extension (`mod`, `resourcepack`, `shader`, `modpack`).
/// 3) Default PortDock folder `<base_install_dir>/<repo>`.
pub fn resolve_repo_install_dir_for_asset(
    app: &AppHandle,
    settings: &AppSettings,
    repo: &TrackedRepo,
    asset_name: Option<&str>,
) -> PathBuf {
    if let Some(custom) = repo
        .custom_install_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return PathBuf::from(custom);
    }

    match resolve_effective_project_type(repo, asset_name).as_deref() {
        Some("mod") => resolve_minecraft_mods_dir(app, settings),
        Some("resourcepack") => {
            let mods_dir = resolve_minecraft_mods_dir(app, settings);
            resolve_minecraft_sibling_dir(&mods_dir, "resourcepacks")
        }
        Some("shader") => {
            let mods_dir = resolve_minecraft_mods_dir(app, settings);
            resolve_minecraft_sibling_dir(&mods_dir, "shaderpacks")
        }
        Some("modpack") => resolve_minecraft_modpacks_dir(app, settings),
        _ => resolve_base_install_dir(app, settings).join(sanitize_path_segment(&repo.repo)),
    }
}

/// Resolves the installation directory for a specific repository without asset context.
pub fn resolve_repo_install_dir(
    app: &AppHandle,
    settings: &AppSettings,
    repo: &TrackedRepo,
) -> PathBuf {
    resolve_repo_install_dir_for_asset(app, settings, repo, None)
}

/// Returns `true` if `path` exists and contains at least one entry.
pub fn dir_has_contents(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    std::fs::read_dir(path)
        .ok()
        .and_then(|mut it| it.next())
        .is_some()
}

fn emit_progress(app: &AppHandle, event: &DownloadProgressEvent) {
    let _ = app.emit(DOWNLOAD_PROGRESS_EVENT, event);
}

/// Performs streaming download with optional streaming SHA-256 verification.
/// If a checksum mismatch is detected, pauses before backup/extraction and returns
/// [`DownloadOutcome::MismatchPaused`] so the user can choose to discard or continue.
pub async fn download_and_install(
    app: AppHandle,
    req: DownloadRequest,
    cancel_flag: Arc<AtomicBool>,
) -> Result<DownloadOutcome, String> {
    let downloads_dir = req.base_install_dir.join("_downloads");
    tokio::fs::create_dir_all(&downloads_dir)
        .await
        .map_err(|e| {
            format!(
                "No se pudo crear la carpeta temporal {}: {e}",
                downloads_dir.display()
            )
        })?;

    let safe_asset_name = sanitize_path_segment(&req.asset_name);
    let part_path = downloads_dir.join(format!("{}_{}.part", req.download_id, safe_asset_name));
    let final_download_path =
        downloads_dir.join(format!("{}_{}", req.download_id, safe_asset_name));

    let client = reqwest::Client::builder()
        .user_agent(concat!("PortDock/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("No se pudo inicializar el cliente HTTP: {e}"))?;

    let mut http_req = client
        .get(&req.download_url)
        .header(USER_AGENT, concat!("PortDock/", env!("CARGO_PKG_VERSION")))
        .header(ACCEPT, "application/octet-stream");

    if let Some((name, value)) = req
        .auth_token
        .as_deref()
        .filter(|_| url_matches_repo_host(&req.provider, &req.repo_base_url, &req.download_url))
        .and_then(|t| auth_header_for_provider(&req.provider, t))
    {
        http_req = http_req.header(name, value);
    }

    let response = match http_req.send().await {
        Ok(resp) => resp,
        Err(err) => {
            let msg = format!("Error de red al descargar {}: {err}", req.asset_name);
            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: req.download_id.clone(),
                    repo_id: req.repo_id.clone(),
                    release_tag: req.release_tag.clone(),
                    asset_name: req.asset_name.clone(),
                    stage: DownloadStage::Error,
                    downloaded_bytes: 0,
                    total_bytes: (req.asset_size > 0).then_some(req.asset_size),
                    percentage: 0.0,
                    speed_bytes_per_sec: 0.0,
                    message: Some(msg.clone()),
                    checksum: None,
                    saved_file_path: None,
                },
            );
            return Err(msg);
        }
    };

    if !response.status().is_success() {
        let msg = format!(
            "El servidor respondió HTTP {} al descargar {}",
            response.status().as_u16(),
            req.asset_name
        );
        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: req.download_id.clone(),
                repo_id: req.repo_id.clone(),
                release_tag: req.release_tag.clone(),
                asset_name: req.asset_name.clone(),
                stage: DownloadStage::Error,
                downloaded_bytes: 0,
                total_bytes: (req.asset_size > 0).then_some(req.asset_size),
                percentage: 0.0,
                speed_bytes_per_sec: 0.0,
                message: Some(msg.clone()),
                checksum: None,
                saved_file_path: None,
            },
        );
        return Err(msg);
    }

    let total_bytes = response
        .content_length()
        .filter(|&len| len > 0)
        .or_else(|| (req.asset_size > 0).then_some(req.asset_size));

    let mut file = tokio::fs::File::create(&part_path).await.map_err(|e| {
        format!(
            "No se pudo crear archivo temporal {}: {e}",
            part_path.display()
        )
    })?;

    let mut hasher_256 = req.verify_sha256.then(Sha256::new);
    let mut hasher_512 = req.verify_sha256.then(Sha512::new);
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let started_at = Instant::now();
    let mut last_emit = Instant::now() - EMIT_INTERVAL;

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: req.download_id.clone(),
                    repo_id: req.repo_id.clone(),
                    release_tag: req.release_tag.clone(),
                    asset_name: req.asset_name.clone(),
                    stage: DownloadStage::Cancelled,
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percentage: compute_percentage(downloaded, total_bytes),
                    speed_bytes_per_sec: 0.0,
                    message: Some("Descarga cancelada por el usuario.".to_string()),
                    checksum: None,
                    saved_file_path: None,
                },
            );
            return Err("Descarga cancelada por el usuario".to_string());
        }

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(err) => {
                drop(file);
                let _ = tokio::fs::remove_file(&part_path).await;
                let msg = format!("Error leyendo stream de descarga: {err}");
                emit_progress(
                    &app,
                    &DownloadProgressEvent {
                        download_id: req.download_id.clone(),
                        repo_id: req.repo_id.clone(),
                        release_tag: req.release_tag.clone(),
                        asset_name: req.asset_name.clone(),
                        stage: DownloadStage::Error,
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percentage: compute_percentage(downloaded, total_bytes),
                        speed_bytes_per_sec: 0.0,
                        message: Some(msg.clone()),
                        checksum: None,
                        saved_file_path: None,
                    },
                );
                return Err(msg);
            }
        };

        if let Some(h) = hasher_256.as_mut() {
            h.update(&chunk);
        }
        if let Some(h) = hasher_512.as_mut() {
            h.update(&chunk);
        }

        if let Err(err) = file.write_all(&chunk).await {
            drop(file);
            let _ = tokio::fs::remove_file(&part_path).await;
            let msg = format!("Error escribiendo archivo descargado: {err}");
            return Err(msg);
        }

        downloaded += chunk.len() as u64;
        if last_emit.elapsed() >= EMIT_INTERVAL {
            let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: req.download_id.clone(),
                    repo_id: req.repo_id.clone(),
                    release_tag: req.release_tag.clone(),
                    asset_name: req.asset_name.clone(),
                    stage: DownloadStage::Downloading,
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percentage: compute_percentage(downloaded, total_bytes),
                    speed_bytes_per_sec: downloaded as f64 / elapsed,
                    message: None,
                    checksum: None,
                    saved_file_path: None,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Error finalizando archivo descargado: {e}"))?;
    drop(file);

    // Emit final 100% downloading tick before verification/backup/extraction.
    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    emit_progress(
        &app,
        &DownloadProgressEvent {
            download_id: req.download_id.clone(),
            repo_id: req.repo_id.clone(),
            release_tag: req.release_tag.clone(),
            asset_name: req.asset_name.clone(),
            stage: DownloadStage::Downloading,
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percentage: 100.0,
            speed_bytes_per_sec: downloaded as f64 / elapsed,
            message: None,
            checksum: None,
            saved_file_path: None,
        },
    );

    if cancel_flag.load(Ordering::Relaxed) {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err("Descarga cancelada por el usuario".to_string());
    }

    tokio::fs::rename(&part_path, &final_download_path)
        .await
        .map_err(|e| format!("No se pudo mover archivo descargado: {e}"))?;

    let verification = if let (Some(h256), Some(h512)) = (hasher_256, hasher_512) {
        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: req.download_id.clone(),
                repo_id: req.repo_id.clone(),
                release_tag: req.release_tag.clone(),
                asset_name: req.asset_name.clone(),
                stage: DownloadStage::Verifying,
                downloaded_bytes: downloaded,
                total_bytes: total_bytes.or(Some(downloaded)),
                percentage: 100.0,
                speed_bytes_per_sec: 0.0,
                message: Some("Verificando checksum...".to_string()),
                checksum: None,
                saved_file_path: None,
            },
        );

        let actual_sha256 = format_hex(&h256.finalize());
        let actual_sha512 = format_hex(&h512.finalize());
        let expected = resolve_expected_checksum(
            &client,
            &req.asset_name,
            req.asset_digest.as_deref(),
            &req.release_assets,
            &req.provider,
            &req.repo_base_url,
            req.auth_token.as_deref(),
        )
        .await;

        compare_expected_checksum(expected, actual_sha256, actual_sha512)
    } else {
        ChecksumVerification::Skipped
    };

    let pending = PendingChecksumInstall {
        download_id: req.download_id,
        repo_id: req.repo_id,
        repo_name: req.repo_name,
        current_version: req.current_version,
        release_tag: req.release_tag,
        asset_name: req.asset_name,
        strategy: req.strategy,
        base_install_dir: req.base_install_dir,
        target_install_dir: req.target_install_dir,
        auto_extract_zip: req.auto_extract_zip,
        delete_zip_after_extract: req.delete_zip_after_extract,
        staged_file_path: final_download_path,
        downloaded_bytes: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        checksum: verification.clone(),
        previous_installed_file: req.previous_installed_file,
        preserve_sibling_files: req.preserve_sibling_files,
        skip_extract: req.skip_extract,
    };

    if matches!(verification, ChecksumVerification::Mismatch { .. }) {
        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: pending.download_id.clone(),
                repo_id: pending.repo_id.clone(),
                release_tag: pending.release_tag.clone(),
                asset_name: pending.asset_name.clone(),
                stage: DownloadStage::ChecksumMismatch,
                downloaded_bytes: pending.downloaded_bytes,
                total_bytes: pending.total_bytes,
                percentage: 100.0,
                speed_bytes_per_sec: 0.0,
                message: None,
                checksum: Some(verification),
                saved_file_path: None,
            },
        );
        return Ok(DownloadOutcome::MismatchPaused {
            pending: Box::new(pending),
        });
    }

    let (install_path, backup_path, extracted, saved_file_path) =
        finalize_install(app, pending, cancel_flag).await?;

    Ok(DownloadOutcome::Completed {
        install_path,
        backup_path,
        extracted,
        checksum: verification,
        saved_file_path,
    })
}

/// Completes backup, optional `.zip` extraction (with redundant root folder flattening),
/// and optional temporary `.zip` cleanup for a staged downloaded file.
pub async fn finalize_install(
    app: AppHandle,
    pending: PendingChecksumInstall,
    cancel_flag: Arc<AtomicBool>,
) -> Result<(String, Option<String>, bool, Option<String>), String> {
    let safe_asset_name = sanitize_path_segment(&pending.asset_name);
    let preserve_siblings = pending.preserve_sibling_files
        || is_mod_package_asset(&pending.asset_name)
        || is_android_package_asset(&pending.asset_name);

    // Handle backup safely: for Minecraft files (.jar / .mrpack / resourcepacks / shaders / modpacks),
    // only touch the previous file belonging to this project so sibling files in shared folders are preserved.
    let mut backup_path_out: Option<String> = None;
    if preserve_siblings {
        tokio::fs::create_dir_all(&pending.target_install_dir)
            .await
            .map_err(|e| {
                format!(
                    "No se pudo crear la carpeta de instalación {}: {e}",
                    pending.target_install_dir.display()
                )
            })?;

        let dest_file = pending.target_install_dir.join(&safe_asset_name);
        let prev_file = pending
            .previous_installed_file
            .as_deref()
            .map(sanitize_path_segment)
            .map(|name| pending.target_install_dir.join(name));

        let mut old_files: Vec<PathBuf> = Vec::new();
        if let Some(prev) = prev_file.as_ref() {
            if prev.is_file() {
                old_files.push(prev.clone());
            }
        }
        if dest_file.is_file() && !old_files.iter().any(|p| p == &dest_file) {
            old_files.push(dest_file.clone());
        }

        if pending.strategy == InstallStrategy::Backup && !old_files.is_empty() {
            let timestamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
            let backup_name = build_backup_dir_name(
                &pending.repo_name,
                pending.current_version.as_deref(),
                &timestamp,
            );
            let backup_dir = pending.base_install_dir.join("_backups").join(backup_name);

            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: pending.download_id.clone(),
                    repo_id: pending.repo_id.clone(),
                    release_tag: pending.release_tag.clone(),
                    asset_name: pending.asset_name.clone(),
                    stage: DownloadStage::BackingUp,
                    downloaded_bytes: pending.downloaded_bytes,
                    total_bytes: pending.total_bytes,
                    percentage: 100.0,
                    speed_bytes_per_sec: 0.0,
                    message: Some(format!("Guardando backup en {}", backup_dir.display())),
                    checksum: Some(pending.checksum.clone()),
                    saved_file_path: None,
                },
            );

            let backup_dir_clone = backup_dir.clone();
            tokio::task::spawn_blocking(move || -> Result<(), String> {
                for src_file in old_files {
                    if let Some(file_name) = src_file.file_name() {
                        move_file_to_backup(&src_file, &backup_dir_clone.join(file_name))?;
                    }
                }
                Ok(())
            })
            .await
            .map_err(|e| format!("Error en tarea de backup: {e}"))??;

            backup_path_out = Some(backup_dir.to_string_lossy().to_string());
        } else if pending.strategy == InstallStrategy::Replace {
            if let Some(prev) = prev_file {
                if prev.is_file() && prev != dest_file {
                    let _ = tokio::fs::remove_file(&prev).await;
                }
            }
        }
    } else if pending.strategy == InstallStrategy::Backup
        && dir_has_contents(&pending.target_install_dir)
    {
        let timestamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
        let backup_name = build_backup_dir_name(
            &pending.repo_name,
            pending.current_version.as_deref(),
            &timestamp,
        );
        let backup_dir = pending.base_install_dir.join("_backups").join(backup_name);

        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: pending.download_id.clone(),
                repo_id: pending.repo_id.clone(),
                release_tag: pending.release_tag.clone(),
                asset_name: pending.asset_name.clone(),
                stage: DownloadStage::BackingUp,
                downloaded_bytes: pending.downloaded_bytes,
                total_bytes: pending.total_bytes,
                percentage: 100.0,
                speed_bytes_per_sec: 0.0,
                message: Some(format!("Guardando backup en {}", backup_dir.display())),
                checksum: Some(pending.checksum.clone()),
                saved_file_path: None,
            },
        );

        let src = pending.target_install_dir.clone();
        let dst = backup_dir.clone();
        tokio::task::spawn_blocking(move || move_dir_to_backup(&src, &dst))
            .await
            .map_err(|e| format!("Error en tarea de backup: {e}"))??;

        backup_path_out = Some(backup_dir.to_string_lossy().to_string());
    }

    tokio::fs::create_dir_all(&pending.target_install_dir)
        .await
        .map_err(|e| {
            format!(
                "No se pudo crear la carpeta de instalación {}: {e}",
                pending.target_install_dir.display()
            )
        })?;

    let is_zip = is_extractable_zip_asset(&pending.asset_name);
    let should_extract = is_zip && pending.auto_extract_zip && !pending.skip_extract;
    let mut saved_file_path_out: Option<String> = None;
    if should_extract {
        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: pending.download_id.clone(),
                repo_id: pending.repo_id.clone(),
                release_tag: pending.release_tag.clone(),
                asset_name: pending.asset_name.clone(),
                stage: DownloadStage::Extracting,
                downloaded_bytes: pending.downloaded_bytes,
                total_bytes: pending.total_bytes,
                percentage: 0.0,
                speed_bytes_per_sec: 0.0,
                message: Some("Descomprimiendo archivo ZIP...".to_string()),
                checksum: Some(pending.checksum.clone()),
                saved_file_path: None,
            },
        );

        let zip_path_clone = pending.staged_file_path.clone();
        let target_clone = pending.target_install_dir.clone();
        let cancel_clone = Arc::clone(&cancel_flag);
        let app_clone = app.clone();
        let dl_id = pending.download_id.clone();
        let repo_id = pending.repo_id.clone();
        let release_tag = pending.release_tag.clone();
        let asset_name = pending.asset_name.clone();
        let downloaded = pending.downloaded_bytes;
        let total_opt = pending.total_bytes;
        let checksum_opt = Some(pending.checksum.clone());

        let extract_result = tokio::task::spawn_blocking(move || {
            let mut last_extract_emit = Instant::now() - EMIT_INTERVAL;
            extract_zip_archive(
                &zip_path_clone,
                &target_clone,
                &cancel_clone,
                |cur, total| {
                    if cur == total || last_extract_emit.elapsed() >= EMIT_INTERVAL {
                        let pct = if total > 0 {
                            (cur as f64 / total as f64) * 100.0
                        } else {
                            100.0
                        };
                        emit_progress(
                            &app_clone,
                            &DownloadProgressEvent {
                                download_id: dl_id.clone(),
                                repo_id: repo_id.clone(),
                                release_tag: release_tag.clone(),
                                asset_name: asset_name.clone(),
                                stage: DownloadStage::Extracting,
                                downloaded_bytes: downloaded,
                                total_bytes: total_opt,
                                percentage: pct,
                                speed_bytes_per_sec: 0.0,
                                message: Some(format!("Extrayendo {cur}/{total} elementos...")),
                                checksum: checksum_opt.clone(),
                                saved_file_path: None,
                            },
                        );
                        last_extract_emit = Instant::now();
                    }
                },
            )
        })
        .await
        .map_err(|e| format!("Error en hilo de descompresión: {e}"))?;

        if let Err(err) = extract_result {
            let stage = if cancel_flag.load(Ordering::Relaxed) {
                DownloadStage::Cancelled
            } else {
                DownloadStage::Error
            };
            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: pending.download_id.clone(),
                    repo_id: pending.repo_id.clone(),
                    release_tag: pending.release_tag.clone(),
                    asset_name: pending.asset_name.clone(),
                    stage,
                    downloaded_bytes: pending.downloaded_bytes,
                    total_bytes: pending.total_bytes,
                    percentage: 0.0,
                    speed_bytes_per_sec: 0.0,
                    message: Some(err.clone()),
                    checksum: Some(pending.checksum.clone()),
                    saved_file_path: None,
                },
            );
            return Err(err);
        }

        if pending.delete_zip_after_extract {
            let _ = tokio::fs::remove_file(&pending.staged_file_path).await;
        }
    } else {
        #[cfg(target_os = "android")]
        let public_saved = {
            let staged_clone = pending.staged_file_path.clone();
            let name_clone = safe_asset_name.clone();
            tokio::task::spawn_blocking(move || {
                export_file_to_public_downloads(&staged_clone, &name_clone)
            })
            .await
            .ok()
            .flatten()
        };

        #[cfg(target_os = "android")]
        if let Some(public_display_path) = public_saved {
            let _ = tokio::fs::remove_file(&pending.staged_file_path).await;
            saved_file_path_out = Some(public_display_path);
            let install_path_str = "Download/PortDock".to_string();
            let completion_message = format!("Guardado en {install_path_str}");
            emit_progress(
                &app,
                &DownloadProgressEvent {
                    download_id: pending.download_id,
                    repo_id: pending.repo_id,
                    release_tag: pending.release_tag,
                    asset_name: pending.asset_name,
                    stage: DownloadStage::Completed,
                    downloaded_bytes: pending.downloaded_bytes,
                    total_bytes: pending.total_bytes,
                    percentage: 100.0,
                    speed_bytes_per_sec: 0.0,
                    message: Some(completion_message),
                    checksum: Some(pending.checksum),
                    saved_file_path: saved_file_path_out.clone(),
                },
            );
            return Ok((
                install_path_str,
                backup_path_out,
                false,
                saved_file_path_out,
            ));
        }

        let dest_file = pending.target_install_dir.join(&safe_asset_name);
        if tokio::fs::rename(&pending.staged_file_path, &dest_file)
            .await
            .is_err()
        {
            tokio::fs::copy(&pending.staged_file_path, &dest_file)
                .await
                .map_err(|e| {
                    format!(
                        "No se pudo copiar {} a {}: {e}",
                        pending.staged_file_path.display(),
                        dest_file.display()
                    )
                })?;
            let _ = tokio::fs::remove_file(&pending.staged_file_path).await;
        }
        saved_file_path_out = Some(dest_file.to_string_lossy().to_string());
    }

    let install_path_str = pending.target_install_dir.to_string_lossy().to_string();
    let completion_message = if should_extract {
        format!("Instalado en {install_path_str}")
    } else {
        format!("Guardado en {install_path_str}")
    };
    emit_progress(
        &app,
        &DownloadProgressEvent {
            download_id: pending.download_id,
            repo_id: pending.repo_id,
            release_tag: pending.release_tag,
            asset_name: pending.asset_name,
            stage: DownloadStage::Completed,
            downloaded_bytes: pending.downloaded_bytes,
            total_bytes: pending.total_bytes,
            percentage: 100.0,
            speed_bytes_per_sec: 0.0,
            message: Some(completion_message),
            checksum: Some(pending.checksum),
            saved_file_path: saved_file_path_out.clone(),
        },
    );

    Ok((
        install_path_str,
        backup_path_out,
        should_extract,
        saved_file_path_out,
    ))
}

fn compute_percentage(downloaded: u64, total: Option<u64>) -> f64 {
    match total {
        Some(t) if t > 0 => ((downloaded as f64 / t as f64) * 100.0).min(100.0),
        _ => 0.0,
    }
}

#[cfg(target_os = "android")]
fn mime_type_for_download(file_name: &str) -> &'static str {
    let lower = file_name.trim().to_ascii_lowercase();
    if lower.ends_with(".apk") {
        "application/vnd.android.package-archive"
    } else if lower.ends_with(".zip") {
        "application/zip"
    } else if lower.ends_with(".jar") {
        "application/java-archive"
    } else if lower.ends_with(".mrpack") {
        "application/x-modrinth-modpack+zip"
    } else {
        "application/octet-stream"
    }
}

#[cfg(target_os = "android")]
fn export_file_to_public_downloads(source_path: &Path, file_name: &str) -> Option<String> {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JavaVM;
    use std::mem::ManuallyDrop;

    let ctx = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
    let mut env = vm.attach_current_thread().ok()?;

    // Never drop the global Android Context reference.
    let context = ManuallyDrop::new(unsafe { JObject::from_raw(ctx.context().cast()) });

    let result = (|| -> jni::errors::Result<Option<String>> {
        let class_loader = env
            .call_method(&*context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let class_name = env.new_string("com.portdock.app.PublicDownloads")?;
        let cls_obj = env
            .call_method(
                class_loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&class_name)],
            )?
            .l()?;
        let helper_cls = JClass::from(cls_obj);

        let src_jstr = env.new_string(source_path.to_string_lossy().as_ref())?;
        let name_jstr = env.new_string(file_name)?;
        let mime_jstr = env.new_string(mime_type_for_download(file_name))?;

        let ret = env
            .call_static_method(
                helper_cls,
                "saveToPublicDownloads",
                "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                &[
                    JValue::Object(&context),
                    JValue::Object(&src_jstr),
                    JValue::Object(&name_jstr),
                    JValue::Object(&mime_jstr),
                ],
            )?
            .l()?;

        if ret.is_null() {
            return Ok(None);
        }

        let ret_jstr = JString::from(ret);
        let value: String = env.get_string(&ret_jstr)?.into();
        Ok(Some(value))
    })();

    match result {
        Ok(path) => path,
        Err(_) => {
            let _ = env.exception_clear();
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_treats_jar_or_mrpack_as_extractable_zip() {
        assert!(is_mod_package_asset("sodium-fabric-0.6.0.jar"));
        assert!(is_mod_package_asset("Fabulously.Optimized.MRPACK"));
        assert!(!is_extractable_zip_asset("sodium-fabric-0.6.0.jar"));
        assert!(!is_extractable_zip_asset("Fabulously.Optimized.MRPACK"));
        assert!(is_extractable_zip_asset("my-port-win64.zip"));
        assert!(is_extractable_zip_asset("MY-PORT.ZIP"));
        assert!(!is_extractable_zip_asset("archive.tar.gz"));
    }

    #[test]
    fn never_treats_apk_as_extractable_zip() {
        assert!(is_android_package_asset("app-release.apk"));
        assert!(is_android_package_asset("APP-RELEASE.APK"));
        assert!(!is_android_package_asset("app-release.zip"));
        assert!(is_no_extract_asset("app-release.apk", None));
        assert!(is_no_extract_asset("app-release.APK", Some("repo")));
        assert!(!is_extractable_zip_asset("app-release.apk"));
        assert!(!is_extractable_zip_asset("APP-RELEASE.APK"));
    }

    #[test]
    fn resolves_minecraft_sibling_directories() {
        let mods = PathBuf::from(r"C:\Users\Test\AppData\Roaming\.minecraft\mods");
        assert_eq!(
            resolve_minecraft_sibling_dir(&mods, "resourcepacks"),
            PathBuf::from(r"C:\Users\Test\AppData\Roaming\.minecraft\resourcepacks")
        );
        assert_eq!(
            resolve_minecraft_sibling_dir(&mods, "shaderpacks"),
            PathBuf::from(r"C:\Users\Test\AppData\Roaming\.minecraft\shaderpacks")
        );

        let custom = PathBuf::from(r"D:\Instances\CustomMods");
        assert_eq!(
            resolve_minecraft_sibling_dir(&custom, "shaderpacks"),
            PathBuf::from(r"D:\Instances\CustomMods\shaderpacks")
        );
    }

    #[test]
    fn detects_no_extract_minecraft_downloads() {
        assert!(is_no_extract_minecraft_download(
            "pack.zip",
            Some("resourcepack")
        ));
        assert!(is_no_extract_minecraft_download("bsl.zip", Some("shader")));
        assert!(is_no_extract_minecraft_download(
            "modpack.zip",
            Some("modpack")
        ));
        assert!(is_no_extract_minecraft_download("sodium.jar", Some("mod")));
        assert!(is_no_extract_minecraft_download("pack.mrpack", None));
        assert!(!is_no_extract_minecraft_download(
            "server-plugin.zip",
            Some("plugin")
        ));
        assert!(!is_no_extract_minecraft_download("app-win64.zip", None));
    }

    #[test]
    fn maps_curseforge_class_ids() {
        assert_eq!(crate::providers::map_curseforge_class_id(6), Some("mod"));
        assert_eq!(
            crate::providers::map_curseforge_class_id(4471),
            Some("modpack")
        );
        assert_eq!(
            crate::providers::map_curseforge_class_id(12),
            Some("resourcepack")
        );
        assert_eq!(
            crate::providers::map_curseforge_class_id(6552),
            Some("shader")
        );
        assert_eq!(crate::providers::map_curseforge_class_id(5), Some("plugin"));
        assert_eq!(crate::providers::map_curseforge_class_id(99999), None);
    }
}
