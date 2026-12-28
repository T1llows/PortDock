use async_trait::async_trait;
use chrono::Utc;
use reqwest::header::{ACCEPT, ETAG, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Deserialize;

use super::{
    auth_header_for_provider, decode_base64, percent_encode_path_segment, AssetInfo,
    FetchReadmeResult, FetchReleasesResult, ProviderError, ProviderKind, ReadmeInfo, ReleaseInfo,
    ReleaseProvider,
};

const USER_AGENT_VALUE: &str = concat!("PortDock/", env!("CARGO_PKG_VERSION"));

/// [`ReleaseProvider`] implementation for Gitea, Forgejo, and Codeberg instances.
pub struct GiteaProvider {
    client: Client,
}

impl GiteaProvider {
    pub fn new() -> Self {
        let client = Client::builder().build().unwrap_or_default();
        Self { client }
    }

    fn apply_auth(req: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
        if let Some((name, value)) =
            token.and_then(|t| auth_header_for_provider(&ProviderKind::Gitea, t))
        {
            req.header(name, value)
        } else {
            req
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
            .json::<GiteaErrorBody>()
            .await
            .map(|e| e.message)
            .unwrap_or_else(|_| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }

    async fn fetch_default_branch(
        &self,
        base: &str,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> String {
        let url = format!("{base}/api/v1/repos/{owner}/{repo}");
        let req = Self::apply_auth(
            self.client
                .get(&url)
                .header(USER_AGENT, USER_AGENT_VALUE)
                .header(ACCEPT, "application/json"),
            token,
        );

        let Ok(resp) = req.send().await else {
            return "main".to_string();
        };

        if !resp.status().is_success() {
            return "main".to_string();
        }

        resp.json::<GiteaRepoMeta>()
            .await
            .ok()
            .and_then(|m| m.default_branch)
            .filter(|b| !b.trim().is_empty())
            .unwrap_or_else(|| "main".to_string())
    }

    async fn find_readme_filename(
        &self,
        base: &str,
        owner: &str,
        repo: &str,
        token: Option<&str>,
    ) -> Result<Option<String>, ProviderError> {
        let url = format!("{base}/api/v1/repos/{owner}/{repo}/contents");
        let req = Self::apply_auth(
            self.client
                .get(&url)
                .header(USER_AGENT, USER_AGENT_VALUE)
                .header(ACCEPT, "application/json"),
            token,
        );

        let resp = req.send().await?;
        if resp.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        if !resp.status().is_success() {
            return Err(
                Self::handle_error_response(resp, &format!("{owner}/{repo} contents")).await,
            );
        }

        let entries = resp.json::<Vec<GiteaContentEntry>>().await?;
        Ok(pick_readme_entry(&entries).map(ToOwned::to_owned))
    }
}

impl Default for GiteaProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for GiteaProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::Gitea
    }

    async fn fetch_releases(
        &self,
        base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError> {
        let base = base_url.trim_end_matches('/');
        let url = format!("{base}/api/v1/repos/{owner}/{repo}/releases");

        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .header(ACCEPT, "application/json");

        if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header(IF_NONE_MATCH, tag);
        }

        req = Self::apply_auth(req, token);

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

        let gitea_releases = response.json::<Vec<GiteaRelease>>().await?;
        let releases = gitea_releases
            .into_iter()
            .map(|r| map_gitea_release(r, base, owner, repo))
            .collect::<Vec<_>>();

        Ok(FetchReleasesResult::Modified {
            releases,
            etag: new_etag,
            project_type: None,
        })
    }

    async fn fetch_readme(
        &self,
        base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError> {
        let base = base_url.trim_end_matches('/');
        let primary_url = format!("{base}/api/v1/repos/{owner}/{repo}/contents/README.md");

        let mut req = self
            .client
            .get(&primary_url)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .header(ACCEPT, "application/json");

        if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header(IF_NONE_MATCH, tag);
        }

        req = Self::apply_auth(req, token);

        let mut response = req.send().await?;

        if response.status() == StatusCode::NOT_MODIFIED {
            return Ok(FetchReadmeResult::NotModified);
        }

        if response.status() == StatusCode::NOT_FOUND {
            let Some(found_name) = self.find_readme_filename(base, owner, repo, token).await?
            else {
                return Ok(FetchReadmeResult::NotFound);
            };

            let encoded = percent_encode_path_segment(&found_name);
            let fallback_url = format!("{base}/api/v1/repos/{owner}/{repo}/contents/{encoded}");
            let mut fallback_req = self
                .client
                .get(&fallback_url)
                .header(USER_AGENT, USER_AGENT_VALUE)
                .header(ACCEPT, "application/json");

            if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
                fallback_req = fallback_req.header(IF_NONE_MATCH, tag);
            }

            fallback_req = Self::apply_auth(fallback_req, token);
            response = fallback_req.send().await?;

            if response.status() == StatusCode::NOT_MODIFIED {
                return Ok(FetchReadmeResult::NotModified);
            }
            if response.status() == StatusCode::NOT_FOUND {
                return Ok(FetchReadmeResult::NotFound);
            }
        }

        if !response.status().is_success() {
            return Err(
                Self::handle_error_response(response, &format!("{owner}/{repo} README")).await,
            );
        }

        let new_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);

        let payload = response.json::<GiteaContentFile>().await?;
        let raw_content = payload.content.unwrap_or_default();
        let content = match payload.encoding.as_deref() {
            Some("base64") => {
                let bytes = decode_base64(&raw_content).map_err(|msg| ProviderError::ApiError {
                    status: 200,
                    message: format!("No se pudo decodificar el README en base64: {msg}"),
                })?;
                String::from_utf8_lossy(&bytes).into_owned()
            }
            _ => raw_content,
        };

        let file_path = payload
            .path
            .clone()
            .or_else(|| payload.name.clone())
            .unwrap_or_else(|| "README.md".to_string());

        let (download_url, html_url) = match (payload.download_url, payload.html_url) {
            (Some(dl), html) => {
                let fallback_html = html
                    .or_else(|| Some(format!("{base}/{owner}/{repo}/src/branch/main/{file_path}")));
                (Some(dl), fallback_html)
            }
            (None, html) => {
                let branch = self.fetch_default_branch(base, owner, repo, token).await;
                let dl = build_raw_readme_url(base, owner, repo, &branch, &file_path);
                let fallback_html = html.or_else(|| {
                    Some(format!(
                        "{base}/{owner}/{repo}/src/branch/{branch}/{file_path}"
                    ))
                });
                (Some(dl), fallback_html)
            }
        };

        Ok(FetchReadmeResult::Found(ReadmeInfo {
            content,
            html_url,
            download_url,
            path: Some(file_path),
            etag: new_etag,
            fetched_at: Some(Utc::now().to_rfc3339()),
        }))
    }
}

