use async_trait::async_trait;
use chrono::Utc;
use reqwest::header::{ACCEPT, ETAG, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use std::collections::BTreeSet;

use super::{
    infer_project_type_from_coords, map_curseforge_class_id, percent_encode_path_segment,
    AssetInfo, FetchReadmeResult, FetchReleasesResult, ProviderError, ProviderKind, ReadmeInfo,
    ReleaseInfo, ReleaseProvider, DEFAULT_CURSEFORGE_BASE_URL, MOD_USER_AGENT,
};

const DEFAULT_CURSEFORGE_API_BASE: &str = "https://api.curseforge.com/v1";
const MINECRAFT_GAME_ID: u32 = 432;
const SHA1_ALGO_ID: u32 = 1;

const KNOWN_LOADERS: &[&str] = &[
    "forge",
    "neoforge",
    "fabric",
    "quilt",
    "rift",
    "liteloader",
    "bukkit",
    "spigot",
    "paper",
    "purpur",
    "folia",
    "velocity",
    "waterfall",
    "bungeecord",
    "sponge",
    "cauldron",
];

/// [`ReleaseProvider`] implementation for CurseForge API v1 (BYOK optional API key).
pub struct CurseForgeProvider {
    client: Client,
    api_base: String,
}

impl CurseForgeProvider {
    pub fn new() -> Self {
        Self::with_api_base(DEFAULT_CURSEFORGE_API_BASE)
    }

    pub fn with_api_base(api_base: impl Into<String>) -> Self {
        let client = Client::builder().build().unwrap_or_default();
        Self {
            client,
            api_base: api_base.into().trim_end_matches('/').to_string(),
        }
    }

    fn require_api_key(token: Option<&str>) -> Result<&str, ProviderError> {
        token
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or(ProviderError::MissingCurseForgeKey)
    }

    async fn handle_error_response(response: reqwest::Response, context: &str) -> ProviderError {
        let status = response.status();

        if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
            return ProviderError::Unauthorized;
        }

        if status == StatusCode::TOO_MANY_REQUESTS {
            return ProviderError::RateLimited { reset_at: None };
        }

        if status == StatusCode::NOT_FOUND {
            return ProviderError::NotFound(context.to_string());
        }

        let message = response
            .text()
            .await
            .ok()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }

    fn class_id_for_owner(owner: &str) -> Option<u32> {
        match owner.trim().to_ascii_lowercase().as_str() {
            "mc-mods" => Some(6),
            "bukkit-plugins" => Some(5),
            "modpacks" => Some(4471),
            "texture-packs" => Some(12),
            "shaders" => Some(6552),
            "data-packs" => Some(6945),
            "worlds" => Some(17),
            _ => None,
        }
    }

    async fn resolve_mod(
        &self,
        owner: &str,
        repo: &str,
        api_key: &str,
    ) -> Result<CurseForgeMod, ProviderError> {
        if let Ok(mod_id) = repo.trim().parse::<u64>() {
            let url = format!("{}/mods/{mod_id}", self.api_base);
            let resp = self
                .client
                .get(&url)
                .header(USER_AGENT, MOD_USER_AGENT)
                .header(ACCEPT, "application/json")
                .header("x-api-key", api_key)
                .send()
                .await?;

            if !resp.status().is_success() {
                return Err(Self::handle_error_response(resp, repo).await);
            }

            let wrapped = resp.json::<CurseForgeDataResponse<CurseForgeMod>>().await?;
            return Ok(wrapped.data);
        }

        let encoded_slug = percent_encode_path_segment(repo);
        let class_id = Self::class_id_for_owner(owner);
        let urls = match class_id {
            Some(cid) => vec![
                format!(
                    "{}/mods/search?gameId={MINECRAFT_GAME_ID}&classId={cid}&slug={encoded_slug}",
                    self.api_base
                ),
                format!(
                    "{}/mods/search?gameId={MINECRAFT_GAME_ID}&slug={encoded_slug}",
                    self.api_base
                ),
            ],
            None => vec![format!(
                "{}/mods/search?gameId={MINECRAFT_GAME_ID}&slug={encoded_slug}",
                self.api_base
            )],
        };

        for url in urls {
            let resp = self
                .client
                .get(&url)
                .header(USER_AGENT, MOD_USER_AGENT)
                .header(ACCEPT, "application/json")
                .header("x-api-key", api_key)
                .send()
                .await?;

            if !resp.status().is_success() {
                return Err(Self::handle_error_response(resp, repo).await);
            }

            let wrapped = resp
                .json::<CurseForgeDataResponse<Vec<CurseForgeMod>>>()
                .await?;
            if let Some(found) = wrapped.data.into_iter().next() {
                return Ok(found);
            }
        }

        Err(ProviderError::NotFound(format!("{owner}/{repo}")))
    }
}

