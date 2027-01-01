//! Optional cross-device repository synchronization (Windows <-> Android) using
//! GitHub OAuth Device Flow and a private GitHub Gist.
//!
//! Strict privacy boundary: only portable repository metadata and deletion tombstones
//! are uploaded to `portdock_sync.json`. Device-specific paths, installed versions,
//! caches, API keys, and access tokens are never included in the sync payload.

use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use thiserror::Error;
use tokio::sync::Notify;
use uuid::Uuid;

use crate::background::EVENT_REPOS_REFRESHED;
use crate::commands::{find_latest_compatible_version, AppState};
use crate::providers::{parse_repo_input, ProviderKind};
use crate::storage::{compute_has_update, normalize_host, SyncAccountProfile, TrackedRepo};

pub const GITHUB_SYNC_CLIENT_ID: &str = "Ov23lidoF0gbHHIMelqt";
pub const SYNC_SCHEMA_VERSION: u32 = 1;
pub const SYNC_GIST_DESCRIPTION: &str = "PortDock Cloud Sync (do not delete)";
pub const SYNC_GIST_FILENAME: &str = "portdock_sync.json";

const GITHUB_DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const GITHUB_ACCESS_TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const GITHUB_API_BASE: &str = "https://api.github.com";
const GITHUB_API_VERSION: &str = "2022-11-28";
const USER_AGENT_VALUE: &str = concat!("PortDock/", env!("CARGO_PKG_VERSION"));
const MAX_DEVICE_POLL_SECS: u64 = 900;
const MAX_GIST_LIST_PAGES: usize = 5;
const REQUEST_TIMEOUT_SECS: u64 = 20;

#[derive(Debug, Error)]
pub enum SyncError {
    #[error("No hay una cuenta de sincronización conectada.")]
    NotConnected,

    #[error("No autorizado (401). Vuelve a conectar tu cuenta de GitHub para sincronizar.")]
    Unauthorized,

    #[error("El código de dispositivo expiró. Inicia el inicio de sesión nuevamente.")]
    ExpiredToken,

    #[error("Acceso denegado por el usuario en GitHub.")]
    AccessDenied,

    #[error("Sincronización cancelada.")]
    Cancelled,

    #[error("Límite de peticiones alcanzado (rate limit) en GitHub.")]
    RateLimited,

    #[error("Versión de esquema de sincronización no soportada ({0}). Actualiza PortDock.")]
    UnsupportedSchema(u32),

    #[error("Datos de sincronización inválidos: {0}")]
    InvalidInput(String),

    #[error("Error de red HTTP durante la sincronización: {0}")]
    Network(String),

    #[error("Error de la API de GitHub: {0}")]
    ApiError(String),
}

/// Initial payload returned by `sync_start_device_login`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DeviceLoginStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

/// Outcome of a single Device Flow status check (`sync_check_device_login`).
/// Distinguishes real OAuth statuses from transient network hiccups.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum DeviceLoginCheckResult {
    Authorized { account: SyncAccountProfile },
    Pending { interval: u64 },
    SlowDown { interval: u64 },
    Expired,
    Denied,
    Retry { message: String },
}

/// Sanitized sync status returned by `sync_get_status`, `sync_set_auto_sync`, and `sync_disconnect`.
/// Never exposes the raw OAuth access token.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SyncStatus {
    pub connected: bool,
    pub account: Option<SyncAccountProfile>,
    pub auto_sync: bool,
    pub last_synced_at: Option<String>,
    pub gist_id: Option<String>,
}

/// Summary returned by `sync_now`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SyncNowResult {
    pub gist_id: String,
    pub last_synced_at: String,
    pub total_repositories: usize,
    pub added_local: usize,
    pub updated_local: usize,
    pub removed_local: usize,
    pub uploaded_repositories: usize,
}

/// Root portable document stored inside the private GitHub Gist as `portdock_sync.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PortableSyncPayload {
    pub schema_version: u32,
    pub updated_at: String,
    #[serde(default)]
    pub repositories: Vec<PortableSyncRepo>,
    #[serde(default)]
    pub deleted_repos: HashMap<String, String>,
}

/// Strictly portable repository fields synced across devices.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PortableSyncRepo {
    pub canonical_key: String,
    pub provider: ProviderKind,
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub custom_host: Option<String>,
    pub alias: String,
    pub order: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_loader: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preferred_game_version: Option<String>,
    #[serde(default)]
    pub include_prereleases: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project_type: Option<String>,
    pub updated_at: String,
}

/// Cancellation handle allowing in-flight device login polling to abort immediately.
#[derive(Clone, Default)]
pub struct DevicePollCancellation {
    flag: Arc<AtomicBool>,
    notify: Arc<Notify>,
}

impl DevicePollCancellation {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn cancel(&self) {
        self.flag.store(true, Ordering::Release);
        self.notify.notify_waiters();
    }

    pub fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::Acquire)
    }

    pub fn same_handle(&self, other: &Self) -> bool {
        Arc::ptr_eq(&self.flag, &other.flag)
    }

    pub async fn cancelled(&self) {
        if self.is_cancelled() {
            return;
        }
        self.notify.notified().await;
    }
}

/// Outcome of a pure two-way merge between local state and remote Gist payload.
#[derive(Debug, Clone)]
pub struct MergeOutcome {
    pub repositories: Vec<TrackedRepo>,
    pub deleted_repos: HashMap<String, String>,
    pub outgoing_payload: PortableSyncPayload,
    pub added_local: usize,
    pub updated_local: usize,
    pub removed_local: usize,
}

pub fn build_http_client() -> Client {
    Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
        .build()
        .unwrap_or_default()
}

/// Returns the normalized custom host when `base_url` differs from the provider's official host.
pub fn extract_custom_host(provider: &ProviderKind, base_url: &str) -> Option<String> {
    let host = normalize_host(base_url)?;
    let default_host = normalize_host(provider.default_base_url())?;
    if host == default_host {
        None
    } else {
        Some(host)
    }
}

/// Computes a stable cross-device canonical key for a repository:
/// - `<provider>:<normalized_repo>` for default hosts
/// - `<provider>@<custom_host>:<normalized_repo>` for self-hosted instances
pub fn canonical_repo_key(
    provider: &ProviderKind,
    base_url: &str,
    owner: &str,
    repo: &str,
) -> String {
    let normalized_repo = if *provider == ProviderKind::Modrinth {
        repo.trim().to_ascii_lowercase()
    } else {
        let norm_owner = owner.trim().trim_matches('/').to_ascii_lowercase();
        let norm_name = repo.trim().trim_matches('/').to_ascii_lowercase();
        format!("{norm_owner}/{norm_name}")
    };

    if let Some(custom_host) = extract_custom_host(provider, base_url) {
        format!("{provider}@{custom_host}:{normalized_repo}")
    } else {
        format!("{provider}:{normalized_repo}")
    }
}

pub fn canonical_key_for_repo(repo: &TrackedRepo) -> String {
    canonical_repo_key(&repo.provider, &repo.base_url, &repo.owner, &repo.repo)
}

