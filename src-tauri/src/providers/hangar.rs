use async_trait::async_trait;
use chrono::Utc;
use reqwest::header::{ACCEPT, ETAG, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use std::collections::{BTreeSet, HashMap};

use super::{
    percent_encode_path_segment, AssetInfo, FetchReadmeResult, FetchReleasesResult, ProviderError,
    ProviderKind, ReadmeInfo, ReleaseInfo, ReleaseProvider, DEFAULT_HANGAR_BASE_URL,
    MOD_USER_AGENT,
};

const DEFAULT_HANGAR_API_BASE: &str = "https://hangar.papermc.io/api/v1";

/// [`ReleaseProvider`] implementation for the PaperMC Hangar API v1 (public, no API key required).
pub struct HangarProvider {
    client: Client,
    api_base: String,
}

impl HangarProvider {
    pub fn new() -> Self {
        Self::with_api_base(DEFAULT_HANGAR_API_BASE)
    }

    pub fn with_api_base(api_base: impl Into<String>) -> Self {
        let client = Client::builder().build().unwrap_or_default();
        Self {
            client,
            api_base: api_base.into().trim_end_matches('/').to_string(),
        }
    }

    async fn handle_error_response(response: reqwest::Response, context: &str) -> ProviderError {
        let status = response.status();

        if status == StatusCode::UNAUTHORIZED {
            return ProviderError::Unauthorized;
        }

        if status == StatusCode::TOO_MANY_REQUESTS {
            return ProviderError::RateLimited { reset_at: None };
        }

        if status == StatusCode::NOT_FOUND {
            return ProviderError::NotFound(context.to_string());
        }

        let message = response
            .json::<HangarErrorBody>()
            .await
            .ok()
            .and_then(|e| e.message)
            .unwrap_or_else(|| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }

    async fn fetch_project_description(
        &self,
        owner: &str,
        repo: &str,
    ) -> Result<Option<String>, ProviderError> {
        let url = format!(
            "{}/projects/{}/{}",
            self.api_base,
            percent_encode_path_segment(owner),
            percent_encode_path_segment(repo)
        );
        let resp = self
            .client
            .get(&url)
            .header(USER_AGENT, MOD_USER_AGENT)
            .header(ACCEPT, "application/json")
            .send()
            .await?;

        if resp.status() == StatusCode::NOT_FOUND || !resp.status().is_success() {
            return Ok(None);
        }

        let project = resp.json::<HangarProject>().await?;
        Ok(project.description.filter(|d| !d.trim().is_empty()))
    }
}

impl Default for HangarProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for HangarProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::Hangar
    }

    async fn fetch_releases(
        &self,
        _base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        _token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError> {
        let url = format!(
            "{}/projects/{}/{}/versions?limit=25&offset=0",
            self.api_base,
            percent_encode_path_segment(owner),
            percent_encode_path_segment(repo)
        );

        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, MOD_USER_AGENT)
            .header(ACCEPT, "application/json");

        if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header(IF_NONE_MATCH, tag);
        }

        let response = req.send().await?;

        if response.status() == StatusCode::NOT_MODIFIED {
            return Ok(FetchReleasesResult::NotModified);
        }

        if !response.status().is_success() {
            return Err(Self::handle_error_response(response, &format!("{owner}/{repo}")).await);
        }

        let new_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);

        let page = response.json::<HangarVersionList>().await?;
        let releases = page
            .result
            .into_iter()
            .map(|v| map_hangar_version(v, owner, repo))
            .collect::<Vec<_>>();

        Ok(FetchReleasesResult::Modified {
            releases,
            etag: new_etag,
            project_type: Some("plugin".to_string()),
        })
    }

    async fn fetch_readme(
        &self,
        _base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        _token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError> {
        let url = format!(
            "{}/projects/{}/{}/pages/main",
            self.api_base,
            percent_encode_path_segment(owner),
            percent_encode_path_segment(repo)
        );

        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, MOD_USER_AGENT)
            .header(ACCEPT, "text/plain, application/json");

        if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header(IF_NONE_MATCH, tag);
        }

        let response = req.send().await?;

        if response.status() == StatusCode::NOT_MODIFIED {
            return Ok(FetchReadmeResult::NotModified);
        }

        let (content, new_etag) = if response.status().is_success() {
            let new_etag = response
                .headers()
                .get(ETAG)
                .and_then(|v| v.to_str().ok())
                .map(ToOwned::to_owned);
            let raw = response.text().await?;
            let unwrapped = unwrap_hangar_page_text(&raw);
            if unwrapped.trim().is_empty() {
                (self.fetch_project_description(owner, repo).await?, new_etag)
            } else {
                (Some(unwrapped), new_etag)
            }
        } else if response.status() == StatusCode::NOT_FOUND {
            (self.fetch_project_description(owner, repo).await?, None)
        } else {
            return Err(
                Self::handle_error_response(response, &format!("{owner}/{repo} README")).await,
            );
        };

        let Some(body) = content.filter(|s| !s.trim().is_empty()) else {
            return Ok(FetchReadmeResult::NotFound);
        };

        let html_url = format!(
            "{DEFAULT_HANGAR_BASE_URL}/{}/{}",
            percent_encode_path_segment(owner),
            percent_encode_path_segment(repo)
        );

        Ok(FetchReadmeResult::Found(ReadmeInfo {
            content: body,
            html_url: Some(html_url),
            download_url: None,
            path: Some("README.md".to_string()),
            etag: new_etag,
            fetched_at: Some(Utc::now().to_rfc3339()),
        }))
    }
}

