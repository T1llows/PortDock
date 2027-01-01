use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use crate::providers::{ProviderKind, ReadmeInfo, ReleaseInfo, DEFAULT_GITHUB_BASE_URL};

const STATE_FILE_NAME: &str = "portdock_state.json";

fn default_repo_base_url() -> String {
    DEFAULT_GITHUB_BASE_URL.to_string()
}

/// Tracked repository metadata and cached release information.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackedRepo {
    pub id: String,
    pub alias: String,
    pub provider: ProviderKind,
    #[serde(default = "default_repo_base_url")]
    pub base_url: String,
    pub owner: String,
    pub repo: String,
    pub etag: Option<String>,
    pub installed_version: Option<String>,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub last_checked_at: Option<String>,
    pub cached_releases: Vec<ReleaseInfo>,
    #[serde(default)]
    pub cached_readme: Option<ReadmeInfo>,
    #[serde(default)]
    pub readme_etag: Option<String>,
    #[serde(default)]
    pub readme_missing: bool,
    #[serde(default)]
    pub readme_fetched_at: Option<String>,
    #[serde(default)]
    pub install_path: Option<String>,
    #[serde(default)]
    pub custom_install_dir: Option<String>,
    #[serde(default)]
    pub executable_path: Option<String>,
    #[serde(default)]
    pub preferred_loader: Option<String>,
    #[serde(default)]
    pub preferred_game_version: Option<String>,
    #[serde(default)]
    pub include_prereleases: bool,
    #[serde(default)]
    pub installed_file_name: Option<String>,
    #[serde(default)]
    pub project_type: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

fn default_true() -> bool {
    true
}

fn default_delete_zip_after_extract() -> bool {
    true
}

pub const DEFAULT_CHECK_INTERVAL_MINUTES: u32 = 60;
pub const MIN_CHECK_INTERVAL_MINUTES: u32 = 5;
pub const MAX_CHECK_INTERVAL_MINUTES: u32 = 24 * 60;
pub const DEFAULT_THEME_PRESET: &str = "carbon";

fn default_check_interval() -> u32 {
    DEFAULT_CHECK_INTERVAL_MINUTES
}

fn default_theme_preset() -> String {
    DEFAULT_THEME_PRESET.to_string()
}

/// Visual theme preferences (preset + optional custom accent colors as `#RRGGBB`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    #[serde(default = "default_theme_preset")]
    pub preset_id: String,
    #[serde(default)]
    pub primary_color: Option<String>,
    #[serde(default)]
    pub secondary_color: Option<String>,
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            preset_id: default_theme_preset(),
            primary_color: None,
            secondary_color: None,
        }
    }
}

impl AppearanceSettings {
    /// Sanitizes untrusted values: preset ids are restricted to `[a-z0-9-]` and colors to `#RRGGBB`.
    pub fn normalized(self) -> Self {
        let preset_ok = !self.preset_id.is_empty()
            && self.preset_id.len() <= 48
            && self
                .preset_id
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');

        Self {
            preset_id: if preset_ok {
                self.preset_id
            } else {
                default_theme_preset()
            },
            primary_color: self.primary_color.filter(|c| is_hex_color(c)),
            secondary_color: self.secondary_color.filter(|c| is_hex_color(c)),
        }
    }
}

fn is_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.chars().skip(1).all(|c| c.is_ascii_hexdigit())
}

/// Optional Personal Access Tokens for built-in release hosting platforms.
#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderTokens {
    #[serde(default)]
    pub github: Option<String>,
    #[serde(default)]
    pub gitlab: Option<String>,
    #[serde(default)]
    pub codeberg: Option<String>,
    #[serde(default)]
    pub curseforge: Option<String>,
}

impl fmt::Debug for ProviderTokens {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ProviderTokens")
            .field("github", &self.github.as_ref().map(|_| "[REDACTED]"))
            .field("gitlab", &self.gitlab.as_ref().map(|_| "[REDACTED]"))
            .field("codeberg", &self.codeberg.as_ref().map(|_| "[REDACTED]"))
            .field(
                "curseforge",
                &self.curseforge.as_ref().map(|_| "[REDACTED]"),
            )
            .finish()
    }
}

fn clean_token(value: Option<String>) -> Option<String> {
    value
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
}

