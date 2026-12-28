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

/// [`ReleaseProvider`] implementation for GitLab.com and self-hosted GitLab instances (REST API v4).
pub struct GitLabProvider {
    client: Client,
}

impl GitLabProvider {
    pub fn new() -> Self {
        let client = Client::builder().build().unwrap_or_default();
        Self { client }
    }

    fn apply_auth(req: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
        if let Some((name, value)) =
            token.and_then(|t| auth_header_for_provider(&ProviderKind::GitLab, t))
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
            .json::<GitLabErrorBody>()
            .await
            .map(|e| e.message)
            .unwrap_or_else(|_| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }

    async fn fetch_project_meta(
        &self,
        base: &str,
        encoded_project: &str,
        token: Option<&str>,
    ) -> (String, Option<String>) {
        let url = format!("{base}/api/v4/projects/{encoded_project}");
        let req = Self::apply_auth(
            self.client
                .get(&url)
                .header(USER_AGENT, USER_AGENT_VALUE)
                .header(ACCEPT, "application/json"),
            token,
        );

        let Ok(resp) = req.send().await else {
            return ("main".to_string(), None);
        };

        if !resp.status().is_success() {
            return ("main".to_string(), None);
        }

        match resp.json::<GitLabProjectMeta>().await {
            Ok(meta) => {
                let branch = meta
                    .default_branch
                    .filter(|b| !b.trim().is_empty())
                    .unwrap_or_else(|| "main".to_string());
                (branch, meta.readme_url)
            }
            Err(_) => ("main".to_string(), None),
        }
    }
}

impl Default for GitLabProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for GitLabProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::GitLab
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
        let project_path = format!("{owner}/{repo}");
        let encoded_project = percent_encode_path_segment(&project_path);
        let url = format!("{base}/api/v4/projects/{encoded_project}/releases");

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
            return Err(Self::handle_error_response(response, &project_path).await);
        }

        let new_etag = response
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToOwned::to_owned);

        let gl_releases = response.json::<Vec<GitLabRelease>>().await?;
        let releases = gl_releases
            .into_iter()
            .map(|r| map_gitlab_release(r, base, owner, repo))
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
        let project_path = format!("{owner}/{repo}");
        let encoded_project = percent_encode_path_segment(&project_path);

        let (branch, readme_url) = self.fetch_project_meta(base, &encoded_project, token).await;
        let detected_path = readme_url
            .as_deref()
            .and_then(extract_readme_path_from_url)
            .map(ToOwned::to_owned);

        let candidates: Vec<String> = match detected_path {
            Some(p) => vec![p],
            None => vec!["README.md".to_string(), "readme.md".to_string()],
        };

        let encoded_branch = percent_encode_path_segment(&branch);
        for candidate in candidates {
            let encoded_path = percent_encode_path_segment(&candidate);
            let url = format!(
                "{base}/api/v4/projects/{encoded_project}/repository/files/{encoded_path}?ref={encoded_branch}"
            );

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
                return Ok(FetchReadmeResult::NotModified);
            }

            if response.status() == StatusCode::NOT_FOUND {
                continue;
            }

            if !response.status().is_success() {
                return Err(Self::handle_error_response(
                    response,
                    &format!("{project_path} README"),
                )
                .await);
            }

            let new_etag = response
                .headers()
                .get(ETAG)
                .and_then(|v| v.to_str().ok())
                .map(ToOwned::to_owned);

            let payload = response.json::<GitLabFileResponse>().await?;
            let content = match payload.encoding.as_deref() {
                Some("base64") => {
                    let bytes =
                        decode_base64(&payload.content).map_err(|msg| ProviderError::ApiError {
                            status: 200,
                            message: format!("No se pudo decodificar el README en base64: {msg}"),
                        })?;
                    String::from_utf8_lossy(&bytes).into_owned()
                }
                _ => payload.content,
            };

            let file_path = payload.file_path.unwrap_or(candidate);
            let resolved_ref = payload.r#ref.unwrap_or(branch);
            let download_url = format!("{base}/{owner}/{repo}/-/raw/{resolved_ref}/{file_path}");
            let html_url = readme_url.clone().unwrap_or_else(|| {
                format!("{base}/{owner}/{repo}/-/blob/{resolved_ref}/{file_path}")
            });

            return Ok(FetchReadmeResult::Found(ReadmeInfo {
                content,
                html_url: Some(html_url),
                download_url: Some(download_url),
                path: Some(file_path),
                etag: new_etag,
                fetched_at: Some(Utc::now().to_rfc3339()),
            }));
        }

        Ok(FetchReadmeResult::NotFound)
    }
}

fn extract_readme_path_from_url(readme_url: &str) -> Option<&str> {
    let (_, after_blob) = readme_url.split_once("/-/blob/")?;
    let (_, path) = after_blob.split_once('/')?;
    if path.trim().is_empty() {
        None
    } else {
        Some(path.trim_matches('/'))
    }
}

