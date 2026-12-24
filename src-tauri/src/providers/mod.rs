pub mod github;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::str::FromStr;
use std::sync::Arc;
use thiserror::Error;

/// Supported release hosting platforms.
/// New providers (GitLab, Codeberg/Gitea, etc.) can be added here and
/// registered in [`ProviderRegistry`].
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    GitHub,
}

impl fmt::Display for ProviderKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ProviderKind::GitHub => write!(f, "github"),
        }
    }
}

impl FromStr for ProviderKind {
    type Err = ProviderError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "github" | "gh" => Ok(ProviderKind::GitHub),
            other => Err(ProviderError::UnsupportedProvider(other.to_string())),
        }
    }
}

/// Normalized repository coordinates.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoRef {
    pub owner: String,
    pub repo: String,
}

/// Platform-agnostic representation of a downloadable release asset.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetInfo {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub download_url: String,
    pub content_type: Option<String>,
    pub download_count: Option<u64>,
}

/// Platform-agnostic representation of a repository release.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseInfo {
    pub id: String,
    pub tag_name: String,
    pub name: String,
    pub body: Option<String>,
    pub html_url: String,
    pub published_at: Option<String>,
    pub prerelease: bool,
    pub draft: bool,
    pub assets: Vec<AssetInfo>,
}

/// Platform-agnostic representation of a repository README.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadmeInfo {
    pub content: String,
    pub html_url: Option<String>,
    #[serde(default)]
    pub download_url: Option<String>,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub etag: Option<String>,
    #[serde(default)]
    pub fetched_at: Option<String>,
}

/// Outcome of fetching a repository README with optional conditional caching (`ETag`).
#[derive(Debug, Clone)]
pub enum FetchReadmeResult {
    Found(ReadmeInfo),
    NotFound,
    NotModified,
}

/// Outcome of fetching releases with optional conditional caching (`ETag`).
#[derive(Debug, Clone)]
pub enum FetchReleasesResult {
    Modified {
        releases: Vec<ReleaseInfo>,
        etag: Option<String>,
    },
    NotModified,
}

/// Errors produced by [`ReleaseProvider`] implementations and repository parsing.
#[derive(Debug, Error)]
pub enum ProviderError {
    #[error("Error de red HTTP: {0}")]
    Http(#[from] reqwest::Error),

    #[error("Límite de peticiones alcanzado (rate limit).{}", .reset_at.as_deref().map(|r| format!(" Reinicio: {r}")).unwrap_or_default())]
    RateLimited { reset_at: Option<String> },

    #[error("No autorizado (401). Verifica tu token de acceso.")]
    Unauthorized,

    #[error("Repositorio o recurso no encontrado: {0}")]
    NotFound(String),

    #[error("Error de la API ({status}): {message}")]
    ApiError { status: u16, message: String },

    #[error("Formato de repositorio inválido: {0}")]
    InvalidRepository(String),

    #[error("Proveedor no soportado todavía: {0}")]
    UnsupportedProvider(String),
}

/// Extensible interface for fetching releases and README content from any Git host.
#[async_trait]
pub trait ReleaseProvider: Send + Sync {
    /// Returns the provider identifier handled by this implementation.
    fn kind(&self) -> ProviderKind;

    /// Fetches repository releases using optional `ETag` (`If-None-Match`) caching
    /// and an optional Personal Access Token.
    async fn fetch_releases(
        &self,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError>;

    /// Fetches the repository README in Markdown format with metadata and optional
    /// `ETag` (`If-None-Match`) caching.
    async fn fetch_readme(
        &self,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReadmeResult, ProviderError>;
}

/// Registry holding active [`ReleaseProvider`] implementations.
pub struct ProviderRegistry {
    providers: HashMap<ProviderKind, Arc<dyn ReleaseProvider>>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        let mut providers: HashMap<ProviderKind, Arc<dyn ReleaseProvider>> = HashMap::new();
        let github: Arc<dyn ReleaseProvider> = Arc::new(github::GitHubProvider::new());
        providers.insert(github.kind(), github);
        Self { providers }
    }

    pub fn get(&self, kind: &ProviderKind) -> Result<Arc<dyn ReleaseProvider>, ProviderError> {
        self.providers
            .get(kind)
            .cloned()
            .ok_or_else(|| ProviderError::UnsupportedProvider(kind.to_string()))
    }
}

impl Default for ProviderRegistry {
    fn default() -> Self {
        Self::new()
    }
}

/// Parses either `owner/repo` or a full repository URL (e.g.
/// `https://github.com/owner/repo`, `https://github.com/owner/repo.git`,
/// `https://github.com/owner/repo/releases`) into a normalized `(ProviderKind, RepoRef)`.
pub fn parse_repo_input(
    input: &str,
    explicit_provider: Option<&str>,
) -> Result<(ProviderKind, RepoRef), ProviderError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(ProviderError::InvalidRepository(
            "La entrada no puede estar vacía".to_string(),
        ));
    }