impl ProviderTokens {
    /// Trims each token and converts empty/whitespace-only entries to `None`.
    pub fn normalized(self) -> Self {
        Self {
            github: clean_token(self.github),
            gitlab: clean_token(self.gitlab),
            codeberg: clean_token(self.codeberg),
            curseforge: clean_token(self.curseforge),
        }
    }
}

/// Normalizes a domain/host (strips scheme, `www.`, path/query/fragment, trailing `/`, lowercases).
/// Returns `None` for invalid or empty hosts.
pub fn normalize_host(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let without_scheme = if let Some((scheme, rest)) = trimmed.split_once("://") {
        if scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https") {
            rest
        } else {
            return None;
        }
    } else {
        trimmed
    };

    let host_part = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .trim_end_matches('/');

    let host_no_www = if host_part.len() >= 4 && host_part[..4].eq_ignore_ascii_case("www.") {
        &host_part[4..]
    } else {
        host_part
    };

    let lower = host_no_www.to_ascii_lowercase();
    if lower.is_empty()
        || lower.starts_with('.')
        || lower.ends_with('.')
        || lower.contains(char::is_whitespace)
        || lower.contains('@')
        || lower.chars().any(char::is_control)
        || !lower.chars().any(|c| c.is_ascii_alphanumeric())
    {
        return None;
    }

    Some(lower)
}

/// Normalizes custom host token map keys via [`normalize_host`] and drops invalid hosts or empty tokens.
pub fn normalize_custom_host_tokens(map: HashMap<String, String>) -> HashMap<String, String> {
    let mut normalized = HashMap::new();
    for (raw_host, raw_token) in map {
        let Some(host) = normalize_host(&raw_host) else {
            continue;
        };
        let Some(token) = clean_token(Some(raw_token)) else {
            continue;
        };
        normalized.insert(host, token);
    }
    normalized
}

/// Application settings stored outside the repository in the OS app data directory.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// Legacy GitHub PAT field kept only to migrate old `portdock_state.json` files.
    #[serde(default, skip_serializing)]
    pub github_token: Option<String>,
    #[serde(default)]
    pub provider_tokens: ProviderTokens,
    #[serde(default)]
    pub custom_host_tokens: HashMap<String, String>,
    #[serde(default)]
    pub virustotal_api_key: Option<String>,
    #[serde(default)]
    pub base_install_dir: Option<String>,
    #[serde(default)]
    pub minecraft_mods_dir: Option<String>,
    #[serde(default)]
    pub minecraft_modpacks_dir: Option<String>,
    #[serde(default = "default_true")]
    pub auto_extract_zip: bool,
    #[serde(default = "default_delete_zip_after_extract")]
    pub delete_zip_after_extract: bool,
    #[serde(default = "default_true")]
    pub verify_sha256: bool,
    #[serde(default)]
    pub theme_onboarding_completed: bool,
    #[serde(default)]
    pub download_setup_completed: bool,
    /// Hide the window in the system tray instead of quitting when it is closed.
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    /// Hide the window in the system tray when it is minimized.
    #[serde(default)]
    pub minimize_to_tray: bool,
    /// Periodic lightweight update check running in the Rust backend.
    #[serde(default = "default_true")]
    pub background_check_enabled: bool,
    #[serde(default = "default_check_interval")]
    pub check_interval_minutes: u32,
    /// Native desktop notification when a new release is detected.
    #[serde(default = "default_true")]
    pub notifications_enabled: bool,
    #[serde(default = "default_true")]
    pub show_home_on_start: bool,
    #[serde(default)]
    pub appearance: AppearanceSettings,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub language_onboarding_completed: bool,
}