/// Builds a canonical portable URL for a repository that round-trips through `parse_repo_input`.
pub fn build_repo_url(provider: &ProviderKind, base_url: &str, owner: &str, repo: &str) -> String {
    let base = base_url.trim().trim_end_matches('/');
    let owner_clean = owner.trim().trim_matches('/');
    let repo_clean = repo.trim().trim_matches('/');

    match provider {
        ProviderKind::CurseForge => {
            if owner_clean.eq_ignore_ascii_case("minecraft")
                && !repo_clean.is_empty()
                && repo_clean.chars().all(|c| c.is_ascii_digit())
            {
                format!("{base}/projects/{repo_clean}")
            } else {
                format!("{base}/minecraft/{owner_clean}/{repo_clean}")
            }
        }
        ProviderKind::GitHub
        | ProviderKind::Gitea
        | ProviderKind::GitLab
        | ProviderKind::Modrinth
        | ProviderKind::Hangar => format!("{base}/{owner_clean}/{repo_clean}"),
    }
}

fn form_url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        }
    }
    out
}

#[derive(Debug, Default, Deserialize)]
struct DeviceCodeRawResponse {
    #[serde(default)]
    device_code: Option<String>,
    #[serde(default)]
    user_code: Option<String>,
    #[serde(default)]
    verification_uri: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
    #[serde(default)]
    interval: Option<u64>,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
pub(crate) struct DeviceTokenRawResponse {
    #[serde(default)]
    pub(crate) access_token: Option<String>,
    #[serde(default)]
    pub(crate) interval: Option<u64>,
    #[serde(default)]
    pub(crate) error: Option<String>,
    #[serde(default)]
    pub(crate) error_description: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum DeviceTokenStep {
    Authorized(String),
    Pending(u64),
    SlowDown(u64),
    Expired,
    Denied,
    Error(String),
}

pub(crate) fn parse_device_token_response(
    body: DeviceTokenRawResponse,
    current_interval: u64,
) -> DeviceTokenStep {
    if let Some(token) = body
        .access_token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
    {
        return DeviceTokenStep::Authorized(token);
    }

    match body.error.as_deref().unwrap_or("") {
        "authorization_pending" => DeviceTokenStep::Pending(current_interval.max(5)),
        "slow_down" => {
            let next = body
                .interval
                .unwrap_or(current_interval.saturating_add(5))
                .max(current_interval.saturating_add(5));
            DeviceTokenStep::SlowDown(next)
        }
        "expired_token" => DeviceTokenStep::Expired,
        "access_denied" => DeviceTokenStep::Denied,
        other => {
            let detail = body
                .error_description
                .filter(|d| !d.trim().is_empty())
                .unwrap_or_else(|| {
                    if other.is_empty() {
                        "Respuesta OAuth sin token ni código de error.".to_string()
                    } else {
                        other.to_string()
                    }
                });
            DeviceTokenStep::Error(detail)
        }
    }
}

/// Requests a new GitHub OAuth Device Flow code (`scope=gist read:user`).
pub async fn start_device_login(client: &Client) -> Result<DeviceLoginStart, SyncError> {
    let body = format!(
        "client_id={}&scope={}",
        form_url_encode(GITHUB_SYNC_CLIENT_ID),
        form_url_encode("gist read:user")
    );

    let resp = client
        .post(GITHUB_DEVICE_CODE_URL)
        .header(ACCEPT, "application/json")
        .header(USER_AGENT, USER_AGENT_VALUE)
        .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| SyncError::Network(e.to_string()))?;

    let status = resp.status();
    if status == StatusCode::TOO_MANY_REQUESTS {
        return Err(SyncError::RateLimited);
    }

    let raw = resp
        .json::<DeviceCodeRawResponse>()
        .await
        .map_err(|e| SyncError::ApiError(format!("No se pudo leer la respuesta OAuth: {e}")))?;

    if let Some(err) = raw.error {
        let msg = raw
            .error_description
            .filter(|d| !d.trim().is_empty())
            .unwrap_or(err);
        return Err(SyncError::ApiError(msg));
    }

    if !status.is_success() {
        return Err(SyncError::ApiError(format!("HTTP {}", status.as_u16())));
    }

    let device_code = raw
        .device_code
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| SyncError::ApiError("Falta device_code en la respuesta.".to_string()))?;
    let user_code = raw
        .user_code
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| SyncError::ApiError("Falta user_code en la respuesta.".to_string()))?;
    let verification_uri = raw
        .verification_uri
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            SyncError::ApiError("Falta verification_uri en la respuesta.".to_string())
        })?;

    let expires_in = raw.expires_in.filter(|&v| v > 0).unwrap_or(900);
    let interval = raw.interval.filter(|&v| v > 0).unwrap_or(5);

    Ok(DeviceLoginStart {
        device_code,
        user_code,
        verification_uri,
        expires_in,
        interval,
    })
}

