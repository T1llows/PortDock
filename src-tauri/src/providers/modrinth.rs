use async_trait::async_trait;
use chrono::Utc;
use reqwest::header::{ACCEPT, ETAG, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Deserialize;

use super::{
    percent_encode_path_segment, AssetInfo, FetchReadmeResult, FetchReleasesResult, ProviderError,
    ProviderKind, ReadmeInfo, ReleaseInfo, ReleaseProvider, DEFAULT_MODRINTH_BASE_URL,
    MOD_USER_AGENT,
};

const DEFAULT_MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";

/// [`ReleaseProvider`] implementation for the Modrinth v2 REST API (public, no API key required).
pub struct ModrinthProvider {
    client: Client,
    api_base: String,
}

impl ModrinthProvider {
    pub fn new() -> Self {
        Self::with_api_base(DEFAULT_MODRINTH_API_BASE)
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
            let reset_at = response
                .headers()
                .get("x-ratelimit-reset")
                .and_then(|v| v.to_str().ok())
                .map(|s| format!("{s}s"));
            return ProviderError::RateLimited { reset_at };
        }

        if status == StatusCode::NOT_FOUND {
            return ProviderError::NotFound(context.to_string());
        }

        let message = response
            .json::<ModrinthErrorBody>()
            .await
            .ok()
            .and_then(|e| e.description.or(e.error))
            .unwrap_or_else(|| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }
}

impl Default for ModrinthProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for ModrinthProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::Modrinth
    }

    async fn fetch_releases(
        &self,
        _base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        _token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError> {
        let encoded_slug = percent_encode_path_segment(repo);
        let url = format!("{}/project/{encoded_slug}/version", self.api_base);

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
            return Err(Self::handle_error_response(response, repo).await);
        }

        let new_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);

        let versions = response.json::<Vec<ModrinthVersion>>().await?;
        let mut category = normalize_project_category(owner).to_string();
        if category == "project" {
            let project_url = format!("{}/project/{encoded_slug}", self.api_base);
            if let Ok(proj_resp) = self
                .client
                .get(&project_url)
                .header(USER_AGENT, MOD_USER_AGENT)
                .header(ACCEPT, "application/json")
                .send()
                .await
            {
                if proj_resp.status().is_success() {
                    if let Ok(project) = proj_resp.json::<ModrinthProject>().await {
                        if let Some(pt) = project.project_type.as_deref() {
                            let normalized = normalize_project_category(pt);
                            if normalized != "project" {
                                category = normalized.to_string();
                            }
                        }
                    }
                }
            }
        }
        let project_type = (category != "project").then(|| category.clone());
        let releases = versions
            .into_iter()
            .map(|v| map_modrinth_version(v, &category, repo))
            .collect::<Vec<_>>();

        Ok(FetchReleasesResult::Modified {
            releases,
            etag: new_etag,
            project_type,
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
        let encoded_slug = percent_encode_path_segment(repo);
        let url = format!("{}/project/{encoded_slug}", self.api_base);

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
            return Ok(FetchReadmeResult::NotModified);
        }

        if response.status() == StatusCode::NOT_FOUND {
            return Ok(FetchReadmeResult::NotFound);
        }

        if !response.status().is_success() {
            return Err(Self::handle_error_response(response, &format!("{repo} README")).await);
        }

        let new_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);

        let project = response.json::<ModrinthProject>().await?;
        let Some(info) = map_modrinth_readme(project, owner, repo, new_etag) else {
            return Ok(FetchReadmeResult::NotFound);
        };

        Ok(FetchReadmeResult::Found(info))
    }
}

fn normalize_project_category(raw: &str) -> &str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "mod" | "plugin" | "shader" | "modpack" | "resourcepack" | "datapack" => raw.trim(),
        _ => "project",
    }
}

fn map_modrinth_version(version: ModrinthVersion, category: &str, slug: &str) -> ReleaseInfo {
    let channel_str = version.version_type.trim().to_ascii_lowercase();
    let channel = if channel_str.is_empty() {
        None
    } else {
        Some(channel_str.clone())
    };
    let prerelease = !channel_str.is_empty() && channel_str != "release";

    let version_downloads = version.downloads;
    let mut files = version.files;
    files.sort_by_key(|f| !f.primary);

    let assets = files
        .into_iter()
        .map(|file| {
            let digest = file.hashes.as_ref().and_then(|h| {
                h.sha512
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|s| format!("sha512:{s}"))
                    .or_else(|| {
                        h.sha1
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(|s| format!("sha1:{s}"))
                    })
            });
            let id = format!("{}-{}", version.id, file.filename);
            AssetInfo {
                id,
                name: file.filename,
                size: file.size,
                download_url: file.url,
                content_type: file.file_type,
                download_count: file.primary.then_some(version_downloads).flatten(),
                digest,
                external_only: false,
            }
        })
        .collect();

    let display_name = version
        .name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| version.version_number.clone());

    let html_url = format!(
        "{DEFAULT_MODRINTH_BASE_URL}/{category}/{}/version/{}",
        percent_encode_path_segment(slug),
        percent_encode_path_segment(&version.id)
    );

    ReleaseInfo {
        id: version.id,
        tag_name: version.version_number,
        name: display_name,
        body: version.changelog,
        html_url,
        published_at: version.date_published,
        prerelease,
        draft: false,
        assets,
        game_versions: version.game_versions,
        loaders: version.loaders,
        channel,
    }
}