impl Default for CurseForgeProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for CurseForgeProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::CurseForge
    }

    async fn fetch_releases(
        &self,
        _base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError> {
        let api_key = Self::require_api_key(token)?;
        let project = self.resolve_mod(owner, repo, api_key).await?;

        let url = format!("{}/mods/{}/files?pageSize=50", self.api_base, project.id);
        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, MOD_USER_AGENT)
            .header(ACCEPT, "application/json")
            .header("x-api-key", api_key);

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

        let wrapped = response
            .json::<CurseForgeDataResponse<Vec<CurseForgeFile>>>()
            .await?;

        let website_url = project
            .links
            .and_then(|l| l.website_url)
            .filter(|u| !u.trim().is_empty())
            .unwrap_or_else(|| {
                let slug = project.slug.as_deref().unwrap_or(repo);
                format!(
                    "{DEFAULT_CURSEFORGE_BASE_URL}/minecraft/{}/{}",
                    owner,
                    percent_encode_path_segment(slug)
                )
            });

        let releases = wrapped
            .data
            .into_iter()
            .map(|f| map_curseforge_file(f, &website_url))
            .collect::<Vec<_>>();

        let project_type = project
            .class_id
            .and_then(map_curseforge_class_id)
            .map(ToOwned::to_owned)
            .or_else(|| infer_project_type_from_coords(&ProviderKind::CurseForge, owner));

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
        token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError> {
        let api_key = Self::require_api_key(token)?;
        let project = self.resolve_mod(owner, repo, api_key).await?;

        let url = format!("{}/mods/{}/description", self.api_base, project.id);
        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, MOD_USER_AGENT)
            .header(ACCEPT, "application/json")
            .header("x-api-key", api_key);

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
            let wrapped = response.json::<CurseForgeDataResponse<String>>().await?;
            if wrapped.data.trim().is_empty() {
                (project.summary.filter(|s| !s.trim().is_empty()), new_etag)
            } else {
                (Some(wrapped.data), new_etag)
            }
        } else if response.status() == StatusCode::NOT_FOUND {
            (project.summary.filter(|s| !s.trim().is_empty()), None)
        } else {
            return Err(Self::handle_error_response(response, &format!("{repo} README")).await);
        };

        let Some(body) = content else {
            return Ok(FetchReadmeResult::NotFound);
        };

        let html_url = project
            .links
            .and_then(|l| l.website_url)
            .filter(|u| !u.trim().is_empty())
            .unwrap_or_else(|| {
                let slug = project.slug.as_deref().unwrap_or(repo);
                format!(
                    "{DEFAULT_CURSEFORGE_BASE_URL}/minecraft/{}/{}",
                    owner,
                    percent_encode_path_segment(slug)
                )
            });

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

fn split_loaders_and_versions(raw_entries: &[String]) -> (Vec<String>, Vec<String>) {
    let mut loaders = BTreeSet::new();
    let mut game_versions = BTreeSet::new();

    for item in raw_entries {
        let trimmed = item.trim();
        if trimmed.is_empty() {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if KNOWN_LOADERS.contains(&lower.as_str()) {
            loaders.insert(lower);
        } else if lower == "client" || lower == "server" {
            continue;
        } else {
            game_versions.insert(trimmed.to_string());
        }
    }

    (
        loaders.into_iter().collect(),
        game_versions.into_iter().collect(),
    )
}

fn map_release_type(release_type: u8) -> (Option<String>, bool) {
    match release_type {
        1 => (Some("release".to_string()), false),
        2 => (Some("beta".to_string()), true),
        3 => (Some("alpha".to_string()), true),
        _ => (None, false),
    }
}

fn map_curseforge_file(file: CurseForgeFile, website_url: &str) -> ReleaseInfo {
    let (channel, prerelease) = map_release_type(file.release_type);
    let (loaders, game_versions) = split_loaders_and_versions(&file.game_versions);
    let file_page_url = format!("{}/files/{}", website_url.trim_end_matches('/'), file.id);

    // Respect CurseForge third-party download blocking: never construct CDN URLs when null.
    let (download_url, external_only) = match file.download_url.filter(|u| !u.trim().is_empty()) {
        Some(url) => (url, false),
        None => (file_page_url.clone(), true),
    };

    let sha1_digest = file
        .hashes
        .iter()
        .find(|h| h.algo == SHA1_ALGO_ID && !h.value.trim().is_empty())
        .map(|h| format!("sha1:{}", h.value.trim()));

    let tag_name = file
        .display_name
        .clone()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| file.file_name.clone());

    let asset = AssetInfo {
        id: file.id.to_string(),
        name: file.file_name,
        size: file.file_length,
        download_url,
        content_type: Some("application/java-archive".to_string()),
        download_count: file.download_count,
        digest: sha1_digest,
        external_only,
    };

    ReleaseInfo {
        id: file.id.to_string(),
        tag_name: tag_name.clone(),
        name: tag_name,
        body: None,
        html_url: file_page_url,
        published_at: file.file_date,
        prerelease,
        draft: false,
        assets: vec![asset],
        game_versions,
        loaders,
        channel,
    }
}

