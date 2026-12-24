use async_trait::async_trait;
use chrono::{DateTime, Utc};
use reqwest::header::{AUTHORIZATION, ETAG, IF_NONE_MATCH, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::Deserialize;

use super::{
    AssetInfo, FetchReadmeResult, FetchReleasesResult, ProviderError, ProviderKind, ReadmeInfo,
    ReleaseInfo, ReleaseProvider,
};

const DEFAULT_GITHUB_API_BASE: &str = "https://api.github.com";
const USER_AGENT_VALUE: &str = "PortDock/0.1.0";
const GITHUB_API_VERSION: &str = "2022-11-28";

/// [`ReleaseProvider`] implementation for the GitHub REST API v3.
/// Supports conditional requests via `ETag` / `If-None-Match` so `304 Not Modified`
/// responses do not consume GitHub API rate limit quota.
pub struct GitHubProvider {
    client: Client,
    api_base: String,
}

impl GitHubProvider {
    pub fn new() -> Self {
        Self::with_api_base(DEFAULT_GITHUB_API_BASE)
    }

    pub fn with_api_base(api_base: impl Into<String>) -> Self {
        let client = Client::builder()
            .build()
            .expect("failed to build reqwest client");
        Self {
            client,
            api_base: api_base.into().trim_end_matches('/').to_string(),
        }
    }

    fn apply_auth(req: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
        if let Some(t) = token.map(str::trim).filter(|t| !t.is_empty()) {
            req.header(AUTHORIZATION, format!("Bearer {t}"))
        } else {
            req
        }
    }

    fn map_rate_limit_reset(headers: &reqwest::header::HeaderMap) -> Option<String> {
        let raw = headers.get("x-ratelimit-reset")?.to_str().ok()?;
        let timestamp = raw.parse::<i64>().ok()?;
        DateTime::<Utc>::from_timestamp(timestamp, 0).map(|dt| dt.to_rfc3339())
    }

    async fn handle_error_response(response: reqwest::Response, context: &str) -> ProviderError {
        let status = response.status();
        let headers = response.headers().clone();

        if status == StatusCode::UNAUTHORIZED {
            return ProviderError::Unauthorized;
        }

        if status == StatusCode::FORBIDDEN {
            let remaining = headers
                .get("x-ratelimit-remaining")
                .and_then(|v| v.to_str().ok());
            if remaining == Some("0") {
                return ProviderError::RateLimited {
                    reset_at: Self::map_rate_limit_reset(&headers),
                };
            }
        }

        if status == StatusCode::NOT_FOUND {
            return ProviderError::NotFound(context.to_string());
        }

        let message = response
            .json::<GitHubErrorBody>()
            .await
            .map(|e| e.message)
            .unwrap_or_else(|_| status.to_string());

        ProviderError::ApiError {
            status: status.as_u16(),
            message,
        }
    }
}

impl Default for GitHubProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl ReleaseProvider for GitHubProvider {
    fn kind(&self) -> ProviderKind {
        ProviderKind::GitHub
    }

    async fn fetch_releases(
        &self,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError> {
        let url = format!("{}/repos/{owner}/{repo}/releases", self.api_base);

        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION);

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

        let gh_releases = response.json::<Vec<GitHubRelease>>().await?;
        let releases = gh_releases
            .into_iter()
            .map(ReleaseInfo::from)
            .collect::<Vec<_>>();

        Ok(FetchReleasesResult::Modified {
            releases,
            etag: new_etag,
        })
    }

    async fn fetch_readme(
        &self,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError> {
        let url = format!("{}/repos/{owner}/{repo}/readme", self.api_base);

        let mut req = self
            .client
            .get(&url)
            .header(USER_AGENT, USER_AGENT_VALUE)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION);

        if let Some(tag) = etag.map(str::trim).filter(|s| !s.is_empty()) {
            req = req.header(IF_NONE_MATCH, tag);
        }

        req = Self::apply_auth(req, token);

        let response = req.send().await?;

        if response.status() == StatusCode::NOT_MODIFIED {
            return Ok(FetchReadmeResult::NotModified);
        }

        if response.status() == StatusCode::NOT_FOUND {
            return Ok(FetchReadmeResult::NotFound);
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

        let payload = response.json::<GitHubReadmeResponse>().await?;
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

        Ok(FetchReadmeResult::Found(ReadmeInfo {
            content,
            html_url: payload.html_url,
            download_url: payload.download_url,
            path: payload.path,
            etag: new_etag,
            fetched_at: Some(Utc::now().to_rfc3339()),
        }))
    }
}

/// Decodes standard Base64 ignoring ASCII whitespace (as returned by GitHub's README API).
fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn val(b: u8) -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }

    let cleaned: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();

    if cleaned.is_empty() {
        return Ok(Vec::new());
    }

    if !cleaned.len().is_multiple_of(4) {
        return Err("longitud base64 inválida".to_string());
    }

    let mut out = Vec::with_capacity((cleaned.len() / 4) * 3);
    for chunk in cleaned.as_chunks::<4>().0 {
        let a = val(chunk[0]).ok_or_else(|| "carácter base64 inválido".to_string())?;
        let b = val(chunk[1]).ok_or_else(|| "carácter base64 inválido".to_string())?;
        out.push((a << 2) | (b >> 4));

        if chunk[2] != b'=' {
            let c = val(chunk[2]).ok_or_else(|| "carácter base64 inválido".to_string())?;
            out.push((b << 4) | (c >> 2));

            if chunk[3] != b'=' {
                let d = val(chunk[3]).ok_or_else(|| "carácter base64 inválido".to_string())?;
                out.push((c << 6) | d);
            }
        } else if chunk[3] != b'=' {
            return Err("padding base64 inválido".to_string());
        }
    }

    Ok(out)
}

#[derive(Debug, Deserialize)]
struct GitHubReadmeResponse {
    content: String,
    encoding: Option<String>,
    html_url: Option<String>,
    download_url: Option<String>,
    path: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubErrorBody {
    message: String,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    id: u64,
    name: String,
    size: u64,
    browser_download_url: String,
    content_type: Option<String>,
    download_count: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    id: u64,
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    prerelease: bool,
    draft: bool,
    assets: Vec<GitHubAsset>,
}

impl From<GitHubAsset> for AssetInfo {
    fn from(asset: GitHubAsset) -> Self {
        Self {
            id: asset.id.to_string(),
            name: asset.name,
            size: asset.size,
            download_url: asset.browser_download_url,
            content_type: asset.content_type,
            download_count: asset.download_count,
        }
    }
}

impl From<GitHubRelease> for ReleaseInfo {
    fn from(release: GitHubRelease) -> Self {
        let fallback_name = release.tag_name.clone();
        Self {
            id: release.id.to_string(),
            tag_name: release.tag_name,
            name: release
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or(fallback_name),
            body: release.body,
            html_url: release.html_url,
            published_at: release.published_at,
            prerelease: release.prerelease,
            draft: release.draft,
            assets: release.assets.into_iter().map(AssetInfo::from).collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_base64_with_newlines_and_padding() {
        let encoded = "IyBQb3J0RG9jawo=\n";
        let decoded = String::from_utf8(decode_base64(encoded).unwrap()).unwrap();
        assert_eq!(decoded, "# PortDock\n");
    }

    #[test]
    fn decodes_base64_empty_input() {
        assert_eq!(decode_base64("  \n ").unwrap(), Vec::<u8>::new());
    }

    #[test]
    fn rejects_invalid_base64() {
        assert!(decode_base64("abc").is_err());
        assert!(decode_base64("ab=c").is_err());
        assert!(decode_base64("ab$d").is_err());
    }
}
