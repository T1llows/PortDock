use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

use crate::providers::{ProviderKind, ReadmeInfo, ReleaseInfo};

const STATE_FILE_NAME: &str = "portdock_state.json";

/// Tracked repository metadata and cached release information.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackedRepo {
    pub id: String,
    pub alias: String,
    pub provider: ProviderKind,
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
    pub executable_path: Option<String>,
}

fn default_delete_zip_after_extract() -> bool {
    true
}

/// Application settings stored outside the repository in the OS app data directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub github_token: Option<String>,
    #[serde(default)]
    pub base_install_dir: Option<String>,
    #[serde(default = "default_delete_zip_after_extract")]
    pub delete_zip_after_extract: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            github_token: None,
            base_install_dir: None,
            delete_zip_after_extract: true,
        }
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