fn unwrap_hangar_page_text(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with('"') && trimmed.ends_with('"') {
        if let Ok(decoded) = serde_json::from_str::<String>(trimmed) {
            return decoded;
        }
    }
    raw.to_string()
}

fn normalize_hangar_channel(raw: Option<&str>) -> Option<String> {
    let name = raw?.trim().to_ascii_lowercase();
    if name.is_empty() {
        return None;
    }
    if name == "release" {
        Some("release".to_string())
    } else if name.contains("alpha") {
        Some("alpha".to_string())
    } else if name.contains("beta") || name.contains("snapshot") {
        Some("beta".to_string())
    } else {
        Some(name)
    }
}

fn map_hangar_version(version: HangarVersion, owner: &str, repo: &str) -> ReleaseInfo {
    let channel = normalize_hangar_channel(version.channel.as_ref().map(|c| c.name.as_str()));
    let prerelease = channel.as_deref().is_some_and(|ch| ch != "release");

    let mut loaders_set: BTreeSet<String> = BTreeSet::new();
    let mut game_versions_set: BTreeSet<String> = BTreeSet::new();

    for (platform, deps) in &version.platform_dependencies {
        loaders_set.insert(platform.trim().to_ascii_lowercase());
        for mc_ver in deps {
            let v = mc_ver.trim();
            if !v.is_empty() {
                game_versions_set.insert(v.to_string());
            }
        }
    }

    for platform in version.downloads.keys() {
        loaders_set.insert(platform.trim().to_ascii_lowercase());
    }

    let total_downloads = version.stats.and_then(|s| s.total_downloads);

    let mut download_entries: Vec<(String, HangarDownload)> =
        version.downloads.into_iter().collect();
    download_entries.sort_by(|a, b| a.0.cmp(&b.0));

    let mut assets = Vec::new();
    for (platform, dl) in download_entries {
        let platform_lower = platform.trim().to_ascii_lowercase();
        let file_info = dl.file_info;
        let default_name = format!("{repo}-{}-{platform_lower}.jar", version.name);
        let file_name = file_info
            .as_ref()
            .and_then(|f| f.name.clone())
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(default_name);
        let size = file_info.as_ref().map(|f| f.size_bytes).unwrap_or(0);
        let sha256_digest = file_info
            .as_ref()
            .and_then(|f| f.sha256_hash.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|h| format!("sha256:{h}"));

        if let Some(direct_url) = dl.download_url.filter(|u| !u.trim().is_empty()) {
            assets.push(AssetInfo {
                id: format!("{}-{platform_lower}", version.name),
                name: file_name,
                size,
                download_url: direct_url,
                content_type: Some("application/java-archive".to_string()),
                download_count: total_downloads,
                digest: sha256_digest,
                external_only: false,
            });
        } else if let Some(ext_url) = dl.external_url.filter(|u| !u.trim().is_empty()) {
            assets.push(AssetInfo {
                id: format!("{}-{platform_lower}", version.name),
                name: file_name,
                size,
                download_url: ext_url,
                content_type: Some("application/java-archive".to_string()),
                download_count: total_downloads,
                digest: None,
                external_only: true,
            });
        }
    }

    let html_url = format!(
        "{DEFAULT_HANGAR_BASE_URL}/{}/{}/versions/{}",
        percent_encode_path_segment(owner),
        percent_encode_path_segment(repo),
        percent_encode_path_segment(&version.name)
    );

    ReleaseInfo {
        id: version.name.clone(),
        tag_name: version.name.clone(),
        name: version.name,
        body: version.description,
        html_url,
        published_at: version.created_at,
        prerelease,
        draft: false,
        assets,
        game_versions: game_versions_set.into_iter().collect(),
        loaders: loaders_set.into_iter().collect(),
        channel,
    }
}

