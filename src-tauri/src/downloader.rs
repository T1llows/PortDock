use chrono::Local;
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, AUTHORIZATION, USER_AGENT};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

use crate::archive::{
    build_backup_dir_name, extract_zip_archive, move_dir_to_backup, sanitize_path_segment,
};
use crate::storage::{AppSettings, TrackedRepo};

pub const DOWNLOAD_PROGRESS_EVENT: &str = "download-progress";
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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadResult {
    pub repo: TrackedRepo,
    pub install_path: String,
    pub backup_path: Option<String>,
    pub extracted: bool,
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
    pub github_token: Option<String>,
}

/// Resolves the default installation directory: `<Desktop>/PortDock_Ports`.
pub fn resolve_default_install_dir(app: &AppHandle) -> PathBuf {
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

/// Resolves the installation directory for a specific repository.
/// Respects `custom_install_dir` if set; otherwise uses `<base_install_dir>/<repo>`.
pub fn resolve_repo_install_dir(
    app: &AppHandle,
    settings: &AppSettings,
    repo: &TrackedRepo,
) -> PathBuf {
    if let Some(custom) = repo
        .custom_install_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return PathBuf::from(custom);
    }
    resolve_base_install_dir(app, settings).join(sanitize_path_segment(&repo.repo))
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

fn is_github_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("https://github.com/")
        || lower.starts_with("https://api.github.com/")
        || lower.starts_with("http://github.com/")
        || lower.starts_with("http://api.github.com/")
}

/// Performs streaming download, optional backup, automatic `.zip` extraction (with
/// redundant root folder flattening), and optional temporary `.zip` cleanup.
pub async fn download_and_install(
    app: AppHandle,
    req: DownloadRequest,
    cancel_flag: Arc<AtomicBool>,
) -> Result<(String, Option<String>, bool), String> {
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

    if let Some(token) = req
        .github_token
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        if is_github_url(&req.download_url) {
            http_req = http_req.header(AUTHORIZATION, format!("Bearer {token}"));
        }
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
                    },
                );
                return Err(msg);
            }
        };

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
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Error finalizando archivo descargado: {e}"))?;
    drop(file);

    // Emit final 100% downloading tick before backup/extraction.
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
        },
    );

    if cancel_flag.load(Ordering::Relaxed) {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err("Descarga cancelada por el usuario".to_string());
    }

    tokio::fs::rename(&part_path, &final_download_path)
        .await
        .map_err(|e| format!("No se pudo mover archivo descargado: {e}"))?;

    // Handle backup if requested and existing directory has contents.
    let mut backup_path_out: Option<String> = None;
    if req.strategy == InstallStrategy::Backup && dir_has_contents(&req.target_install_dir) {
        let timestamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
        let backup_name =
            build_backup_dir_name(&req.repo_name, req.current_version.as_deref(), &timestamp);
        let backup_dir = req.base_install_dir.join("_backups").join(backup_name);

        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: req.download_id.clone(),
                repo_id: req.repo_id.clone(),
                release_tag: req.release_tag.clone(),
                asset_name: req.asset_name.clone(),
                stage: DownloadStage::BackingUp,
                downloaded_bytes: downloaded,
                total_bytes: total_bytes.or(Some(downloaded)),
                percentage: 100.0,
                speed_bytes_per_sec: 0.0,
                message: Some(format!("Guardando backup en {}", backup_dir.display())),
            },
        );

        let src = req.target_install_dir.clone();
        let dst = backup_dir.clone();
        tokio::task::spawn_blocking(move || move_dir_to_backup(&src, &dst))
            .await
            .map_err(|e| format!("Error en tarea de backup: {e}"))??;

        backup_path_out = Some(backup_dir.to_string_lossy().to_string());
    }

    tokio::fs::create_dir_all(&req.target_install_dir)
        .await
        .map_err(|e| {
            format!(
                "No se pudo crear la carpeta de instalación {}: {e}",
                req.target_install_dir.display()
            )
        })?;

    let is_zip = req.asset_name.to_ascii_lowercase().ends_with(".zip");
    let should_extract = is_zip && req.auto_extract_zip;
    if should_extract {
        emit_progress(
            &app,
            &DownloadProgressEvent {
                download_id: req.download_id.clone(),
                repo_id: req.repo_id.clone(),
                release_tag: req.release_tag.clone(),
                asset_name: req.asset_name.clone(),
                stage: DownloadStage::Extracting,
                downloaded_bytes: downloaded,
                total_bytes: total_bytes.or(Some(downloaded)),
                percentage: 0.0,
                speed_bytes_per_sec: 0.0,
                message: Some("Descomprimiendo archivo ZIP...".to_string()),
            },
        );

        let zip_path_clone = final_download_path.clone();
        let target_clone = req.target_install_dir.clone();
        let cancel_clone = Arc::clone(&cancel_flag);
        let app_clone = app.clone();
        let dl_id = req.download_id.clone();
        let repo_id = req.repo_id.clone();
        let release_tag = req.release_tag.clone();
        let asset_name = req.asset_name.clone();
        let total_opt = total_bytes.or(Some(downloaded));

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
                    download_id: req.download_id.clone(),
                    repo_id: req.repo_id.clone(),
                    release_tag: req.release_tag.clone(),
                    asset_name: req.asset_name.clone(),
                    stage,
                    downloaded_bytes: downloaded,
                    total_bytes: total_opt,
                    percentage: 0.0,
                    speed_bytes_per_sec: 0.0,
                    message: Some(err.clone()),
                },
            );
            return Err(err);
        }

        if req.delete_zip_after_extract {
            let _ = tokio::fs::remove_file(&final_download_path).await;
        }
    } else {
        let dest_file = req.target_install_dir.join(&safe_asset_name);
        if tokio::fs::rename(&final_download_path, &dest_file)
            .await
            .is_err()
        {
            tokio::fs::copy(&final_download_path, &dest_file)
                .await
                .map_err(|e| {
                    format!(
                        "No se pudo copiar {} a {}: {e}",
                        final_download_path.display(),
                        dest_file.display()
                    )
                })?;
            let _ = tokio::fs::remove_file(&final_download_path).await;
        }
    }

    let install_path_str = req.target_install_dir.to_string_lossy().to_string();
    let completion_message = if should_extract {
        format!("Instalado en {install_path_str}")
    } else {
        format!("Guardado en {install_path_str}")
    };
    emit_progress(
        &app,
        &DownloadProgressEvent {
            download_id: req.download_id,
            repo_id: req.repo_id,
            release_tag: req.release_tag,
            asset_name: req.asset_name,
            stage: DownloadStage::Completed,
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percentage: 100.0,
            speed_bytes_per_sec: 0.0,
            message: Some(completion_message),
        },
    );

    Ok((install_path_str, backup_path_out, should_extract))
}

fn compute_percentage(downloaded: u64, total: Option<u64>) -> f64 {
    match total {
        Some(t) if t > 0 => ((downloaded as f64 / t as f64) * 100.0).min(100.0),
        _ => 0.0,
    }
}