impl fmt::Debug for AppSettings {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut custom_hosts: Vec<&str> =
            self.custom_host_tokens.keys().map(String::as_str).collect();
        custom_hosts.sort_unstable();
        f.debug_struct("AppSettings")
            .field(
                "github_token",
                &self.github_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field("provider_tokens", &self.provider_tokens)
            .field("custom_host_tokens", &custom_hosts)
            .field(
                "virustotal_api_key",
                &self.virustotal_api_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field("base_install_dir", &self.base_install_dir)
            .field("minecraft_mods_dir", &self.minecraft_mods_dir)
            .field("minecraft_modpacks_dir", &self.minecraft_modpacks_dir)
            .field("auto_extract_zip", &self.auto_extract_zip)
            .field("delete_zip_after_extract", &self.delete_zip_after_extract)
            .field("verify_sha256", &self.verify_sha256)
            .field(
                "theme_onboarding_completed",
                &self.theme_onboarding_completed,
            )
            .field("download_setup_completed", &self.download_setup_completed)
            .field("close_to_tray", &self.close_to_tray)
            .field("minimize_to_tray", &self.minimize_to_tray)
            .field("background_check_enabled", &self.background_check_enabled)
            .field("check_interval_minutes", &self.check_interval_minutes)
            .field("notifications_enabled", &self.notifications_enabled)
            .field("show_home_on_start", &self.show_home_on_start)
            .field("appearance", &self.appearance)
            .field("language", &self.language)
            .field(
                "language_onboarding_completed",
                &self.language_onboarding_completed,
            )
            .finish()
    }
}

impl AppSettings {
    /// Normalizes all provider/custom-host tokens and migrates legacy `github_token`
    /// into `provider_tokens.github` when the new field is not already set.
    pub fn normalize_and_migrate_tokens(&mut self) {
        self.provider_tokens = std::mem::take(&mut self.provider_tokens).normalized();
        self.custom_host_tokens =
            normalize_custom_host_tokens(std::mem::take(&mut self.custom_host_tokens));

        if self.provider_tokens.github.is_none() {
            if let Some(legacy) = clean_token(self.github_token.take()) {
                self.provider_tokens.github = Some(legacy);
            }
        }
        self.github_token = None;
    }

    /// Resolves the optional authentication token for the given provider and base URL.
    /// Built-in provider tokens are only returned for their official domains; custom/self-hosted
    /// instances strictly match `custom_host_tokens` by normalized domain.
    pub fn resolve_token_for(&self, provider: &ProviderKind, base_url: &str) -> Option<String> {
        if matches!(provider, ProviderKind::Modrinth | ProviderKind::Hangar) {
            return None;
        }

        let host =
            normalize_host(base_url).or_else(|| normalize_host(provider.default_base_url()))?;

        let custom_match = || {
            self.custom_host_tokens
                .get(&host)
                .map(|t| t.trim())
                .filter(|t| !t.is_empty())
                .map(ToOwned::to_owned)
        };

        if *provider == ProviderKind::CurseForge
            || matches!(host.as_str(), "curseforge.com" | "api.curseforge.com")
        {
            return self
                .provider_tokens
                .curseforge
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(ToOwned::to_owned)
                .or_else(custom_match);
        }

        match host.as_str() {
            "github.com" => self
                .provider_tokens
                .github
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(ToOwned::to_owned)
                .or_else(custom_match),
            "gitlab.com" => self
                .provider_tokens
                .gitlab
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(ToOwned::to_owned)
                .or_else(custom_match),
            "codeberg.org" => self
                .provider_tokens
                .codeberg
                .as_deref()
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(ToOwned::to_owned)
                .or_else(custom_match),
            _ => custom_match(),
        }
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            github_token: None,
            provider_tokens: ProviderTokens::default(),
            custom_host_tokens: HashMap::new(),
            virustotal_api_key: None,
            base_install_dir: None,
            minecraft_mods_dir: None,
            minecraft_modpacks_dir: None,
            auto_extract_zip: true,
            delete_zip_after_extract: true,
            verify_sha256: true,
            theme_onboarding_completed: false,
            download_setup_completed: false,
            close_to_tray: true,
            minimize_to_tray: false,
            background_check_enabled: true,
            check_interval_minutes: DEFAULT_CHECK_INTERVAL_MINUTES,
            notifications_enabled: true,
            show_home_on_start: true,
            appearance: AppearanceSettings::default(),
            language: None,
            language_onboarding_completed: false,
        }
    }
}

pub fn clamp_check_interval(minutes: u32) -> u32 {
    minutes.clamp(MIN_CHECK_INTERVAL_MINUTES, MAX_CHECK_INTERVAL_MINUTES)
}

/// Normalizes a language tag to `"es"` or `"en"`; returns `None` for missing or unsupported values.
pub fn normalize_language(value: Option<&str>) -> Option<String> {
    let trimmed = value?.trim().to_ascii_lowercase();
    match trimmed.as_str() {
        "es" | "en" => Some(trimmed),
        _ => None,
    }
}