#[derive(Debug, Deserialize)]
struct HangarErrorBody {
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HangarProject {
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HangarVersionList {
    #[serde(default)]
    result: Vec<HangarVersion>,
}

#[derive(Debug, Deserialize)]
struct HangarChannel {
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HangarStats {
    total_downloads: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HangarFileInfo {
    name: Option<String>,
    #[serde(default)]
    size_bytes: u64,
    sha256_hash: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HangarDownload {
    file_info: Option<HangarFileInfo>,
    download_url: Option<String>,
    external_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HangarVersion {
    created_at: Option<String>,
    name: String,
    description: Option<String>,
    channel: Option<HangarChannel>,
    stats: Option<HangarStats>,
    #[serde(default)]
    downloads: HashMap<String, HangarDownload>,
    #[serde(default)]
    platform_dependencies: HashMap<String, Vec<String>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_hangar_version_with_platforms_and_external_url() {
        let json = r#"{
            "createdAt": "2026-11-15T10:00:00Z",
            "name": "2.4.1",
            "description": "Updated Paper support",
            "channel": { "name": "Release" },
            "stats": { "totalDownloads": 1234 },
            "platformDependencies": {
                "PAPER": ["1.21.1", "1.21.4"],
                "VELOCITY": ["3.3.0"]
            },
            "downloads": {
                "PAPER": {
                    "fileInfo": {
                        "name": "Geyser-Paper.jar",
                        "sizeBytes": 409600,
                        "sha256Hash": "0123456789abcdef"
                    },
                    "downloadUrl": "https://hangarcdn.papermc.io/plugins/PaperMC/Geyser/versions/2.4.1/PAPER/Geyser-Paper.jar",
                    "externalUrl": null
                },
                "WATERFALL": {
                    "fileInfo": null,
                    "downloadUrl": null,
                    "externalUrl": "https://example.org/waterfall-download"
                }
            }
        }"#;

        let raw: HangarVersion = serde_json::from_str(json).unwrap();
        let mapped = map_hangar_version(raw, "PaperMC", "Geyser");
        assert_eq!(mapped.tag_name, "2.4.1");
        assert_eq!(mapped.channel.as_deref(), Some("release"));
        assert!(!mapped.prerelease);
        assert_eq!(mapped.loaders, vec!["paper", "velocity", "waterfall"]);
        assert_eq!(mapped.game_versions, vec!["1.21.1", "1.21.4", "3.3.0"]);
        assert_eq!(mapped.assets.len(), 2);

        let paper_asset = &mapped.assets[0];
        assert_eq!(paper_asset.name, "Geyser-Paper.jar");
        assert!(!paper_asset.external_only);
        assert_eq!(
            paper_asset.digest.as_deref(),
            Some("sha256:0123456789abcdef")
        );

        let waterfall_asset = &mapped.assets[1];
        assert!(waterfall_asset.external_only);
        assert_eq!(
            waterfall_asset.download_url,
            "https://example.org/waterfall-download"
        );
    }

    #[test]
    fn normalizes_hangar_channels_and_unwraps_json_page_text() {
        assert_eq!(
            normalize_hangar_channel(Some("Snapshot")).as_deref(),
            Some("beta")
        );
        assert_eq!(
            normalize_hangar_channel(Some("Alpha Build")).as_deref(),
            Some("alpha")
        );
        assert_eq!(
            normalize_hangar_channel(Some("Release")).as_deref(),
            Some("release")
        );
        assert_eq!(
            unwrap_hangar_page_text("\"# Hello\\nWorld\""),
            "# Hello\nWorld"
        );
    }
}