fn map_gitlab_release(release: GitLabRelease, base: &str, owner: &str, repo: &str) -> ReleaseInfo {
    let fallback_name = release.tag_name.clone();
    let html_url = release
        .links
        .and_then(|l| l.self_url)
        .filter(|u| !u.trim().is_empty())
        .unwrap_or_else(|| format!("{base}/{owner}/{repo}/-/releases/{}", release.tag_name));

    let mut assets: Vec<AssetInfo> = Vec::new();
    if let Some(gl_assets) = release.assets {
        if !gl_assets.links.is_empty() {
            for link in gl_assets.links {
                let download_url = link
                    .direct_asset_url
                    .filter(|u| !u.trim().is_empty())
                    .unwrap_or(link.url);
                assets.push(AssetInfo {
                    id: link.id.to_string(),
                    name: link.name,
                    size: 0,
                    download_url,
                    content_type: link.link_type,
                    download_count: None,
                    digest: None,
                    external_only: false,
                });
            }
        } else {
            for (idx, source) in gl_assets.sources.into_iter().enumerate() {
                assets.push(AssetInfo {
                    id: format!("{}-src-{idx}", release.tag_name),
                    name: format!("{}-{}.{}", repo, release.tag_name, source.format),
                    size: 0,
                    download_url: source.url,
                    content_type: Some(source.format),
                    download_count: None,
                    digest: None,
                    external_only: false,
                });
            }
        }
    }

    ReleaseInfo {
        id: release.tag_name.clone(),
        tag_name: release.tag_name,
        name: release
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(fallback_name),
        body: release.description,
        html_url,
        published_at: release.released_at.or(release.created_at),
        prerelease: release.upcoming_release,
        draft: false,
        assets,
        game_versions: Vec::new(),
        loaders: Vec::new(),
        channel: None,
    }
}

#[derive(Debug, Deserialize)]
struct GitLabErrorBody {
    message: String,
}

#[derive(Debug, Deserialize)]
struct GitLabProjectMeta {
    default_branch: Option<String>,
    readme_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitLabFileResponse {
    file_path: Option<String>,
    r#ref: Option<String>,
    encoding: Option<String>,
    content: String,
}

#[derive(Debug, Deserialize)]
struct GitLabReleaseLinks {
    #[serde(rename = "self")]
    self_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitLabAssetLink {
    id: u64,
    name: String,
    url: String,
    direct_asset_url: Option<String>,
    link_type: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitLabAssetSource {
    format: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct GitLabReleaseAssets {
    #[serde(default)]
    links: Vec<GitLabAssetLink>,
    #[serde(default)]
    sources: Vec<GitLabAssetSource>,
}

#[derive(Debug, Deserialize)]
struct GitLabRelease {
    tag_name: String,
    name: Option<String>,
    description: Option<String>,
    released_at: Option<String>,
    created_at: Option<String>,
    #[serde(default)]
    upcoming_release: bool,
    #[serde(rename = "_links")]
    links: Option<GitLabReleaseLinks>,
    assets: Option<GitLabReleaseAssets>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_gitlab_release_links_preferring_direct_asset_url() {
        let json = r#"{
            "tag_name": "v1.5.0",
            "name": "Version 1.5.0",
            "description": "Notes here",
            "released_at": "2026-11-01T10:00:00Z",
            "_links": { "self": "https://gitlab.com/org/app/-/releases/v1.5.0" },
            "assets": {
                "links": [
                    {
                        "id": 9,
                        "name": "app.zip",
                        "url": "https://gitlab.com/org/app/-/jobs/1/artifacts/file/app.zip",
                        "direct_asset_url": "https://gitlab.com/org/app/-/releases/v1.5.0/downloads/app.zip",
                        "link_type": "package"
                    }
                ],
                "sources": []
            }
        }"#;

        let raw: GitLabRelease = serde_json::from_str(json).unwrap();
        let mapped = map_gitlab_release(raw, "https://gitlab.com", "org", "app");
        assert_eq!(mapped.tag_name, "v1.5.0");
        assert_eq!(mapped.body.as_deref(), Some("Notes here"));
        assert_eq!(mapped.assets.len(), 1);
        assert_eq!(
            mapped.assets[0].download_url,
            "https://gitlab.com/org/app/-/releases/v1.5.0/downloads/app.zip"
        );
    }

    #[test]
    fn falls_back_to_gitlab_sources_when_links_empty() {
        let json = r#"{
            "tag_name": "v1.0.0",
            "name": null,
            "description": null,
            "created_at": "2026-09-01T00:00:00Z",
            "assets": {
                "links": [],
                "sources": [
                    {
                        "format": "zip",
                        "url": "https://gitlab.com/org/app/-/archive/v1.0.0/app-v1.0.0.zip"
                    }
                ]
            }
        }"#;

        let raw: GitLabRelease = serde_json::from_str(json).unwrap();
        let mapped = map_gitlab_release(raw, "https://gitlab.com", "org", "app");
        assert_eq!(mapped.name, "v1.0.0");
        assert_eq!(mapped.assets.len(), 1);
        assert_eq!(mapped.assets[0].name, "app-v1.0.0.zip");
    }

    #[test]
    fn extracts_readme_path_from_gitlab_readme_url() {
        assert_eq!(
            extract_readme_path_from_url(
                "https://gitlab.com/org/sub/app/-/blob/main/docs/README.md"
            ),
            Some("docs/README.md")
        );
        assert_eq!(
            extract_readme_path_from_url("https://gitlab.com/org/app"),
            None
        );
    }
}
