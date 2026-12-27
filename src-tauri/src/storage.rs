use serde::{Deserialize, Serialize};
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

/// Application settings stored outside the repository in the OS app data directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub github_token: Option<String>,
    #[serde(default)]
    pub virustotal_api_key: Option<String>,
    #[serde(default)]
    pub base_install_dir: Option<String>,
    #[serde(default = "default_true")]
    pub auto_extract_zip: bool,
    #[serde(default = "default_delete_zip_after_extract")]
    pub delete_zip_after_extract: bool,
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
    #[serde(default)]
    pub appearance: AppearanceSettings,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub language_onboarding_completed: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            github_token: None,
            virustotal_api_key: None,
            base_install_dir: None,
            auto_extract_zip: true,
            delete_zip_after_extract: true,
            theme_onboarding_completed: false,
            download_setup_completed: false,
            close_to_tray: true,
            minimize_to_tray: false,
            background_check_enabled: true,
            check_interval_minutes: DEFAULT_CHECK_INTERVAL_MINUTES,
            notifications_enabled: true,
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

/// Persisted root document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStore {
    pub repositories: Vec<TrackedRepo>,
    pub settings: AppSettings,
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

        serde_json::from_str::<AppStore>(&raw)
            .map_err(|e| format!("No se pudo parsear {}: {e}", self.file_path.display()))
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
}