    let default_provider = match explicit_provider {
        Some(p) if !p.trim().is_empty() => ProviderKind::from_str(p)?,
        _ => ProviderKind::GitHub,
    };

    // Strip URL scheme if present.
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);

    // Strip optional www. prefix.
    let normalized = without_scheme
        .strip_prefix("www.")
        .unwrap_or(without_scheme)
        .trim_end_matches('/');

    // Strip query string or fragment if any.
    let normalized = normalized
        .split(['?', '#'])
        .next()
        .unwrap_or(normalized)
        .trim_end_matches('/');

    let (provider, path_part) = if let Some(rest) = normalized.strip_prefix("github.com/") {
        (ProviderKind::GitHub, rest)
    } else if normalized.contains('.') {
        // Reject unknown hosts when a domain-like prefix is supplied, unless it matches owner/repo.
        let first_seg = normalized.split('/').next().unwrap_or("");
        if first_seg.contains('.') && normalized.contains('/') {
            return Err(ProviderError::UnsupportedProvider(first_seg.to_string()));
        }
        (default_provider, normalized)
    } else {
        (default_provider, normalized)
    };

    let segments: Vec<&str> = path_part
        .split('/')
        .filter(|s| !s.trim().is_empty())
        .collect();

    if segments.len() < 2 {
        return Err(ProviderError::InvalidRepository(
            "Usa el formato 'owner/repo' o una URL completa de GitHub".to_string(),
        ));
    }

    let owner = segments[0].trim();
    let repo_raw = segments[1].trim();
    let repo = repo_raw.strip_suffix(".git").unwrap_or(repo_raw);

    if !is_valid_segment(owner) || !is_valid_segment(repo) {
        return Err(ProviderError::InvalidRepository(format!(
            "'{owner}/{repo}' contiene caracteres no válidos"
        )));
    }

    Ok((
        provider,
        RepoRef {
            owner: owner.to_string(),
            repo: repo.to_string(),
        },
    ))
}

fn is_valid_segment(seg: &str) -> bool {
    !seg.is_empty()
        && seg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && seg != "."
        && seg != ".."
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_shorthand_owner_repo() {
        let (provider, r) = parse_repo_input("tauri-apps/tauri", None).unwrap();
        assert_eq!(provider, ProviderKind::GitHub);
        assert_eq!(r.owner, "tauri-apps");
        assert_eq!(r.repo, "tauri");
    }

    #[test]
    fn parses_full_github_url_with_git_suffix() {
        let (provider, r) =
            parse_repo_input("https://github.com/rust-lang/rust.git", None).unwrap();
        assert_eq!(provider, ProviderKind::GitHub);
        assert_eq!(r.owner, "rust-lang");
        assert_eq!(r.repo, "rust");
    }

    #[test]
    fn parses_releases_url() {
        let (provider, r) =
            parse_repo_input("https://github.com/owner/my-port/releases/latest", None).unwrap();
        assert_eq!(provider, ProviderKind::GitHub);
        assert_eq!(r.owner, "owner");
        assert_eq!(r.repo, "my-port");
    }

    #[test]
    fn rejects_invalid_inputs() {
        assert!(parse_repo_input("", None).is_err());
        assert!(parse_repo_input("just-a-name", None).is_err());
        assert!(parse_repo_input("https://gitlab.com/owner/repo", None).is_err());
        assert!(parse_repo_input("../repo", None).is_err());
        assert!(parse_repo_input("owner/bad repo", None).is_err());
    }

    #[test]
    fn parses_www_http_and_strips_query_and_fragment() {
        let (provider, r) =
            parse_repo_input("http://www.github.com/my-org/my-port/?tab=readme#top", None).unwrap();
        assert_eq!(provider, ProviderKind::GitHub);
        assert_eq!(r.owner, "my-org");
        assert_eq!(r.repo, "my-port");
    }
}