/// Performs a single resilient check against GitHub's OAuth token endpoint.
/// Uses a fresh HTTP client so suspended/aborted TCP sockets on Android are never reused.
/// Returns `(result, Some(access_token))` only when `status == Authorized`.
pub async fn check_device_login_once(
    device_code: &str,
    current_interval: u64,
) -> Result<(DeviceLoginCheckResult, Option<String>), SyncError> {
    let trimmed_code = device_code.trim();
    if trimmed_code.is_empty() {
        return Err(SyncError::InvalidInput(
            "device_code no puede estar vacío.".to_string(),
        ));
    }

    let safe_interval = current_interval.max(5);
    let form_body = format!(
        "client_id={}&device_code={}&grant_type={}",
        form_url_encode(GITHUB_SYNC_CLIENT_ID),
        form_url_encode(trimmed_code),
        form_url_encode("urn:ietf:params:oauth:grant-type:device_code")
    );

    let client = build_http_client();
    let resp = match client
        .post(GITHUB_ACCESS_TOKEN_URL)
        .header(ACCEPT, "application/json")
        .header(USER_AGENT, USER_AGENT_VALUE)
        .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(form_body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            eprintln!(
                "[sync] device login check transient network error: {e} (is_connect={}, is_timeout={}, is_request={})",
                e.is_connect(),
                e.is_timeout(),
                e.is_request()
            );
            return Ok((
                DeviceLoginCheckResult::Retry {
                    message: e.to_string(),
                },
                None,
            ));
        }
    };

    let status = resp.status();
    if status == StatusCode::TOO_MANY_REQUESTS {
        eprintln!("[sync] device login check received HTTP 429; slowing down");
        return Ok((
            DeviceLoginCheckResult::SlowDown {
                interval: safe_interval.saturating_add(5),
            },
            None,
        ));
    }
    if status.is_server_error() {
        eprintln!("[sync] device login check received server HTTP {}", status.as_u16());
        return Ok((
            DeviceLoginCheckResult::Retry {
                message: format!("HTTP {}", status.as_u16()),
            },
            None,
        ));
    }

    let body_text = match resp.text().await {
        Ok(text) => text,
        Err(e) => {
            eprintln!("[sync] device login check failed reading response body: {e}");
            return Ok((
                DeviceLoginCheckResult::Retry {
                    message: e.to_string(),
                },
                None,
            ));
        }
    };

    let raw = serde_json::from_str::<DeviceTokenRawResponse>(&body_text).map_err(|e| {
        let preview: String = body_text.chars().take(180).collect();
        eprintln!(
            "[sync] device login check invalid JSON (HTTP {}): {e} | body={preview}",
            status.as_u16()
        );
        SyncError::ApiError(format!(
            "No se pudo leer la respuesta de token OAuth (HTTP {}): {e}",
            status.as_u16()
        ))
    })?;

    match parse_device_token_response(raw, safe_interval) {
        DeviceTokenStep::Authorized(token) => {
            let mut last_err = None;
            for attempt in 0..3 {
                let user_client = if attempt == 0 {
                    client.clone()
                } else {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    build_http_client()
                };
                match fetch_github_user(&user_client, &token).await {
                    Ok(profile) => {
                        return Ok((
                            DeviceLoginCheckResult::Authorized { account: profile },
                            Some(token),
                        ));
                    }
                    Err(SyncError::Network(msg)) => {
                        eprintln!(
                            "[sync] fetch_github_user transient error (attempt {}/3): {msg}",
                            attempt + 1
                        );
                        last_err = Some(SyncError::Network(msg));
                    }
                    Err(err) => {
                        eprintln!("[sync] fetch_github_user failed: {err}");
                        return Err(err);
                    }
                }
            }
            Err(last_err
                .unwrap_or_else(|| SyncError::Network("Error al obtener perfil de GitHub.".into())))
        }
        DeviceTokenStep::Pending(next) => {
            Ok((DeviceLoginCheckResult::Pending { interval: next }, None))
        }
        DeviceTokenStep::SlowDown(next) => {
            Ok((DeviceLoginCheckResult::SlowDown { interval: next }, None))
        }
        DeviceTokenStep::Expired => Ok((DeviceLoginCheckResult::Expired, None)),
        DeviceTokenStep::Denied => Ok((DeviceLoginCheckResult::Denied, None)),
        DeviceTokenStep::Error(msg) => {
            eprintln!("[sync] device login OAuth error (HTTP {}): {msg}", status.as_u16());
            Err(SyncError::ApiError(msg))
        }
    }
}

/// Polls GitHub's token endpoint until the user approves, denies, cancels, or the code expires.
/// On success, fetches the authenticated user's profile and returns `(access_token, profile)`.
/// Retries transient network errors using a fresh HTTP client.
pub async fn poll_device_login(
    _client: &Client,
    device_code: &str,
    interval_secs: u64,
    cancel: &DevicePollCancellation,
) -> Result<(String, SyncAccountProfile), SyncError> {
    let trimmed_code = device_code.trim();
    if trimmed_code.is_empty() {
        return Err(SyncError::InvalidInput(
            "device_code no puede estar vacío.".to_string(),
        ));
    }

    let mut current_interval = interval_secs.max(5);
    let mut transient_failures: u32 = 0;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(MAX_DEVICE_POLL_SECS);

    loop {
        if cancel.is_cancelled() {
            return Err(SyncError::Cancelled);
        }

        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Err(SyncError::ExpiredToken);
        }

        let sleep_dur = Duration::from_secs(current_interval).min(deadline - now);
        tokio::select! {
            _ = tokio::time::sleep(sleep_dur) => {}
            _ = cancel.cancelled() => return Err(SyncError::Cancelled),
        }

        if cancel.is_cancelled() {
            return Err(SyncError::Cancelled);
        }

        match check_device_login_once(trimmed_code, current_interval).await? {
            (DeviceLoginCheckResult::Authorized { account }, Some(token)) => {
                return Ok((token, account));
            }
            (DeviceLoginCheckResult::Pending { interval }, _) => {
                transient_failures = 0;
                current_interval = interval;
            }
            (DeviceLoginCheckResult::SlowDown { interval }, _) => {
                transient_failures = 0;
                current_interval = interval;
            }
            (DeviceLoginCheckResult::Expired, _) => return Err(SyncError::ExpiredToken),
            (DeviceLoginCheckResult::Denied, _) => return Err(SyncError::AccessDenied),
            (DeviceLoginCheckResult::Retry { message }, _) => {
                transient_failures += 1;
                if transient_failures >= 5 {
                    return Err(SyncError::Network(message));
                }
            }
            (DeviceLoginCheckResult::Authorized { .. }, None) => {
                return Err(SyncError::ApiError(
                    "Token OAuth ausente tras autorización.".to_string(),
                ));
            }
        }
    }
}

#[derive(Debug, Deserialize)]
struct GitHubUserResponse {
    login: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    avatar_url: Option<String>,
}

async fn fetch_github_user(client: &Client, token: &str) -> Result<SyncAccountProfile, SyncError> {
    let url = format!("{GITHUB_API_BASE}/user");
    let resp = client
        .get(&url)
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
        .header(USER_AGENT, USER_AGENT_VALUE)
        .send()
        .await
        .map_err(|e| SyncError::Network(e.to_string()))?;

    let status = resp.status();
    if status == StatusCode::UNAUTHORIZED {
        return Err(SyncError::Unauthorized);
    }
    if is_rate_limited(status, resp.headers()) {
        return Err(SyncError::RateLimited);
    }
    if !status.is_success() {
        return Err(SyncError::ApiError(format!(
            "No se pudo obtener el perfil de GitHub (HTTP {})",
            status.as_u16()
        )));
    }

    let user = resp
        .json::<GitHubUserResponse>()
        .await
        .map_err(|e| SyncError::ApiError(format!("Perfil de GitHub inválido: {e}")))?;

    let login = user.login.trim().to_string();
    if login.is_empty() {
        return Err(SyncError::ApiError(
            "El perfil de GitHub no devolvió login.".to_string(),
        ));
    }

    Ok(SyncAccountProfile {
        login,
        name: user
            .name
            .map(|n| n.trim().to_string())
            .filter(|n| !n.is_empty()),
        avatar_url: user
            .avatar_url
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty()),
    })
}

fn is_rate_limited(status: StatusCode, headers: &reqwest::header::HeaderMap) -> bool {
    if status == StatusCode::TOO_MANY_REQUESTS {
        return true;
    }
    status == StatusCode::FORBIDDEN
        && headers
            .get("x-ratelimit-remaining")
            .and_then(|v| v.to_str().ok())
            == Some("0")
}

#[derive(Debug, Deserialize)]
struct GistSummary {
    id: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    public: bool,
    #[serde(default)]
    files: HashMap<String, GistFileEntry>,
}

#[derive(Debug, Deserialize)]
struct GistFileEntry {
    #[serde(default)]
    content: Option<String>,
    #[serde(default)]
    truncated: bool,
    #[serde(default)]
    raw_url: Option<String>,
}

#[derive(Debug, Serialize)]
struct GistFileUpload {
    content: String,
}