fn map_modrinth_readme(
    project: ModrinthProject,
    owner: &str,
    repo: &str,
    etag: Option<String>,
) -> Option<ReadmeInfo> {
    let content = project
        .body
        .filter(|b| !b.trim().is_empty())
        .or_else(|| project.description.filter(|d| !d.trim().is_empty()))?;

    let category = project
        .project_type
        .as_deref()
        .map(normalize_project_category)
        .unwrap_or_else(|| normalize_project_category(owner));
    let slug = project
        .slug
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(repo);

    let html_url = format!(
        "{DEFAULT_MODRINTH_BASE_URL}/{category}/{}",
        percent_encode_path_segment(slug)
    );

    Some(ReadmeInfo {
        content,
        html_url: Some(html_url),
        download_url: None,
        path: Some("README.md".to_string()),
        etag,
        fetched_at: Some(Utc::now().to_rfc3339()),
    })
}

#[derive(Debug, Deserialize)]
struct ModrinthErrorBody {
    error: Option<String>,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthProject {
    slug: Option<String>,
    project_type: Option<String>,
    description: Option<String>,
    body: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthHashes {
    sha512: Option<String>,
    sha1: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthFile {
    hashes: Option<ModrinthHashes>,
    url: String,
    filename: String,
    #[serde(default)]
    primary: bool,
    #[serde(default)]
    size: u64,
    file_type: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ModrinthVersion {
    id: String,
    name: Option<String>,
    version_number: String,
    changelog: Option<String>,
    date_published: Option<String>,
    #[serde(default)]
    downloads: Option<u64>,
    #[serde(default)]
    version_type: String,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    files: Vec<ModrinthFile>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_modrinth_version_with_sha512_priority_and_primary_first() {
        let json = r#"{
            "id": "ver123",
            "project_id": "AANobbMI",
            "name": "Sodium 0.6.0 for Fabric 1.21.4",
            "version_number": "mc1.21.4-0.6.0-fabric",
            "changelog": "Performance improvements",
            "date_published": "2026-12-01T12:00:00Z",
            "downloads": 50000,
            "version_type": "beta",
            "game_versions": ["1.21.4"],
            "loaders": ["fabric"],
            "files": [
                {
                    "hashes": { "sha1": "aaa111" },
                    "url": "https://cdn.modrinth.com/data/AANobbMI/versions/ver123/sodium-sources.jar",
                    "filename": "sodium-sources.jar",
                    "primary": false,
                    "size": 1000
                },
                {
                    "hashes": {
                        "sha512": "deadbeef512",
                        "sha1": "bbb222"
                    },
                    "url": "https://cdn.modrinth.com/data/AANobbMI/versions/ver123/sodium.jar",
                    "filename": "sodium.jar",
                    "primary": true,
                    "size": 900000
                }
            ]
        }"#;

        let raw: ModrinthVersion = serde_json::from_str(json).unwrap();
        let mapped = map_modrinth_version(raw, "mod", "sodium");
        assert_eq!(mapped.tag_name, "mc1.21.4-0.6.0-fabric");
        assert_eq!(mapped.channel.as_deref(), Some("beta"));
        assert!(mapped.prerelease);
        assert!(!mapped.draft);
        assert_eq!(mapped.game_versions, vec!["1.21.4"]);
        assert_eq!(mapped.loaders, vec!["fabric"]);
        assert_eq!(
            mapped.html_url,
            "https://modrinth.com/mod/sodium/version/ver123"
        );
        assert_eq!(mapped.assets.len(), 2);
        assert_eq!(mapped.assets[0].name, "sodium.jar");
        assert_eq!(
            mapped.assets[0].digest.as_deref(),
            Some("sha512:deadbeef512")
        );
        assert_eq!(mapped.assets[0].download_count, Some(50000));
        assert!(!mapped.assets[0].external_only);
        assert_eq!(mapped.assets[1].name, "sodium-sources.jar");
        assert_eq!(mapped.assets[1].digest.as_deref(), Some("sha1:aaa111"));
        assert_eq!(mapped.assets[1].download_count, None);
    }

    #[test]
    fn maps_modrinth_release_channel_and_readme_fallback() {
        let project: ModrinthProject = serde_json::from_str(
            r#"{ "slug": "sodium", "project_type": "mod", "description": "Fast renderer", "body": "" }"#,
        )
        .unwrap();
        let readme = map_modrinth_readme(project, "mod", "sodium", Some("W/\"1\"".to_string()))
            .expect("readme fallback to description");
        assert_eq!(readme.content, "Fast renderer");
        assert_eq!(
            readme.html_url.as_deref(),
            Some("https://modrinth.com/mod/sodium")
        );
        assert_eq!(readme.etag.as_deref(), Some("W/\"1\""));
    }
}