/// Returns the effective UI/tray language (`"en"` when explicitly selected, otherwise `"es"`).
pub fn effective_language(value: Option<&str>) -> &'static str {
    if value
        .map(str::trim)
        .is_some_and(|v| v.eq_ignore_ascii_case("en"))
    {
        "en"
    } else {
        "es"
    }
}

/// Sanitized GitHub account profile returned to the UI for cloud sync.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct SyncAccountProfile {
    pub login: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
}

/// Optional cross-device cloud sync session persisted locally outside `AppSettings`.
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    #[serde(default)]
    pub access_token: Option<String>,
    #[serde(default)]
    pub account: Option<SyncAccountProfile>,
    #[serde(default)]
    pub gist_id: Option<String>,
    #[serde(default)]
    pub auto_sync: bool,
    #[serde(default)]
    pub last_synced_at: Option<String>,
}

impl fmt::Debug for SyncState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SyncState")
            .field(
                "access_token",
                &self.access_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field("account", &self.account)
            .field("gist_id", &self.gist_id)
            .field("auto_sync", &self.auto_sync)
            .field("last_synced_at", &self.last_synced_at)
            .finish()
    }
}

impl SyncState {
    /// Returns `true` when a non-empty OAuth access token is stored locally.
    pub fn is_connected(&self) -> bool {
        self.access_token
            .as_deref()
            .map(str::trim)
            .is_some_and(|t| !t.is_empty())
    }

    /// Clears sync credentials and metadata without touching tracked repositories.
    pub fn clear(&mut self) {
        self.access_token = None;
        self.account = None;
        self.gist_id = None;
        self.auto_sync = false;
        self.last_synced_at = None;
    }
}

/// Persisted root document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStore {
    pub repositories: Vec<TrackedRepo>,
    pub settings: AppSettings,
    #[serde(default)]
    pub sync: SyncState,
    #[serde(default)]
    pub deleted_repos: HashMap<String, String>,
}

/// Determines whether a repository has a newer version than the installed one.
pub fn compute_has_update(installed: Option<&str>, latest: Option<&str>) -> bool {
    let Some(latest_ver) = latest.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };

    match installed.map(str::trim).filter(|s| !s.is_empty()) {
        Some(installed_ver) => {
            installed_ver.trim_start_matches('v') != latest_ver.trim_start_matches('v')
        }
        None => true,
    }
}

/// Local JSON persistence rooted in the OS-standard Tauri `app_data_dir`.
pub struct Storage {
    data_dir: PathBuf,
    file_path: PathBuf,
}

impl Storage {
    pub fn new(data_dir: PathBuf) -> Self {
        let file_path = data_dir.join(STATE_FILE_NAME);
        Self {
            data_dir,
            file_path,
        }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    pub fn load(&self) -> Result<AppStore, String> {
        if !self.file_path.exists() {
            return Ok(AppStore::default());
        }

        let raw = fs::read_to_string(&self.file_path)
            .map_err(|e| format!("No se pudo leer {}: {e}", self.file_path.display()))?;

        let mut store = serde_json::from_str::<AppStore>(&raw)
            .map_err(|e| format!("No se pudo parsear {}: {e}", self.file_path.display()))?;
        store.settings.normalize_and_migrate_tokens();
        Ok(store)
    }

    pub fn save(&self, store: &AppStore) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir)
            .map_err(|e| format!("No se pudo crear {}: {e}", self.data_dir.display()))?;

        let serialized = serde_json::to_string_pretty(store)
            .map_err(|e| format!("No se pudo serializar el estado: {e}"))?;

        let tmp_path = self.data_dir.join(format!("{STATE_FILE_NAME}.tmp"));
        fs::write(&tmp_path, serialized)
            .map_err(|e| format!("No se pudo escribir {}: {e}", tmp_path.display()))?;