fn build_raw_readme_url(base: &str, owner: &str, repo: &str, branch: &str, path: &str) -> String {
    format!(
        "{}/{owner}/{repo}/raw/branch/{branch}/{}",
        base.trim_end_matches('/'),
        path.trim_start_matches('/')
    )
}

fn pick_readme_entry(entries: &[GiteaContentEntry]) -> Option<&str> {
    let priorities = ["readme.md", "readme.markdown", "readme.txt", "readme"];
    for target in priorities {
        if let Some(found) = entries
            .iter()
            .find(|e| e.kind.as_deref() == Some("file") && e.name.eq_ignore_ascii_case(target))
        {
            return Some(found.name.as_str());
        }
    }
    None
}

fn map_gitea_release(release: GiteaRelease, base: &str, owner: &str, repo: &str) -> ReleaseInfo {
    let fallback_name = release.tag_name.clone();
    let html_url = release
        .html_url
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| format!("{base}/{owner}/{repo}/releases/tag/{}", release.tag_name));

    ReleaseInfo {
        id: release.id.to_string(),
        tag_name: release.tag_name,
        name: release
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(fallback_name),
        body: release.body,
        html_url,
        published_at: release.published_at.or(release.created_at),
        prerelease: release.prerelease,
        draft: release.draft,
        assets: release.assets.into_iter().map(AssetInfo::from).collect(),
        game_versions: Vec::new(),
        loaders: Vec::new(),
        channel: None,
    }
}

#[derive(Debug, Deserialize)]
struct GiteaErrorBody {
    message: String,
}

#[derive(Debug, Deserialize)]
struct GiteaRepoMeta {
    default_branch: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GiteaContentEntry {
    name: String,
    #[serde(rename = "type")]
    kind: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GiteaContentFile {
    name: Option<String>,
    path: Option<String>,
    content: Option<String>,
    encoding: Option<String>,
    html_url: Option<String>,
    download_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GiteaAsset {
    id: u64,
    name: String,
    #[serde(default)]
    size: u64,
    browser_download_url: String,
    #[serde(default)]
    download_count: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GiteaRelease {
    id: u64,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    created_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GiteaAsset>,
}

impl From<GiteaAsset> for AssetInfo {
    fn from(asset: GiteaAsset) -> Self {
        Self {
            id: asset.id.to_string(),
            name: asset.name,
            size: asset.size,
            download_url: asset.browser_download_url,
            content_type: None,
            download_count: asset.download_count,
            digest: None,
            external_only: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_gitea_release_and_assets() {
        let json = r#"{
            "id": 42,
            "tag_name": "v2.0.0",
            "name": "",
            "body": "Release notes",
            "html_url": "https://codeberg.org/dev/app/releases/tag/v2.0.0",
            "published_at": "2026-10-01T12:00:00Z",
            "prerelease": false,
            "draft": false,
            "assets": [
                {
                    "id": 7,
                    "name": "app-windows.zip",
                    "size": 123456,
                    "browser_download_url": "https://codeberg.org/dev/app/releases/download/v2.0.0/app-windows.zip",
                    "download_count": 99
                }
            ]
        }"#;

        let raw: GiteaRelease = serde_json::from_str(json).unwrap();
        let mapped = map_gitea_release(raw, "https://codeberg.org", "dev", "app");
        assert_eq!(mapped.id, "42");
        assert_eq!(mapped.name, "v2.0.0");
        assert_eq!(mapped.assets.len(), 1);
        assert_eq!(mapped.assets[0].name, "app-windows.zip");
        assert_eq!(mapped.assets[0].size, 123456);
        assert_eq!(
            mapped.assets[0].download_url,
            "https://codeberg.org/dev/app/releases/download/v2.0.0/app-windows.zip"
        );
    }

    #[test]
    fn picks_readme_case_insensitively() {
        let entries = vec![
            GiteaContentEntry {
                name: "Cargo.toml".to_string(),
                kind: Some("file".to_string()),
            },
            GiteaContentEntry {
                name: "readme.MD".to_string(),
                kind: Some("file".to_string()),
            },
        ];
        assert_eq!(pick_readme_entry(&entries), Some("readme.MD"));
    }

    #[test]
    fn builds_raw_readme_url_for_gitea() {
        assert_eq!(
            build_raw_readme_url(
                "https://codeberg.org/",
                "owner",
                "repo",
                "main",
                "README.md"
            ),
            "https://codeberg.org/owner/repo/raw/branch/main/README.md"
        );
    }
}
