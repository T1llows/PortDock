use chrono::Utc;
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;
use thiserror::Error;

const VT_API_BASE: &str = "https://www.virustotal.com/api/v3";
const VT_CACHE_FILE_NAME: &str = "virustotal_cache.json";
const VT_CACHE_TTL_SECS: i64 = 24 * 60 * 60;
const VT_POLL_ATTEMPTS: usize = 4;
const VT_POLL_INTERVAL_MS: u64 = 4500;
const USER_AGENT_VALUE: &str = concat!("PortDock/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VirusTotalScanStatus {
    Clean,
    Suspicious,
    Malicious,
    Pending,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VirusTotalScanMode {
    FileHash,
    Url,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VirusTotalScanResult {
    pub status: VirusTotalScanStatus,
    pub scan_mode: VirusTotalScanMode,
    pub malicious: u32,
    pub suspicious: u32,
    pub harmless: u32,
    pub undetected: u32,
    pub total_engines: u32,
    pub permalink: String,
    pub cached: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_analysis_date: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Error)]
#[serde(tag = "code", content = "message")]
pub enum VirusTotalError {
    #[error("{0}")]
    MissingApiKey(String),

    #[error("{0}")]
    InvalidApiKey(String),

    #[error("{0}")]
    RateLimited(String),

    #[error("{0}")]
    InvalidInput(String),

    #[error("{0}")]
    Network(String),

    #[error("{0}")]
    ApiError(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedVtEntry {
    result: VirusTotalScanResult,
    stored_at: i64,
}

/// Local 24-hour VirusTotal result cache backed by memory and `<app_data_dir>/virustotal_cache.json`.
pub struct VirusTotalCache {
    data_dir: PathBuf,
    file_path: PathBuf,
    entries: HashMap<String, CachedVtEntry>,
}

impl VirusTotalCache {
    pub fn load(data_dir: &Path) -> Self {
        let file_path = data_dir.join(VT_CACHE_FILE_NAME);
        let now = Utc::now().timestamp();
        let entries = fs::read_to_string(&file_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<HashMap<String, CachedVtEntry>>(&raw).ok())
            .map(|map| {
                map.into_iter()
                    .filter(|(_, entry)| now - entry.stored_at < VT_CACHE_TTL_SECS)
                    .collect()
            })
            .unwrap_or_default();

        Self {
            data_dir: data_dir.to_path_buf(),
            file_path,
            entries,
        }
    }

    pub fn get(&self, download_url: &str, sha256: Option<&str>) -> Option<VirusTotalScanResult> {
        self.get_at(download_url, sha256, Utc::now().timestamp())
    }

    fn get_at(
        &self,
        download_url: &str,
        sha256: Option<&str>,
        now: i64,
    ) -> Option<VirusTotalScanResult> {
        if let Some(hash) = sha256 {
            let key = sha256_cache_key(hash);
            if let Some(entry) = self.entries.get(&key) {
                if now - entry.stored_at < VT_CACHE_TTL_SECS {
                    let mut result = entry.result.clone();
                    result.cached = true;
                    return Some(result);
                }
            }
        }

        let url_key = url_cache_key(download_url);
        if let Some(entry) = self.entries.get(&url_key) {
            if now - entry.stored_at < VT_CACHE_TTL_SECS {
                let mut result = entry.result.clone();
                result.cached = true;
                return Some(result);
            }
        }

        None
    }

    pub fn insert_and_save(
        &mut self,
        download_url: &str,
        sha256: Option<&str>,
        result: &VirusTotalScanResult,
    ) -> Result<(), String> {
        if result.status == VirusTotalScanStatus::Pending {
            return Ok(());
        }

        let now = Utc::now().timestamp();
        self.insert_at(download_url, sha256, result, now);
        self.save()
    }

    fn insert_at(
        &mut self,
        download_url: &str,
        sha256: Option<&str>,
        result: &VirusTotalScanResult,
        now: i64,
    ) {
        if result.status == VirusTotalScanStatus::Pending {
            return;
        }

        self.entries
            .retain(|_, entry| now - entry.stored_at < VT_CACHE_TTL_SECS);

        let mut stored = result.clone();
        stored.cached = false;

        let key = match result.scan_mode {
            VirusTotalScanMode::FileHash => sha256
                .map(sha256_cache_key)
                .unwrap_or_else(|| url_cache_key(download_url)),
            VirusTotalScanMode::Url => url_cache_key(download_url),
        };

        self.entries.insert(
            key,
            CachedVtEntry {
                result: stored,
                stored_at: now,
            },
        );
    }

    fn save(&self) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir)
            .map_err(|e| format!("No se pudo crear {}: {e}", self.data_dir.display()))?;

        let serialized = serde_json::to_string_pretty(&self.entries)
            .map_err(|e| format!("No se pudo serializar la caché de VirusTotal: {e}"))?;

        let tmp_path = self.data_dir.join(format!("{VT_CACHE_FILE_NAME}.tmp"));
        fs::write(&tmp_path, serialized)
            .map_err(|e| format!("No se pudo escribir {}: {e}", tmp_path.display()))?;

        fs::rename(&tmp_path, &self.file_path)
            .map_err(|e| format!("No se pudo guardar {}: {e}", self.file_path.display()))
    }

    pub fn clear(&mut self) -> Result<usize, String> {
        let count = self.entries.len();
        self.entries.clear();
        if self.file_path.exists() {
            fs::remove_file(&self.file_path)
                .map_err(|e| format!("No se pudo eliminar {}: {e}", self.file_path.display()))?;
        }
        Ok(count)
    }
}

fn sha256_cache_key(hash: &str) -> String {
    format!("sha256:{hash}")
}

fn url_cache_key(url: &str) -> String {
    format!("url:{url}")
}

pub fn validate_download_url(url: &str) -> Result<String, VirusTotalError> {
    let trimmed = url.trim();
    if trimmed.is_empty()
        || (!trimmed.starts_with("https://") && !trimmed.starts_with("http://"))
        || trimmed.chars().any(char::is_control)
    {
        return Err(VirusTotalError::InvalidInput(
            "La URL del archivo no es válida para analizar en VirusTotal.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

/// Normalizes an optional SHA-256 string (accepting an optional `sha256:` prefix) into lowercase hex.
pub fn normalize_sha256(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }

    let without_prefix = if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("sha256:") {
        &trimmed[7..]
    } else {
        trimmed
    }
    .trim();

    if without_prefix.len() == 64 && without_prefix.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(without_prefix.to_ascii_lowercase())
    } else {
        None
    }
}

/// Encodes bytes using RFC 4648 URL-safe Base64 without `=` padding (VirusTotal `url_id` format).
pub fn encode_base64url_nopad(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));

    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        out.push(TABLE[(n & 0x3F) as usize] as char);
        i += 3;
    }

    match input.len() - i {
        1 => {
            let n = (input[i] as u32) << 16;
            out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        }
        2 => {
            let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
            out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
            out.push(TABLE[((n >> 6) & 0x3F) as usize] as char);
        }
        _ => {}
    }

    out
}