        fs::rename(&tmp_path, &self.file_path)
            .map_err(|e| format!("No se pudo guardar {}: {e}", self.file_path.display()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_settings_get_phase4_defaults() {
        let legacy =
            r#"{ "githubToken": null, "baseInstallDir": null, "deleteZipAfterExtract": false }"#;
        let parsed: AppSettings = serde_json::from_str(legacy).expect("legacy settings parse");
        assert!(!parsed.delete_zip_after_extract);
        assert!(parsed.auto_extract_zip);
        assert!(parsed.verify_sha256);
        assert!(!parsed.theme_onboarding_completed);
        assert!(!parsed.download_setup_completed);
        assert!(parsed.close_to_tray);
        assert!(!parsed.minimize_to_tray);
        assert!(parsed.background_check_enabled);
        assert_eq!(
            parsed.check_interval_minutes,
            DEFAULT_CHECK_INTERVAL_MINUTES
        );
        assert!(parsed.notifications_enabled);
        assert!(parsed.show_home_on_start);
        assert_eq!(parsed.appearance, AppearanceSettings::default());
        assert_eq!(parsed.appearance.preset_id, "carbon");
        assert_eq!(parsed.virustotal_api_key, None);
        assert_eq!(parsed.language, None);
        assert!(!parsed.language_onboarding_completed);
    }

    #[test]
    fn language_helpers_normalize_and_default() {
        assert_eq!(normalize_language(Some("es")), Some("es".to_string()));
        assert_eq!(normalize_language(Some(" EN ")), Some("en".to_string()));
        assert_eq!(normalize_language(Some("fr")), None);
        assert_eq!(normalize_language(Some("")), None);
        assert_eq!(normalize_language(None), None);

        assert_eq!(effective_language(Some("en")), "en");
        assert_eq!(effective_language(Some(" EN ")), "en");
        assert_eq!(effective_language(Some("es")), "es");
        assert_eq!(effective_language(None), "es");
        assert_eq!(effective_language(Some("fr")), "es");
    }

    #[test]
    fn legacy_repo_without_custom_install_dir_parses() {
        let legacy = r#"{
            "id": "repo-1",
            "alias": "Port",
            "provider": "github",
            "owner": "owner",
            "repo": "repo",
            "etag": null,
            "installedVersion": null,
            "latestVersion": null,
            "hasUpdate": false,
            "lastCheckedAt": null,
            "cachedReleases": []
        }"#;
        let parsed: TrackedRepo = serde_json::from_str(legacy).expect("legacy repo parse");
        assert_eq!(parsed.custom_install_dir, None);
        assert_eq!(parsed.base_url, "https://github.com");
    }

    #[test]
    fn gitea_and_gitlab_repos_roundtrip_with_base_url() {
        let gitea_json = r#"{
            "id": "repo-2",
            "alias": "Codeberg Port",
            "provider": "gitea",
            "baseUrl": "https://codeberg.org",
            "owner": "forgejo",
            "repo": "forgejo",
            "etag": null,
            "installedVersion": null,
            "latestVersion": null,
            "hasUpdate": false,
            "lastCheckedAt": null,
            "cachedReleases": []
        }"#;
        let gitea_repo: TrackedRepo = serde_json::from_str(gitea_json).expect("gitea repo parse");
        assert_eq!(gitea_repo.provider, ProviderKind::Gitea);
        assert_eq!(gitea_repo.base_url, "https://codeberg.org");

        let gitlab_json = r#"{
            "id": "repo-3",
            "alias": "Self-hosted GitLab",
            "provider": "gitlab",
            "baseUrl": "https://gitlab.example.org",
            "owner": "group/sub",
            "repo": "port",
            "etag": null,
            "installedVersion": null,
            "latestVersion": null,
            "hasUpdate": false,
            "lastCheckedAt": null,
            "cachedReleases": []
        }"#;
        let gitlab_repo: TrackedRepo =
            serde_json::from_str(gitlab_json).expect("gitlab repo parse");
        assert_eq!(gitlab_repo.provider, ProviderKind::GitLab);
        assert_eq!(gitlab_repo.base_url, "https://gitlab.example.org");
        assert_eq!(gitlab_repo.owner, "group/sub");
    }

    #[test]
    fn interval_is_clamped() {
        assert_eq!(clamp_check_interval(0), MIN_CHECK_INTERVAL_MINUTES);
        assert_eq!(clamp_check_interval(90), 90);
        assert_eq!(clamp_check_interval(u32::MAX), MAX_CHECK_INTERVAL_MINUTES);
    }

    #[test]
    fn appearance_is_sanitized() {
        let dirty = AppearanceSettings {
            preset_id: "evil\"; } body { display:none".to_string(),
            primary_color: Some("#FF2E93".to_string()),
            secondary_color: Some("red; background:url(x)".to_string()),
        }
        .normalized();
        assert_eq!(dirty.preset_id, "carbon");
        assert_eq!(dirty.primary_color.as_deref(), Some("#FF2E93"));
        assert_eq!(dirty.secondary_color, None);
    }

    #[test]
    fn empty_dir_loads_default_store_without_panic() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("portdock_empty_store_{nanos}"));
        let storage = Storage::new(dir.clone());

        let initial = storage.load().expect("empty dir loads default store");
        assert!(initial.repositories.is_empty());
        assert_eq!(initial.settings.appearance.preset_id, "carbon");

        storage.save(&initial).expect("save default store");
        let reloaded = storage.load().expect("reload saved store");
        assert!(reloaded.repositories.is_empty());
        assert_eq!(reloaded.settings.appearance.preset_id, "carbon");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn legacy_github_token_migrates_and_is_not_reserialized() {
        let legacy = r#"{
            "githubToken": "  ghp_legacy_secret  ",
            "baseInstallDir": null
        }"#;
        let mut parsed: AppSettings = serde_json::from_str(legacy).expect("legacy settings parse");
        parsed.normalize_and_migrate_tokens();
        assert_eq!(
            parsed.provider_tokens.github.as_deref(),
            Some("ghp_legacy_secret")
        );
        assert_eq!(parsed.github_token, None);

        let serialized = serde_json::to_string(&parsed).expect("serialize migrated settings");
        assert!(!serialized.contains("githubToken"));
        assert!(serialized.contains("providerTokens"));
        assert!(serialized.contains("customHostTokens"));
    }

    #[test]
    fn explicit_github_token_wins_over_legacy_field() {
        let json = r#"{
            "githubToken": "ghp_old",
            "providerTokens": { "github": "ghp_new", "gitlab": "glpat_1" }
        }"#;
        let mut parsed: AppSettings = serde_json::from_str(json).expect("settings parse");
        parsed.normalize_and_migrate_tokens();
        assert_eq!(parsed.provider_tokens.github.as_deref(), Some("ghp_new"));
        assert_eq!(parsed.provider_tokens.gitlab.as_deref(), Some("glpat_1"));
        assert_eq!(parsed.github_token, None);
    }

    #[test]
    fn normalize_host_handles_urls_and_rejects_invalid() {
        assert_eq!(
            normalize_host("https://Git.Midominio.com/subpath/").as_deref(),
            Some("git.midominio.com")
        );
        assert_eq!(
            normalize_host("http://www.git.example.org:3000/").as_deref(),
            Some("git.example.org:3000")
        );
        assert_eq!(
            normalize_host("  codeberg.org/  ").as_deref(),
            Some("codeberg.org")
        );
        assert_eq!(normalize_host(""), None);
        assert_eq!(normalize_host("ftp://git.example.org"), None);
        assert_eq!(normalize_host("bad host.org"), None);
        assert_eq!(normalize_host("user@git.example.org"), None);
        assert_eq!(normalize_host(".example.org"), None);
        assert_eq!(normalize_host("example.org."), None);
    }

    #[test]
    fn resolve_token_matches_provider_and_custom_hosts_without_leakage() {
        let mut settings = AppSettings {
            provider_tokens: ProviderTokens {
                github: Some("ghp_builtin".to_string()),
                gitlab: Some("glpat_builtin".to_string()),
                codeberg: Some("cb_builtin".to_string()),
                curseforge: Some("cf_builtin".to_string()),
            },
            custom_host_tokens: HashMap::from([
                (
                    "https://git.midominio.com/".to_string(),
                    "gitea_tok".to_string(),
                ),
                ("gitlab.propio.org".to_string(), "gl_self_tok".to_string()),
            ]),
            ..Default::default()
        };
        settings.normalize_and_migrate_tokens();

        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::GitHub, "https://github.com")
                .as_deref(),
            Some("ghp_builtin")
        );
        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::GitLab, "https://gitlab.com")
                .as_deref(),
            Some("glpat_builtin")
        );
        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::Gitea, "https://codeberg.org")
                .as_deref(),
            Some("cb_builtin")
        );
        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::Gitea, "https://git.midominio.com")
                .as_deref(),
            Some("gitea_tok")
        );
        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::GitLab, "https://gitlab.propio.org")
                .as_deref(),
            Some("gl_self_tok")
        );
        // Must never leak built-in tokens to unrelated custom hosts.
        assert_eq!(
            settings.resolve_token_for(&ProviderKind::GitLab, "https://other-gitlab.org"),
            None
        );
        assert_eq!(
            settings.resolve_token_for(&ProviderKind::Gitea, "https://other-gitea.org"),
            None
        );
        assert_eq!(
            settings
                .resolve_token_for(&ProviderKind::CurseForge, "https://www.curseforge.com")
                .as_deref(),
            Some("cf_builtin")
        );
        assert_eq!(
            settings.resolve_token_for(&ProviderKind::Modrinth, "https://modrinth.com"),
            None
        );
        assert_eq!(
            settings.resolve_token_for(&ProviderKind::Hangar, "https://hangar.papermc.io"),
            None
        );
    }

    #[test]
    fn legacy_repo_defaults_mod_filter_fields() {
        let legacy = r#"{
            "id": "repo-legacy-mod",
            "alias": "Sodium",
            "provider": "modrinth",
            "owner": "mod",
            "repo": "sodium",
            "etag": null,
            "installedVersion": null,
            "latestVersion": null,
            "hasUpdate": false,
            "lastCheckedAt": null,
            "cachedReleases": []
        }"#;
        let parsed: TrackedRepo = serde_json::from_str(legacy).expect("legacy mod repo parse");
        assert_eq!(parsed.preferred_loader, None);
        assert_eq!(parsed.preferred_game_version, None);
        assert!(!parsed.include_prereleases);
        assert_eq!(parsed.installed_file_name, None);
    }

    #[test]
    fn debug_redacts_all_secrets() {
        let settings = AppSettings {
            github_token: Some("legacy_secret_value".to_string()),
            provider_tokens: ProviderTokens {
                github: Some("ghp_secret_value".to_string()),
                gitlab: Some("glpat_secret_value".to_string()),
                codeberg: Some("cb_secret_value".to_string()),
                curseforge: Some("cf_secret_value".to_string()),
            },
            custom_host_tokens: HashMap::from([(
                "git.secret.example".to_string(),
                "custom_secret_value".to_string(),
            )]),
            virustotal_api_key: Some("vt_secret_value".to_string()),
            ..Default::default()
        };
        let rendered = format!("{settings:?}");
        assert!(!rendered.contains("legacy_secret_value"));
        assert!(!rendered.contains("ghp_secret_value"));
        assert!(!rendered.contains("glpat_secret_value"));
        assert!(!rendered.contains("cb_secret_value"));
        assert!(!rendered.contains("cf_secret_value"));
        assert!(!rendered.contains("custom_secret_value"));
        assert!(!rendered.contains("vt_secret_value"));
        assert!(rendered.contains("git.secret.example"));
    }

    #[test]
    fn legacy_store_without_sync_fields_loads_defaults() {
        let legacy = r#"{
            "repositories": [
                {
                    "id": "repo-legacy-sync",
                    "alias": "Example",
                    "provider": "github",
                    "owner": "owner",
                    "repo": "example",
                    "etag": null,
                    "installedVersion": null,
                    "latestVersion": null,
                    "hasUpdate": false,
                    "lastCheckedAt": null,
                    "cachedReleases": []
                }
            ],
            "settings": {}
        }"#;
        let parsed: AppStore = serde_json::from_str(legacy).expect("legacy store parse");
        assert!(!parsed.sync.is_connected());
        assert!(parsed.sync.access_token.is_none());
        assert!(parsed.sync.account.is_none());
        assert!(parsed.sync.gist_id.is_none());
        assert!(!parsed.sync.auto_sync);
        assert!(parsed.sync.last_synced_at.is_none());
        assert!(parsed.deleted_repos.is_empty());
        assert_eq!(parsed.repositories[0].updated_at, None);
    }

    #[test]
    fn sync_state_debug_redacts_access_token() {
        let sync = SyncState {
            access_token: Some("gho_super_secret_token_value".to_string()),
            account: Some(SyncAccountProfile {
                login: "octocat".to_string(),
                name: Some("Octo Cat".to_string()),
                avatar_url: Some("https://avatars.githubusercontent.com/u/1".to_string()),
            }),
            gist_id: Some("gist123".to_string()),
            auto_sync: true,
            last_synced_at: Some("2027-01-01T00:00:00Z".to_string()),
        };
        let rendered = format!("{sync:?}");
        assert!(!rendered.contains("gho_super_secret_token_value"));
        assert!(rendered.contains("[REDACTED]"));
        assert!(rendered.contains("octocat"));
        assert!(rendered.contains("gist123"));
    }
}