#[derive(Debug, Serialize)]
struct CreateGistRequest {
    description: &'static str,
    public: bool,
    files: HashMap<&'static str, GistFileUpload>,
}

#[derive(Debug, Serialize)]
struct UpdateGistRequest {
    description: &'static str,
    files: HashMap<&'static str, GistFileUpload>,
}

#[derive(Debug, Deserialize)]
struct GistMutationResponse {
    id: String,
}

async fn fetch_gist_detail(
    client: &Client,
    token: &str,
    gist_id: &str,
) -> Result<Option<GistSummary>, SyncError> {
    let url = format!("{GITHUB_API_BASE}/gists/{gist_id}");
    let resp = client
        .get(&url)
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
        .header(USER_AGENT, USER_AGENT_VALUE)
        .send()
        .await
        .map_err(|e| SyncError::Network(e.to_string()))?;

    let status = resp.status();
    if status == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if status == StatusCode::UNAUTHORIZED {
        return Err(SyncError::Unauthorized);
    }
    if is_rate_limited(status, resp.headers()) {
        return Err(SyncError::RateLimited);
    }
    if !status.is_success() {
        return Err(SyncError::ApiError(format!(
            "No se pudo leer el gist de sincronización (HTTP {})",
            status.as_u16()
        )));
    }

    let detail = resp
        .json::<GistSummary>()
        .await
        .map_err(|e| SyncError::ApiError(format!("Respuesta de gist inválida: {e}")))?;

    Ok(Some(detail))
}

async fn parse_gist_payload(
    client: &Client,
    gist: &GistSummary,
) -> Result<Option<PortableSyncPayload>, SyncError> {
    let Some(file) = gist.files.get(SYNC_GIST_FILENAME) else {
        return Ok(None);
    };

    let raw_content = if file.truncated {
        if let Some(raw_url) = file
            .raw_url
            .as_deref()
            .filter(|u| u.starts_with("https://"))
        {
            let resp = client
                .get(raw_url)
                .header(USER_AGENT, USER_AGENT_VALUE)
                .send()
                .await
                .map_err(|e| SyncError::Network(e.to_string()))?;
            if !resp.status().is_success() {
                return Err(SyncError::ApiError(format!(
                    "No se pudo descargar el contenido completo del gist (HTTP {})",
                    resp.status().as_u16()
                )));
            }
            resp.text()
                .await
                .map_err(|e| SyncError::Network(e.to_string()))?
        } else {
            file.content.clone().unwrap_or_default()
        }
    } else {
        file.content.clone().unwrap_or_default()
    };

    let trimmed = raw_content.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let payload: PortableSyncPayload = serde_json::from_str(trimmed).map_err(|e| {
        SyncError::ApiError(format!("El archivo {SYNC_GIST_FILENAME} es inválido: {e}"))
    })?;

    if payload.schema_version > SYNC_SCHEMA_VERSION {
        return Err(SyncError::UnsupportedSchema(payload.schema_version));
    }

    Ok(Some(payload))
}

async fn find_or_fetch_sync_gist(
    client: &Client,
    token: &str,
    cached_gist_id: Option<&str>,
) -> Result<Option<(String, Option<PortableSyncPayload>)>, SyncError> {
    if let Some(id) = cached_gist_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(detail) = fetch_gist_detail(client, token, id).await? {
            if !detail.public {
                let payload = parse_gist_payload(client, &detail).await?;
                return Ok(Some((detail.id, payload)));
            }
        }
    }

    for page in 1..=MAX_GIST_LIST_PAGES {
        let url = format!("{GITHUB_API_BASE}/gists?per_page=100&page={page}");
        let resp = client
            .get(&url)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .header(ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .send()
            .await
            .map_err(|e| SyncError::Network(e.to_string()))?;

        let status = resp.status();
        if status == StatusCode::UNAUTHORIZED {
            return Err(SyncError::Unauthorized);
        }
        if is_rate_limited(status, resp.headers()) {
            return Err(SyncError::RateLimited);
        }
        if !status.is_success() {
            return Err(SyncError::ApiError(format!(
                "No se pudieron listar los gists de GitHub (HTTP {})",
                status.as_u16()
            )));
        }

        let gists = resp
            .json::<Vec<GistSummary>>()
            .await
            .map_err(|e| SyncError::ApiError(format!("Lista de gists inválida: {e}")))?;

        let page_len = gists.len();
        if let Some(found) = gists.into_iter().find(|g| {
            !g.public
                && (g.files.contains_key(SYNC_GIST_FILENAME)
                    || g.description.as_deref() == Some(SYNC_GIST_DESCRIPTION))
        }) {
            if let Some(detail) = fetch_gist_detail(client, token, &found.id).await? {
                if !detail.public {
                    let payload = parse_gist_payload(client, &detail).await?;
                    return Ok(Some((detail.id, payload)));
                }
            }
        }

        if page_len < 100 {
            break;
        }
    }

    Ok(None)
}