/// Encodes a string for `application/x-www-form-urlencoded` payloads.
pub fn form_url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'*') {
            out.push(byte as char);
        } else if byte == b' ' {
            out.push('+');
        } else {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        }
    }
    out
}

#[derive(Debug, Default, Deserialize)]
struct VtAnalysisStats {
    #[serde(default)]
    malicious: u32,
    #[serde(default)]
    suspicious: u32,
    #[serde(default)]
    harmless: u32,
    #[serde(default)]
    undetected: u32,
    #[serde(default)]
    timeout: u32,
}

#[derive(Debug, Deserialize)]
struct VtObjectResponse {
    data: VtObjectData,
}

#[derive(Debug, Deserialize)]
struct VtObjectData {
    attributes: VtObjectAttributes,
}

#[derive(Debug, Deserialize)]
struct VtObjectAttributes {
    #[serde(default)]
    last_analysis_stats: VtAnalysisStats,
    #[serde(default)]
    last_analysis_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct VtSubmitResponse {
    data: VtSubmitData,
}

#[derive(Debug, Deserialize)]
struct VtSubmitData {
    id: String,
}

#[derive(Debug, Deserialize)]
struct VtAnalysisResponse {
    data: VtAnalysisData,
}

#[derive(Debug, Deserialize)]
struct VtAnalysisData {
    attributes: VtAnalysisAttributes,
}

#[derive(Debug, Deserialize)]
struct VtAnalysisAttributes {
    #[serde(default)]
    status: String,
    #[serde(default)]
    stats: VtAnalysisStats,
    #[serde(default)]
    date: Option<i64>,
}

fn build_result_from_stats(
    stats: VtAnalysisStats,
    scan_mode: VirusTotalScanMode,
    permalink: String,
    last_analysis_date: Option<i64>,
) -> VirusTotalScanResult {
    let total_engines = stats
        .malicious
        .saturating_add(stats.suspicious)
        .saturating_add(stats.harmless)
        .saturating_add(stats.undetected)
        .saturating_add(stats.timeout);

    let status = if stats.malicious > 0 {
        VirusTotalScanStatus::Malicious
    } else if stats.suspicious > 0 {
        VirusTotalScanStatus::Suspicious
    } else {
        VirusTotalScanStatus::Clean
    };

    VirusTotalScanResult {
        status,
        scan_mode,
        malicious: stats.malicious,
        suspicious: stats.suspicious,
        harmless: stats.harmless,
        undetected: stats.undetected,
        total_engines,
        permalink,
        cached: false,
        last_analysis_date,
    }
}

fn map_http_error(status: StatusCode) -> VirusTotalError {
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => VirusTotalError::InvalidApiKey(
            "API key de VirusTotal inválida o sin permisos. Verifica tu clave en Ajustes."
                .to_string(),
        ),
        StatusCode::TOO_MANY_REQUESTS => VirusTotalError::RateLimited(
            "Se alcanzó el límite de la API gratuita de VirusTotal (4 peticiones/min). Espera unos segundos y reintenta."
                .to_string(),
        ),
        other => VirusTotalError::ApiError(format!(
            "VirusTotal devolvió un error HTTP ({}).",
            other.as_u16()
        )),
    }
}