#[derive(Debug, Deserialize)]
struct CurseForgeDataResponse<T> {
    data: T,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeLinks {
    website_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeMod {
    id: u64,
    #[serde(default)]
    class_id: Option<u32>,
    slug: Option<String>,
    summary: Option<String>,
    links: Option<CurseForgeLinks>,
}

#[derive(Debug, Deserialize)]
struct CurseForgeHash {
    algo: u32,
    value: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeFile {
    id: u64,
    display_name: Option<String>,
    file_name: String,
    #[serde(default)]
    release_type: u8,
    file_date: Option<String>,
    #[serde(default)]
    file_length: u64,
    download_count: Option<u64>,
    download_url: Option<String>,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    hashes: Vec<CurseForgeHash>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn missing_api_key_returns_typed_error() {
        let provider = CurseForgeProvider::new();
        let rel_err = provider
            .fetch_releases(DEFAULT_CURSEFORGE_BASE_URL, "mc-mods", "jei", None, None)
            .await
            .expect_err("must require key");
        assert!(matches!(rel_err, ProviderError::MissingCurseForgeKey));

        let readme_err = provider
            .fetch_readme(
                DEFAULT_CURSEFORGE_BASE_URL,
                "mc-mods",
                "jei",
                None,
                Some("   "),
            )
            .await
            .expect_err("must require non-empty key");
        assert!(matches!(readme_err, ProviderError::MissingCurseForgeKey));
    }

    #[test]
    fn maps_blocked_download_as_external_only() {
        let json = r#"{
            "id": 5551234,
            "displayName": "JEI 19.21.0.247",
            "fileName": "jei-1.21.1-neoforge-19.21.0.247.jar",
            "releaseType": 1,
            "fileDate": "2026-10-10T10:00:00Z",
            "fileLength": 1400000,
            "downloadCount": 90000,
            "downloadUrl": null,
            "gameVersions": ["1.21.1", "NeoForge", "Client", "Server"],
            "hashes": [
                { "algo": 1, "value": "abc123sha1" }
            ]
        }"#;

        let raw: CurseForgeFile = serde_json::from_str(json).unwrap();
        let mapped = map_curseforge_file(raw, "https://www.curseforge.com/minecraft/mc-mods/jei");
        assert_eq!(mapped.channel.as_deref(), Some("release"));
        assert!(!mapped.prerelease);
        assert_eq!(mapped.loaders, vec!["neoforge"]);
        assert_eq!(mapped.game_versions, vec!["1.21.1"]);
        assert_eq!(mapped.assets.len(), 1);
        assert!(mapped.assets[0].external_only);
        assert_eq!(
            mapped.assets[0].download_url,
            "https://www.curseforge.com/minecraft/mc-mods/jei/files/5551234"
        );
        assert_eq!(mapped.assets[0].digest.as_deref(), Some("sha1:abc123sha1"));
    }

    #[test]
    fn maps_release_type_channels() {
        assert_eq!(map_release_type(1), (Some("release".to_string()), false));
        assert_eq!(map_release_type(2), (Some("beta".to_string()), true));
        assert_eq!(map_release_type(3), (Some("alpha".to_string()), true));
        assert_eq!(map_release_type(9), (None, false));
    }
}