async fn upload_sync_gist(
    client: &Client,
    token: &str,
    existing_gist_id: Option<&str>,
    payload: &PortableSyncPayload,
) -> Result<String, SyncError> {
    let content = serde_json::to_string_pretty(payload)
        .map_err(|e| SyncError::ApiError(format!("No se pudo serializar el sync payload: {e}")))?;

    let mut files = HashMap::new();
    files.insert(SYNC_GIST_FILENAME, GistFileUpload { content });

    let resp = if let Some(id) = existing_gist_id.map(str::trim).filter(|s| !s.is_empty()) {
        let url = format!("{GITHUB_API_BASE}/gists/{id}");
        let body = UpdateGistRequest {
            description: SYNC_GIST_DESCRIPTION,
            files,
        };
        client
            .patch(&url)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .header(ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .json(&body)
            .send()
            .await
            .map_err(|e| SyncError::Network(e.to_string()))?
    } else {
        let url = format!("{GITHUB_API_BASE}/gists");
        let body = CreateGistRequest {
            description: SYNC_GIST_DESCRIPTION,
            public: false,
            files,
        };
        client
            .post(&url)
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .header(ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .json(&body)
            .send()
            .await
            .map_err(|e| SyncError::Network(e.to_string()))?
    };

    let status = resp.status();
    if status == StatusCode::UNAUTHORIZED {
        return Err(SyncError::Unauthorized);
    }
    if is_rate_limited(status, resp.headers()) {
        return Err(SyncError::RateLimited);
    }
    if !status.is_success() {
        return Err(SyncError::ApiError(format!(
            "No se pudo guardar el gist privado de sincronización (HTTP {})",
            status.as_u16()
        )));
    }

    let created = resp
        .json::<GistMutationResponse>()
        .await
        .map_err(|e| SyncError::ApiError(format!("Respuesta al guardar gist inválida: {e}")))?;

    Ok(created.id)
}

fn parse_rfc3339(ts: Option<&str>) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(ts?.trim())
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

fn epoch() -> DateTime<Utc> {
    DateTime::<Utc>::from_timestamp(0, 0).expect("unix epoch is valid")
}

fn newer_tombstone(local: Option<&String>, remote: Option<&String>) -> Option<String> {
    match (local, remote) {
        (Some(l), Some(r)) => {
            let l_ts = parse_rfc3339(Some(l)).unwrap_or_else(epoch);
            let r_ts = parse_rfc3339(Some(r)).unwrap_or_else(epoch);
            if r_ts > l_ts {
                Some(r.clone())
            } else {
                Some(l.clone())
            }
        }
        (Some(l), None) => Some(l.clone()),
        (None, Some(r)) => Some(r.clone()),
        (None, None) => None,
    }
}

fn normalized_remote_key(remote: &PortableSyncRepo) -> String {
    if let Ok(parsed) = parse_repo_input(
        &remote.url,
        Some(&remote.provider.to_string()),
        remote.custom_host.as_deref(),
    ) {
        return canonical_repo_key(
            &parsed.provider,
            &parsed.base_url,
            &parsed.owner,
            &parsed.repo,
        );
    }
    remote.canonical_key.trim().to_ascii_lowercase()
}

fn repo_to_portable(
    repo: &TrackedRepo,
    order: usize,
    fallback_updated_at: &str,
) -> PortableSyncRepo {
    let custom_host = extract_custom_host(&repo.provider, &repo.base_url);
    PortableSyncRepo {
        canonical_key: canonical_key_for_repo(repo),
        provider: repo.provider.clone(),
        url: build_repo_url(&repo.provider, &repo.base_url, &repo.owner, &repo.repo),
        custom_host,
        alias: repo.alias.clone(),
        order,
        preferred_loader: repo.preferred_loader.clone(),
        preferred_game_version: repo.preferred_game_version.clone(),
        include_prereleases: repo.include_prereleases,
        project_type: repo.project_type.clone(),
        updated_at: repo
            .updated_at
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| fallback_updated_at.to_string()),
    }
}

/// Performs a safe, timestamp-driven two-way merge between local tracked repositories
/// (plus tombstones) and a remote `portdock_sync.json` payload.
///
/// Device-specific fields on existing local repositories are always preserved.
pub fn merge_sync_state(
    local_repos: Vec<TrackedRepo>,
    local_deleted: HashMap<String, String>,
    remote_payload: Option<PortableSyncPayload>,
    now: DateTime<Utc>,
) -> MergeOutcome {
    let now_str = now.to_rfc3339();

    let mut local_map: HashMap<String, (usize, TrackedRepo)> = HashMap::new();
    for (idx, repo) in local_repos.into_iter().enumerate() {
        let key = canonical_key_for_repo(&repo);
        local_map.entry(key).or_insert((idx, repo));
    }

    let mut remote_map: HashMap<String, PortableSyncRepo> = HashMap::new();
    let mut remote_deleted: HashMap<String, String> = HashMap::new();
    if let Some(payload) = remote_payload {
        for repo in payload.repositories {
            let key = normalized_remote_key(&repo);
            match remote_map.get(&key) {
                Some(existing) => {
                    let existing_ts =
                        parse_rfc3339(Some(&existing.updated_at)).unwrap_or_else(epoch);
                    let candidate_ts = parse_rfc3339(Some(&repo.updated_at)).unwrap_or_else(epoch);
                    if candidate_ts > existing_ts {
                        remote_map.insert(key, repo);
                    }
                }
                None => {
                    remote_map.insert(key, repo);
                }
            }
        }
        for (k, v) in payload.deleted_repos {
            let norm_key = k.trim().to_ascii_lowercase();
            let chosen = newer_tombstone(remote_deleted.get(&norm_key), Some(&v));
            if let Some(ts) = chosen {
                remote_deleted.insert(norm_key, ts);
            }
        }
    }

    let mut norm_local_deleted: HashMap<String, String> = HashMap::new();
    for (k, v) in local_deleted {
        let norm_key = k.trim().to_ascii_lowercase();
        let chosen = newer_tombstone(norm_local_deleted.get(&norm_key), Some(&v));
        if let Some(ts) = chosen {
            norm_local_deleted.insert(norm_key, ts);
        }
    }

    let mut all_keys = BTreeSet::new();
    all_keys.extend(local_map.keys().cloned());
    all_keys.extend(remote_map.keys().cloned());
    all_keys.extend(norm_local_deleted.keys().cloned());
    all_keys.extend(remote_deleted.keys().cloned());

    let mut survivors: Vec<(usize, Reverse<DateTime<Utc>>, String, TrackedRepo)> = Vec::new();
    let mut merged_deleted: HashMap<String, String> = HashMap::new();
    let mut added_local = 0usize;
    let mut updated_local = 0usize;
    let mut removed_local = 0usize;

    for key in all_keys {
        let local_entry = local_map.remove(&key);
        let remote_entry = remote_map.remove(&key);
        let latest_deleted =
            newer_tombstone(norm_local_deleted.get(&key), remote_deleted.get(&key));
        let deleted_ts = parse_rfc3339(latest_deleted.as_deref());

        match (local_entry, remote_entry) {
            (Some((local_idx, mut local_repo)), Some(remote_repo)) => {
                let local_ts =
                    parse_rfc3339(local_repo.updated_at.as_deref()).unwrap_or_else(epoch);
                let remote_ts = parse_rfc3339(Some(&remote_repo.updated_at)).unwrap_or_else(epoch);
                let live_ts = local_ts.max(remote_ts);

                if deleted_ts.is_some_and(|d| d > live_ts) {
                    if let Some(d_str) = latest_deleted {
                        merged_deleted.insert(key, d_str);
                    }
                    removed_local += 1;
                    continue;
                }

                if remote_ts > local_ts {
                    let mut changed = false;
                    if local_repo.alias != remote_repo.alias {
                        local_repo.alias = remote_repo.alias;
                        changed = true;
                    }
                    let filters_changed = local_repo.preferred_loader
                        != remote_repo.preferred_loader
                        || local_repo.preferred_game_version != remote_repo.preferred_game_version
                        || local_repo.include_prereleases != remote_repo.include_prereleases;
                    if filters_changed {
                        local_repo.preferred_loader = remote_repo.preferred_loader;
                        local_repo.preferred_game_version = remote_repo.preferred_game_version;
                        local_repo.include_prereleases = remote_repo.include_prereleases;
                        if !local_repo.cached_releases.is_empty() {
                            local_repo.latest_version = find_latest_compatible_version(
                                &local_repo.cached_releases,
                                local_repo.preferred_loader.as_deref(),
                                local_repo.preferred_game_version.as_deref(),
                                local_repo.include_prereleases,
                            );
                            local_repo.has_update = compute_has_update(
                                local_repo.installed_version.as_deref(),
                                local_repo.latest_version.as_deref(),
                            );
                        }
                        changed = true;
                    }
                    if remote_repo.project_type.is_some()
                        && local_repo.project_type != remote_repo.project_type
                    {
                        local_repo.project_type = remote_repo.project_type;
                        changed = true;
                    }
                    if local_idx != remote_repo.order {
                        changed = true;
                    }
                    local_repo.updated_at = Some(remote_repo.updated_at);
                    if changed {
                        updated_local += 1;
                    }
                    survivors.push((remote_repo.order, Reverse(remote_ts), key, local_repo));
                } else {
                    if local_repo
                        .updated_at
                        .as_deref()
                        .is_none_or(|s| s.trim().is_empty())
                    {
                        local_repo.updated_at = Some(now_str.clone());
                    }
                    survivors.push((local_idx, Reverse(local_ts), key, local_repo));
                }
            }
            (Some((local_idx, mut local_repo)), None) => {
                let local_ts =
                    parse_rfc3339(local_repo.updated_at.as_deref()).unwrap_or_else(epoch);
                if deleted_ts.is_some_and(|d| d > local_ts) {
                    if let Some(d_str) = latest_deleted {
                        merged_deleted.insert(key, d_str);
                    }
                    removed_local += 1;
                    continue;
                }
                if local_repo
                    .updated_at
                    .as_deref()
                    .is_none_or(|s| s.trim().is_empty())
                {
                    local_repo.updated_at = Some(now_str.clone());
                }
                survivors.push((local_idx, Reverse(local_ts), key, local_repo));
            }
            (None, Some(remote_repo)) => {
                let remote_ts = parse_rfc3339(Some(&remote_repo.updated_at)).unwrap_or_else(epoch);
                if deleted_ts.is_some_and(|d| d > remote_ts) {
                    if let Some(d_str) = latest_deleted {
                        merged_deleted.insert(key, d_str);
                    }
                    continue;
                }

                match parse_repo_input(
                    &remote_repo.url,
                    Some(&remote_repo.provider.to_string()),
                    remote_repo.custom_host.as_deref(),
                ) {
                    Ok(parsed) => {
                        let new_repo = TrackedRepo {
                            id: Uuid::new_v4().to_string(),
                            alias: if remote_repo.alias.trim().is_empty() {
                                parsed.repo.clone()
                            } else {
                                remote_repo.alias
                            },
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
                            preferred_loader: remote_repo.preferred_loader,
                            preferred_game_version: remote_repo.preferred_game_version,
                            include_prereleases: remote_repo.include_prereleases,
                            installed_file_name: None,
                            project_type: remote_repo.project_type,
                            updated_at: Some(remote_repo.updated_at),
                        };
                        added_local += 1;
                        survivors.push((remote_repo.order, Reverse(remote_ts), key, new_repo));
                    }
                    Err(err) => {
                        eprintln!(
                            "[portdock] skipping invalid remote sync repo '{key}' ({}): {err}",
                            remote_repo.url
                        );
                    }
                }
            }
            (None, None) => {
                if let Some(d_str) = latest_deleted {
                    merged_deleted.insert(key, d_str);
                }
            }
        }
    }

    survivors.sort_by(|a, b| (a.0, a.1, &a.2).cmp(&(b.0, b.1, &b.2)));

    let repositories: Vec<TrackedRepo> = survivors.into_iter().map(|entry| entry.3).collect();
    let portable_repos: Vec<PortableSyncRepo> = repositories
        .iter()
        .enumerate()
        .map(|(order, repo)| repo_to_portable(repo, order, &now_str))
        .collect();

    let outgoing_payload = PortableSyncPayload {
        schema_version: SYNC_SCHEMA_VERSION,
        updated_at: now_str,
        repositories: portable_repos,
        deleted_repos: merged_deleted.clone(),
    };

    MergeOutcome {
        repositories,
        deleted_repos: merged_deleted,
        outgoing_payload,
        added_local,
        updated_local,
        removed_local,
    }
}

/// Executes a serialized two-way sync against the user's private GitHub Gist.
pub async fn sync_now_internal(
    app: &AppHandle,
    state: &AppState,
) -> Result<SyncNowResult, SyncError> {
    let _guard = state.sync_lock.lock().await;

    let (token, cached_gist_id) = {
        let store = state
            .store
            .lock()
            .map_err(|_| SyncError::ApiError("Estado interno bloqueado".to_string()))?;
        let token = store
            .sync
            .access_token
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(ToOwned::to_owned)
            .ok_or(SyncError::NotConnected)?;
        (token, store.sync.gist_id.clone())
    };

    let client = build_http_client();
    let found = find_or_fetch_sync_gist(&client, &token, cached_gist_id.as_deref()).await?;
    let (existing_gist_id, remote_payload) = match found {
        Some((id, payload)) => (Some(id), payload),
        None => (None, None),
    };

    let (local_repos, local_deleted) = {
        let store = state
            .store
            .lock()
            .map_err(|_| SyncError::ApiError("Estado interno bloqueado".to_string()))?;
        (store.repositories.clone(), store.deleted_repos.clone())
    };

    let now = Utc::now();
    let outcome = merge_sync_state(local_repos, local_deleted, remote_payload, now);
    let final_gist_id = upload_sync_gist(
        &client,
        &token,
        existing_gist_id.as_deref(),
        &outcome.outgoing_payload,
    )
    .await?;

    let last_synced_at = outcome.outgoing_payload.updated_at.clone();
    let total_repositories = outcome.repositories.len();
    let uploaded_repositories = outcome.outgoing_payload.repositories.len();
    let local_changed = outcome.added_local + outcome.updated_local + outcome.removed_local > 0;

    {
        let mut store = state
            .store
            .lock()
            .map_err(|_| SyncError::ApiError("Estado interno bloqueado".to_string()))?;
        if !store.sync.is_connected() {
            return Err(SyncError::Cancelled);
        }
        store.repositories = outcome.repositories;
        store.deleted_repos = outcome.deleted_repos;
        store.sync.gist_id = Some(final_gist_id.clone());
        store.sync.last_synced_at = Some(last_synced_at.clone());
        state.storage.save(&store).map_err(SyncError::ApiError)?;
    }

    if local_changed {
        let _ = app.emit(EVENT_REPOS_REFRESHED, ());
    }

    Ok(SyncNowResult {
        gist_id: final_gist_id,
        last_synced_at,
        total_repositories,
        added_local: outcome.added_local,
        updated_local: outcome.updated_local,
        removed_local: outcome.removed_local,
        uploaded_repositories,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::ReleaseInfo;

    fn sample_repo(
        id: &str,
        provider: ProviderKind,
        base_url: &str,
        owner: &str,
        repo: &str,
        alias: &str,
        updated_at: Option<&str>,
    ) -> TrackedRepo {
        TrackedRepo {
            id: id.to_string(),
            alias: alias.to_string(),
            provider,
            base_url: base_url.to_string(),
            owner: owner.to_string(),
            repo: repo.to_string(),
            etag: Some("W/\"etag-1\"".to_string()),
            installed_version: Some("v1.0.0".to_string()),
            latest_version: Some("v1.1.0".to_string()),
            has_update: true,
            last_checked_at: Some("2027-01-01T00:00:00Z".to_string()),
            cached_releases: Vec::new(),
            cached_readme: None,
            readme_etag: Some("W/\"readme\"".to_string()),
            readme_missing: false,
            readme_fetched_at: None,
            install_path: Some("C:\\Games\\LocalOnly".to_string()),
            custom_install_dir: Some("D:\\CustomDir".to_string()),
            executable_path: Some("C:\\Games\\LocalOnly\\app.exe".to_string()),
            preferred_loader: None,
            preferred_game_version: None,
            include_prereleases: false,
            installed_file_name: Some("mod-1.0.0.jar".to_string()),
            project_type: None,
            updated_at: updated_at.map(ToOwned::to_owned),
        }
    }

    fn ts(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s)
            .expect("valid rfc3339")
            .with_timezone(&Utc)
    }

    #[test]
    fn canonical_keys_normalize_providers_and_custom_hosts() {
        assert_eq!(
            canonical_repo_key(&ProviderKind::GitHub, "https://github.com", "Owner", "Repo"),
            "github:owner/repo"
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::Modrinth,
                "https://modrinth.com",
                "mod",
                "Sodium"
            ),
            canonical_repo_key(
                &ProviderKind::Modrinth,
                "https://modrinth.com",
                "project",
                "sodium"
            )
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::Gitea,
                "https://codeberg.org",
                "Forgejo",
                "Forgejo"
            ),
            "gitea:forgejo/forgejo"
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::Gitea,
                "https://git.selfhosted.example/",
                "Team",
                "App"
            ),
            "gitea@git.selfhosted.example:team/app"
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::GitLab,
                "https://gitlab.corp.local",
                "Group/Sub",
                "Tool"
            ),
            "gitlab@gitlab.corp.local:group/sub/tool"
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::Hangar,
                "https://hangar.papermc.io",
                "PaperMC",
                "Geyser"
            ),
            "hangar:papermc/geyser"
        );
        assert_eq!(
            canonical_repo_key(
                &ProviderKind::CurseForge,
                "https://www.curseforge.com",
                "mc-mods",
                "JEI"
            ),
            "curseforge:mc-mods/jei"
        );
    }

    #[test]
    fn build_repo_url_round_trips_through_parse_repo_input() {
        let cases = [
            (
                ProviderKind::GitHub,
                "https://github.com",
                "tauri-apps",
                "tauri",
            ),
            (
                ProviderKind::Gitea,
                "https://codeberg.org",
                "forgejo",
                "forgejo",
            ),
            (
                ProviderKind::Gitea,
                "https://git.example.org",
                "team",
                "my-app",
            ),
            (
                ProviderKind::GitLab,
                "https://gitlab.com",
                "org/sub",
                "project",
            ),
            (
                ProviderKind::GitLab,
                "https://gitlab.example.org",
                "grp/sub",
                "tool",
            ),
            (
                ProviderKind::Modrinth,
                "https://modrinth.com",
                "mod",
                "sodium",
            ),
            (
                ProviderKind::Hangar,
                "https://hangar.papermc.io",
                "PaperMC",
                "Geyser",
            ),
            (
                ProviderKind::CurseForge,
                "https://www.curseforge.com",
                "mc-mods",
                "jei",
            ),
            (
                ProviderKind::CurseForge,
                "https://www.curseforge.com",
                "minecraft",
                "238222",
            ),
        ];

        for (provider, base_url, owner, repo) in cases {
            let custom_host = extract_custom_host(&provider, base_url);
            let url = build_repo_url(&provider, base_url, owner, repo);
            let parsed =
                parse_repo_input(&url, Some(&provider.to_string()), custom_host.as_deref())
                    .unwrap_or_else(|e| panic!("failed to round-trip {url}: {e}"));
            assert_eq!(parsed.provider, provider);
            assert_eq!(parsed.base_url, base_url);
            assert_eq!(parsed.owner, owner);
            assert_eq!(parsed.repo, repo);
        }
    }

    #[test]
    fn portable_payload_strictly_excludes_device_and_secret_fields() {
        let mut repo = sample_repo(
            "local-id-1",
            ProviderKind::GitHub,
            "https://github.com",
            "owner",
            "repo",
            "My App",
            Some("2027-01-01T10:00:00Z"),
        );
        repo.install_path = Some("C:\\CANARY_INSTALL_PATH".to_string());
        repo.custom_install_dir = Some("D:\\CANARY_CUSTOM_DIR".to_string());
        repo.installed_version = Some("CANARY_VERSION_999".to_string());
        repo.executable_path = Some("C:\\CANARY_EXECUTABLE.exe".to_string());
        repo.installed_file_name = Some("CANARY_FILE.jar".to_string());

        let outcome =
            merge_sync_state(vec![repo], HashMap::new(), None, ts("2027-01-01T12:00:00Z"));
        let json = serde_json::to_string(&outcome.outgoing_payload).expect("serialize payload");

        for forbidden in [
            "downloadDir",
            "baseInstallDir",
            "customInstallDir",
            "minecraftModsDir",
            "minecraftModpacksDir",
            "installPath",
            "installedVersion",
            "installedFileName",
            "executablePath",
            "providerTokens",
            "customHostTokens",
            "virusTotalApiKey",
            "virustotalApiKey",
            "vtCache",
            "accessToken",
            "cachedReleases",
            "cachedReadme",
            "CANARY_INSTALL_PATH",
            "CANARY_CUSTOM_DIR",
            "CANARY_VERSION_999",
            "CANARY_EXECUTABLE",
            "CANARY_FILE",
        ] {
            assert!(
                !json.contains(forbidden),
                "forbidden field/value '{forbidden}' leaked into sync payload: {json}"
            );
        }
    }

    #[test]
    fn parses_all_device_token_flow_responses() {
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    error: Some("authorization_pending".to_string()),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::Pending(5)
        );
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    error: Some("slow_down".to_string()),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::SlowDown(10)
        );
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    error: Some("slow_down".to_string()),
                    interval: Some(15),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::SlowDown(15)
        );
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    error: Some("expired_token".to_string()),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::Expired
        );
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    error: Some("access_denied".to_string()),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::Denied
        );
        assert_eq!(
            parse_device_token_response(
                DeviceTokenRawResponse {
                    access_token: Some("  gho_abc123  ".to_string()),
                    ..Default::default()
                },
                5
            ),
            DeviceTokenStep::Authorized("gho_abc123".to_string())
        );
    }

    #[test]
    fn merge_adds_remote_repo_and_preserves_local_device_fields_on_update() {
        let mut existing = sample_repo(
            "local-1",
            ProviderKind::Modrinth,
            "https://modrinth.com",
            "mod",
            "sodium",
            "Old Sodium",
            Some("2027-01-01T10:00:00Z"),
        );
        existing.preferred_loader = Some("fabric".to_string());
        existing.cached_releases = vec![
            ReleaseInfo {
                id: "1".to_string(),
                tag_name: "mc1.21.4-neoforge".to_string(),
                name: "NeoForge".to_string(),
                body: None,
                html_url: "https://modrinth.com".to_string(),
                published_at: None,
                prerelease: false,
                draft: false,
                assets: Vec::new(),
                game_versions: vec!["1.21.4".to_string()],
                loaders: vec!["neoforge".to_string()],
                channel: Some("release".to_string()),
            },
            ReleaseInfo {
                id: "2".to_string(),
                tag_name: "mc1.21.4-fabric".to_string(),
                name: "Fabric".to_string(),
                body: None,
                html_url: "https://modrinth.com".to_string(),
                published_at: None,
                prerelease: false,
                draft: false,
                assets: Vec::new(),
                game_versions: vec!["1.21.4".to_string()],
                loaders: vec!["fabric".to_string()],
                channel: Some("release".to_string()),
            },
        ];

        let remote = PortableSyncPayload {
            schema_version: SYNC_SCHEMA_VERSION,
            updated_at: "2027-01-01T11:00:00Z".to_string(),
            repositories: vec![
                PortableSyncRepo {
                    canonical_key: "github:rust-lang/rust".to_string(),
                    provider: ProviderKind::GitHub,
                    url: "https://github.com/rust-lang/rust".to_string(),
                    custom_host: None,
                    alias: "Rust".to_string(),
                    order: 0,
                    preferred_loader: None,
                    preferred_game_version: None,
                    include_prereleases: false,
                    project_type: None,
                    updated_at: "2027-01-01T11:00:00Z".to_string(),
                },
                PortableSyncRepo {
                    canonical_key: "modrinth:sodium".to_string(),
                    provider: ProviderKind::Modrinth,
                    url: "https://modrinth.com/mod/sodium".to_string(),
                    custom_host: None,
                    alias: "Sodium Renamed".to_string(),
                    order: 1,
                    preferred_loader: Some("neoforge".to_string()),
                    preferred_game_version: Some("1.21.4".to_string()),
                    include_prereleases: false,
                    project_type: Some("mod".to_string()),
                    updated_at: "2027-01-01T11:00:00Z".to_string(),
                },
            ],
            deleted_repos: HashMap::new(),
        };

        let outcome = merge_sync_state(
            vec![existing],
            HashMap::new(),
            Some(remote),
            ts("2027-01-01T12:00:00Z"),
        );

        assert_eq!(outcome.added_local, 1);
        assert_eq!(outcome.updated_local, 1);
        assert_eq!(outcome.removed_local, 0);
        assert_eq!(outcome.repositories.len(), 2);

        // Order updated from remote.
        assert_eq!(outcome.repositories[0].repo, "rust");
        assert_eq!(outcome.repositories[0].install_path, None);
        assert_eq!(outcome.repositories[0].installed_version, None);

        let sodium = &outcome.repositories[1];
        assert_eq!(sodium.id, "local-1");
        assert_eq!(sodium.alias, "Sodium Renamed");
        assert_eq!(sodium.preferred_loader.as_deref(), Some("neoforge"));
        assert_eq!(sodium.latest_version.as_deref(), Some("mc1.21.4-neoforge"));
        // All device-local fields preserved.
        assert_eq!(sodium.install_path.as_deref(), Some("C:\\Games\\LocalOnly"));
        assert_eq!(sodium.custom_install_dir.as_deref(), Some("D:\\CustomDir"));
        assert_eq!(sodium.installed_version.as_deref(), Some("v1.0.0"));
        assert_eq!(
            sodium.executable_path.as_deref(),
            Some("C:\\Games\\LocalOnly\\app.exe")
        );
        assert_eq!(sodium.installed_file_name.as_deref(), Some("mod-1.0.0.jar"));
    }

    #[test]
    fn merge_honors_newer_local_edit_and_tombstone_deletions() {
        let local_keep = sample_repo(
            "id-keep",
            ProviderKind::GitHub,
            "https://github.com",
            "owner",
            "keep",
            "Local Newer Alias",
            Some("2027-01-01T12:00:00Z"),
        );
        let local_delete_by_remote = sample_repo(
            "id-del-remote",
            ProviderKind::GitHub,
            "https://github.com",
            "owner",
            "gone-on-phone",
            "Gone On Phone",
            Some("2027-01-01T09:00:00Z"),
        );
        let mut local_deleted = HashMap::new();
        local_deleted.insert(
            "github:owner/gone-on-pc".to_string(),
            "2027-01-01T11:30:00Z".to_string(),
        );

        let remote = PortableSyncPayload {
            schema_version: SYNC_SCHEMA_VERSION,
            updated_at: "2027-01-01T11:00:00Z".to_string(),
            repositories: vec![
                PortableSyncRepo {
                    canonical_key: "github:owner/keep".to_string(),
                    provider: ProviderKind::GitHub,
                    url: "https://github.com/owner/keep".to_string(),
                    custom_host: None,
                    alias: "Older Remote Alias".to_string(),
                    order: 0,
                    preferred_loader: None,
                    preferred_game_version: None,
                    include_prereleases: false,
                    project_type: None,
                    updated_at: "2027-01-01T10:00:00Z".to_string(),
                },
                PortableSyncRepo {
                    canonical_key: "github:owner/gone-on-pc".to_string(),
                    provider: ProviderKind::GitHub,
                    url: "https://github.com/owner/gone-on-pc".to_string(),
                    custom_host: None,
                    alias: "Should Stay Deleted".to_string(),
                    order: 1,
                    preferred_loader: None,
                    preferred_game_version: None,
                    include_prereleases: false,
                    project_type: None,
                    updated_at: "2027-01-01T10:00:00Z".to_string(),
                },
            ],
            deleted_repos: HashMap::from([(
                "github:owner/gone-on-phone".to_string(),
                "2027-01-01T11:00:00Z".to_string(),
            )]),
        };

        let outcome = merge_sync_state(
            vec![local_keep, local_delete_by_remote],
            local_deleted,
            Some(remote),
            ts("2027-01-01T12:05:00Z"),
        );

        assert_eq!(outcome.repositories.len(), 1);
        assert_eq!(outcome.repositories[0].alias, "Local Newer Alias");
        assert_eq!(outcome.removed_local, 1);
        assert!(outcome
            .deleted_repos
            .contains_key("github:owner/gone-on-phone"));
        assert!(outcome
            .deleted_repos
            .contains_key("github:owner/gone-on-pc"));
    }

    #[test]
    fn merge_resurrects_repo_readded_after_tombstone() {
        let readded = sample_repo(
            "id-readded",
            ProviderKind::GitHub,
            "https://github.com",
            "owner",
            "comeback",
            "Comeback",
            Some("2027-01-01T13:00:00Z"),
        );
        let remote = PortableSyncPayload {
            schema_version: SYNC_SCHEMA_VERSION,
            updated_at: "2027-01-01T12:00:00Z".to_string(),
            repositories: Vec::new(),
            deleted_repos: HashMap::from([(
                "github:owner/comeback".to_string(),
                "2027-01-01T11:00:00Z".to_string(),
            )]),
        };

        let outcome = merge_sync_state(
            vec![readded],
            HashMap::new(),
            Some(remote),
            ts("2027-01-01T13:05:00Z"),
        );

        assert_eq!(outcome.repositories.len(), 1);
        assert_eq!(outcome.repositories[0].repo, "comeback");
        assert!(!outcome.deleted_repos.contains_key("github:owner/comeback"));
    }
}