/// Runs the cascading VirusTotal API v3 lookup before downloading the asset:
/// 1. `GET /api/v3/files/{sha256}` (when a valid SHA-256 digest is available)
/// 2. `GET /api/v3/urls/{url_id}`
/// 3. `POST /api/v3/urls` followed by up to 4 polite polls to `GET /api/v3/analyses/{id}`
pub async fn scan_asset(
    client: &Client,
    api_key: &str,
    download_url: &str,
    sha256: Option<&str>,
) -> Result<VirusTotalScanResult, VirusTotalError> {
    // 1. Lookup by SHA-256 hash when available.
    if let Some(hash) = sha256 {
        let url = format!("{VT_API_BASE}/files/{hash}");
        let resp = client
            .get(&url)
            .header("x-apikey", api_key)
            .header("Accept", "application/json")
            .header("User-Agent", USER_AGENT_VALUE)
            .send()
            .await
            .map_err(|e| VirusTotalError::Network(format!("Error de red con VirusTotal: {e}")))?;

        if resp.status() == StatusCode::OK {
            let body = resp.json::<VtObjectResponse>().await.map_err(|e| {
                VirusTotalError::ApiError(format!(
                    "No se pudo interpretar la respuesta de VirusTotal: {e}"
                ))
            })?;
            return Ok(build_result_from_stats(
                body.data.attributes.last_analysis_stats,
                VirusTotalScanMode::FileHash,
                format!("https://www.virustotal.com/gui/file/{hash}"),
                body.data.attributes.last_analysis_date,
            ));
        }

        if resp.status() != StatusCode::NOT_FOUND {
            return Err(map_http_error(resp.status()));
        }
    }

    // 2. Lookup by URL id (base64url without padding).
    let url_id = encode_base64url_nopad(download_url.as_bytes());
    let url_permalink = format!("https://www.virustotal.com/gui/url/{url_id}");
    let lookup_url = format!("{VT_API_BASE}/urls/{url_id}");
    let resp = client
        .get(&lookup_url)
        .header("x-apikey", api_key)
        .header("Accept", "application/json")
        .header("User-Agent", USER_AGENT_VALUE)
        .send()
        .await
        .map_err(|e| VirusTotalError::Network(format!("Error de red con VirusTotal: {e}")))?;

    if resp.status() == StatusCode::OK {
        let body = resp.json::<VtObjectResponse>().await.map_err(|e| {
            VirusTotalError::ApiError(format!(
                "No se pudo interpretar la respuesta de VirusTotal: {e}"
            ))
        })?;
        return Ok(build_result_from_stats(
            body.data.attributes.last_analysis_stats,
            VirusTotalScanMode::Url,
            url_permalink,
            body.data.attributes.last_analysis_date,
        ));
    }

    if resp.status() != StatusCode::NOT_FOUND {
        return Err(map_http_error(resp.status()));
    }

    // 3. Submit URL and poll respectfully up to 4 times.
    let submit_body = format!("url={}", form_url_encode(download_url));
    let submit_resp = client
        .post(format!("{VT_API_BASE}/urls"))
        .header("x-apikey", api_key)
        .header("Accept", "application/json")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("User-Agent", USER_AGENT_VALUE)
        .body(submit_body)
        .send()
        .await
        .map_err(|e| VirusTotalError::Network(format!("Error de red con VirusTotal: {e}")))?;

    if !submit_resp.status().is_success() {
        return Err(map_http_error(submit_resp.status()));
    }

    let submitted = submit_resp.json::<VtSubmitResponse>().await.map_err(|e| {
        VirusTotalError::ApiError(format!(
            "No se pudo interpretar la respuesta de envío de VirusTotal: {e}"
        ))
    })?;

    let analysis_url = format!("{VT_API_BASE}/analyses/{}", submitted.data.id);
    for _ in 0..VT_POLL_ATTEMPTS {
        tokio::time::sleep(Duration::from_millis(VT_POLL_INTERVAL_MS)).await;

        let poll_resp = client
            .get(&analysis_url)
            .header("x-apikey", api_key)
            .header("Accept", "application/json")
            .header("User-Agent", USER_AGENT_VALUE)
            .send()
            .await
            .map_err(|e| VirusTotalError::Network(format!("Error de red con VirusTotal: {e}")))?;

        if !poll_resp.status().is_success() {
            return Err(map_http_error(poll_resp.status()));
        }

        let analysis = poll_resp.json::<VtAnalysisResponse>().await.map_err(|e| {
            VirusTotalError::ApiError(format!(
                "No se pudo interpretar el estado del análisis en VirusTotal: {e}"
            ))
        })?;

        if analysis.data.attributes.status == "completed" {
            return Ok(build_result_from_stats(
                analysis.data.attributes.stats,
                VirusTotalScanMode::Url,
                url_permalink,
                analysis.data.attributes.date,
            ));
        }
    }

    Ok(VirusTotalScanResult {
        status: VirusTotalScanStatus::Pending,
        scan_mode: VirusTotalScanMode::Url,
        malicious: 0,
        suspicious: 0,
        harmless: 0,
        undetected: 0,
        total_engines: 0,
        permalink: url_permalink,
        cached: false,
        last_analysis_date: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_sha256_digests() {
        let hex = "ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789";
        let expected = hex.to_ascii_lowercase();

        assert_eq!(
            normalize_sha256(Some(&format!("sha256:{hex}"))),
            Some(expected.clone())
        );
        assert_eq!(
            normalize_sha256(Some(&format!("  SHA256:{hex}  "))),
            Some(expected.clone())
        );
        assert_eq!(normalize_sha256(Some(&expected)), Some(expected));
        assert_eq!(normalize_sha256(Some("md5:abcdef")), None);
        assert_eq!(normalize_sha256(Some("zzzz")), None);
        assert_eq!(normalize_sha256(None), None);
    }

    #[test]
    fn encodes_base64url_without_padding() {
        assert_eq!(encode_base64url_nopad(b""), "");
        assert_eq!(encode_base64url_nopad(b"f"), "Zg");
        assert_eq!(encode_base64url_nopad(b"fo"), "Zm8");
        assert_eq!(encode_base64url_nopad(b"foo"), "Zm9v");
        assert_eq!(encode_base64url_nopad(&[0xfb, 0xff, 0xfe]), "-__-");
    }

    #[test]
    fn encodes_form_url_values() {
        assert_eq!(
            form_url_encode("https://example.com/a b?x=1&y=2"),
            "https%3A%2F%2Fexample.com%2Fa+b%3Fx%3D1%26y%3D2"
        );
    }

    #[test]
    fn classifies_stats_and_total_engines() {
        let clean = build_result_from_stats(
            VtAnalysisStats {
                malicious: 0,
                suspicious: 0,
                harmless: 60,
                undetected: 8,
                timeout: 2,
            },
            VirusTotalScanMode::FileHash,
            "https://www.virustotal.com/gui/file/abc".to_string(),
            Some(123456),
        );
        assert_eq!(clean.status, VirusTotalScanStatus::Clean);
        assert_eq!(clean.total_engines, 70);
        assert!(!clean.cached);

        let suspicious = build_result_from_stats(
            VtAnalysisStats {
                malicious: 0,
                suspicious: 1,
                harmless: 50,
                undetected: 5,
                timeout: 0,
            },
            VirusTotalScanMode::Url,
            "https://www.virustotal.com/gui/url/xyz".to_string(),
            None,
        );
        assert_eq!(suspicious.status, VirusTotalScanStatus::Suspicious);
        assert_eq!(suspicious.total_engines, 56);

        let malicious = build_result_from_stats(
            VtAnalysisStats {
                malicious: 3,
                suspicious: 1,
                harmless: 40,
                undetected: 10,
                timeout: 1,
            },
            VirusTotalScanMode::FileHash,
            "https://www.virustotal.com/gui/file/def".to_string(),
            None,
        );
        assert_eq!(malicious.status, VirusTotalScanStatus::Malicious);
        assert_eq!(malicious.total_engines, 55);
    }

    #[test]
    fn cache_hits_within_ttl_expires_after_24h_persists_and_skips_pending() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("portdock_vt_cache_{nanos}"));
        let mut cache = VirusTotalCache::load(&dir);

        let hash = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        let url = "https://github.com/org/repo/releases/download/v1/app.zip";
        let now = Utc::now().timestamp();

        let pending = VirusTotalScanResult {
            status: VirusTotalScanStatus::Pending,
            scan_mode: VirusTotalScanMode::Url,
            malicious: 0,
            suspicious: 0,
            harmless: 0,
            undetected: 0,
            total_engines: 0,
            permalink: "https://www.virustotal.com/gui/url/abc".to_string(),
            cached: false,
            last_analysis_date: None,
        };
        cache
            .insert_and_save(url, Some(hash), &pending)
            .expect("pending ignored");
        assert!(cache.get_at(url, Some(hash), now).is_none());

        let clean = VirusTotalScanResult {
            status: VirusTotalScanStatus::Clean,
            scan_mode: VirusTotalScanMode::FileHash,
            malicious: 0,
            suspicious: 0,
            harmless: 65,
            undetected: 5,
            total_engines: 70,
            permalink: format!("https://www.virustotal.com/gui/file/{hash}"),
            cached: false,
            last_analysis_date: Some(now),
        };
        cache.insert_at(url, Some(hash), &clean, now);
        cache.save().expect("save cache");

        let reloaded = VirusTotalCache::load(&dir);
        let hit = reloaded
            .get_at(url, Some(hash), now + 60)
            .expect("cache hit inside 24h");
        assert!(hit.cached);
        assert_eq!(hit.total_engines, 70);

        let expired = reloaded.get_at(url, Some(hash), now + VT_CACHE_TTL_SECS + 1);
        assert!(expired.is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn clear_removes_memory_entries_and_disk_file() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("portdock_vt_clear_{nanos}"));
        let mut cache = VirusTotalCache::load(&dir);

        let url = "https://github.com/org/repo/releases/download/v1/app.zip";
        let now = Utc::now().timestamp();
        let clean = VirusTotalScanResult {
            status: VirusTotalScanStatus::Clean,
            scan_mode: VirusTotalScanMode::Url,
            malicious: 0,
            suspicious: 0,
            harmless: 60,
            undetected: 5,
            total_engines: 65,
            permalink: "https://www.virustotal.com/gui/url/test".to_string(),
            cached: false,
            last_analysis_date: Some(now),
        };
        cache.insert_at(url, None, &clean, now);
        cache.save().expect("save cache");
        assert!(cache.file_path.exists());

        let cleared = cache.clear().expect("clear cache");
        assert_eq!(cleared, 1);
        assert!(cache.entries.is_empty());
        assert!(!cache.file_path.exists());

        // Clearing an already empty cache succeeds with 0.
        let cleared_again = cache.clear().expect("clear empty cache");
        assert_eq!(cleared_again, 0);

        let _ = fs::remove_dir_all(&dir);
    }
}
