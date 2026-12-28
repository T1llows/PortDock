pub mod gitea;
pub mod github;
pub mod gitlab;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;
use std::str::FromStr;
use std::sync::Arc;
use thiserror::Error;

pub const DEFAULT_GITHUB_BASE_URL: &str = "https://github.com";
pub const DEFAULT_CODEBERG_BASE_URL: &str = "https://codeberg.org";
pub const DEFAULT_GITLAB_BASE_URL: &str = "https://gitlab.com";

/// Supported release hosting platforms.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    GitHub,
    Gitea,
    GitLab,
}

impl ProviderKind {
    pub fn default_base_url(&self) -> &'static str {
        match self {
            ProviderKind::GitHub => DEFAULT_GITHUB_BASE_URL,
            ProviderKind::Gitea => DEFAULT_CODEBERG_BASE_URL,
            ProviderKind::GitLab => DEFAULT_GITLAB_BASE_URL,
        }
    }
}

impl fmt::Display for ProviderKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ProviderKind::GitHub => write!(f, "github"),
            ProviderKind::Gitea => write!(f, "gitea"),
            ProviderKind::GitLab => write!(f, "gitlab"),
        }
    }
}

impl FromStr for ProviderKind {
    type Err = ProviderError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "github" | "gh" => Ok(ProviderKind::GitHub),
            "gitea" | "forgejo" | "codeberg" => Ok(ProviderKind::Gitea),
            "gitlab" | "gl" => Ok(ProviderKind::GitLab),
            other => Err(ProviderError::UnsupportedProvider(other.to_string())),
        }
    }
}

/// Normalized repository coordinates including hosting provider and server base URL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedRepo {
    pub provider: ProviderKind,
    pub base_url: String,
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
    #[serde(default)]
    pub digest: Option<String>,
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
        base_url: &str,
        owner: &str,
        repo: &str,
        etag: Option<&str>,
        token: Option<&str>,
    ) -> Result<FetchReleasesResult, ProviderError>;

    /// Fetches the repository README in Markdown format with metadata and optional
    /// `ETag` (`If-None-Match`) caching.
    async fn fetch_readme(
        &self,
        base_url: &str,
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
        let gitea: Arc<dyn ReleaseProvider> = Arc::new(gitea::GiteaProvider::new());
        let gitlab: Arc<dyn ReleaseProvider> = Arc::new(gitlab::GitLabProvider::new());
        providers.insert(github.kind(), github);
        providers.insert(gitea.kind(), gitea);
        providers.insert(gitlab.kind(), gitlab);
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

/// Returns the HTTP authentication header name and value for a given provider and token.
///
/// - GitHub -> `Authorization: Bearer <token>`
/// - GitLab (gitlab.com or self-hosted) -> `PRIVATE-TOKEN: <token>`
/// - Codeberg / Gitea / Forgejo -> `Authorization: token <token>`
pub fn auth_header_for_provider(
    provider: &ProviderKind,
    token: &str,
) -> Option<(&'static str, String)> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return None;
    }

    match provider {
        ProviderKind::GitHub => Some(("Authorization", format!("Bearer {trimmed}"))),
        ProviderKind::GitLab => Some(("PRIVATE-TOKEN", trimmed.to_string())),
        ProviderKind::Gitea => Some(("Authorization", format!("token {trimmed}"))),
    }
}

/// Returns `true` when `target_url` belongs to the same host as the repository's `base_url`
/// (also allowing `api.github.com` for `github.com`). Used to prevent leaking tokens to CDNs
/// or external hosts.
pub fn url_matches_repo_host(
    provider: &ProviderKind,
    repo_base_url: &str,
    target_url: &str,
) -> bool {
    let Some(repo_host) = crate::storage::normalize_host(repo_base_url)
        .or_else(|| crate::storage::normalize_host(provider.default_base_url()))
    else {
        return false;
    };

    let Some(target_host) = crate::storage::normalize_host(target_url) else {
        return false;
    };

    if repo_host == target_host {
        return true;
    }

    *provider == ProviderKind::GitHub
        && repo_host == "github.com"
        && target_host == "api.github.com"
}

/// Normalizes a server base URL (ensures `http://` or `https://`, strips query/fragment and trailing `/`).
pub fn normalize_base_url(raw: &str) -> Result<String, ProviderError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ProviderError::InvalidRepository(
            "La URL base del servidor no puede estar vacía".to_string(),
        ));
    }

    let with_scheme = if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
        trimmed.to_string()
    } else if trimmed.contains("://") {
        return Err(ProviderError::InvalidRepository(
            "La URL base debe usar http:// o https://".to_string(),
        ));
    } else {
        format!("https://{trimmed}")
    };

    let (scheme, rest) = with_scheme
        .split_once("://")
        .ok_or_else(|| ProviderError::InvalidRepository("URL base inválida".to_string()))?;

    let cleaned = rest
        .split(['?', '#'])
        .next()
        .unwrap_or(rest)
        .trim_end_matches('/');

    let host = cleaned.split('/').next().unwrap_or("");
    if host.is_empty() || host.contains(char::is_whitespace) {
        return Err(ProviderError::InvalidRepository(format!(
            "Dominio inválido en URL base: '{raw}'"
        )));
    }

    Ok(format!("{}://{cleaned}", scheme.to_ascii_lowercase()))
}

fn strip_www(host: &str) -> &str {
    host.strip_prefix("www.")
        .or_else(|| host.strip_prefix("WWW."))
        .unwrap_or(host)
}

fn strip_git_suffix(repo: &str) -> &str {
    repo.strip_suffix(".git").unwrap_or(repo)
}

fn extract_owner_and_repo(
    path: &str,
    provider: &ProviderKind,
) -> Result<(String, String), ProviderError> {
    let trimmed = path.trim_matches('/');
    if trimmed.is_empty() {
        return Err(ProviderError::InvalidRepository(
            "Usa el formato 'owner/repo' o una URL completa del repositorio".to_string(),
        ));
    }

    // For GitLab (and any URL containing `/-/`), everything before `/-/` is `group[/subgroup]/project`.
    let before_marker = trimmed.split("/-/").next().unwrap_or(trimmed);
    let segments: Vec<&str> = before_marker
        .split('/')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if segments.len() < 2 {
        return Err(ProviderError::InvalidRepository(
            "Usa el formato 'owner/repo' o una URL completa del repositorio".to_string(),
        ));
    }

    // GitLab supports nested groups like `group/subgroup/repo`.
    let (owner, repo_raw) = if *provider == ProviderKind::GitLab && segments.len() >= 3 {
        let stop_markers = [
            "releases",
            "tags",
            "blob",
            "tree",
            "raw",
            "issues",
            "merge_requests",
        ];
        if let Some(pos) = segments.iter().position(|s| stop_markers.contains(s)) {
            if pos >= 2 {
                let repo_part = segments[pos - 1];
                let owner_part = segments[..pos - 1].join("/");
                (owner_part, repo_part)
            } else {
                (segments[0].to_string(), segments[1])
            }
        } else {
            let repo_part = segments[segments.len() - 1];
            let owner_part = segments[..segments.len() - 1].join("/");
            (owner_part, repo_part)
        }
    } else {
        (segments[0].to_string(), segments[1])
    };

    let repo = strip_git_suffix(repo_raw);

    let owner_valid = owner.split('/').all(is_valid_segment);
    if !owner_valid || !is_valid_segment(repo) {
        return Err(ProviderError::InvalidRepository(format!(
            "'{owner}/{repo}' contiene caracteres no válidos"
        )));
    }

    Ok((owner, repo.to_string()))
}

/// Parses either `owner/repo` or a full repository URL (e.g.
/// `https://github.com/owner/repo`, `https://codeberg.org/owner/repo`,
/// `https://gitlab.com/group/subgroup/repo`, or `https://git.example.com/owner/repo.git`)
/// into a normalized [`ParsedRepo`].
pub fn parse_repo_input(
    input: &str,
    explicit_provider: Option<&str>,
    explicit_base_url: Option<&str>,
) -> Result<ParsedRepo, ProviderError> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(ProviderError::InvalidRepository(
            "La entrada no puede estar vacía".to_string(),
        ));
    }

    let parsed_explicit_provider = match explicit_provider {
        Some(p) if !p.trim().is_empty() => Some(ProviderKind::from_str(p)?),
        _ => None,
    };

    let normalized_explicit_base = match explicit_base_url {
        Some(b) if !b.trim().is_empty() => Some(normalize_base_url(b)?),
        _ => None,
    };

    let has_scheme = trimmed.starts_with("https://") || trimmed.starts_with("http://");
    let (scheme, after_scheme) = if let Some(rest) = trimmed.strip_prefix("https://") {
        ("https", rest)
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        ("http", rest)
    } else {
        ("https", trimmed)
    };

    let cleaned = after_scheme
        .split(['?', '#'])
        .next()
        .unwrap_or(after_scheme)
        .trim_end_matches('/');

    let segments: Vec<&str> = cleaned.split('/').filter(|s| !s.is_empty()).collect();
    let looks_like_host_url =
        has_scheme || (segments.len() >= 3 && strip_www(segments[0]).contains('.'));

    if looks_like_host_url {
        let Some((raw_host, path_part)) = cleaned.split_once('/') else {
            return Err(ProviderError::InvalidRepository(
                "La URL debe incluir 'owner/repo'".to_string(),
            ));
        };

        let host_no_www = strip_www(raw_host);
        let host_lower = host_no_www.to_ascii_lowercase();

        // Check if an explicit base URL with a subpath matches this full URL.
        if let Some(ref exp_base) = normalized_explicit_base {
            let full_candidate = format!("{scheme}://{cleaned}");
            if let Some(rest) = full_candidate
                .strip_prefix(exp_base.as_str())
                .and_then(|r| r.strip_prefix('/'))
            {
                let provider = if host_lower == "github.com" {
                    ProviderKind::GitHub
                } else if host_lower == "codeberg.org" {
                    ProviderKind::Gitea
                } else if host_lower == "gitlab.com" {
                    ProviderKind::GitLab
                } else {
                    parsed_explicit_provider.unwrap_or(ProviderKind::Gitea)
                };

                let (owner, repo) = extract_owner_and_repo(rest, &provider)?;
                return Ok(ParsedRepo {
                    provider,
                    base_url: exp_base.clone(),
                    owner,
                    repo,
                });
            }
        }

        let (provider, base_url) = if host_lower == "github.com" {
            (ProviderKind::GitHub, DEFAULT_GITHUB_BASE_URL.to_string())
        } else if host_lower == "codeberg.org" {
            (ProviderKind::Gitea, DEFAULT_CODEBERG_BASE_URL.to_string())
        } else if host_lower == "gitlab.com" {
            (ProviderKind::GitLab, DEFAULT_GITLAB_BASE_URL.to_string())
        } else {
            let chosen_provider = match parsed_explicit_provider {
                Some(ProviderKind::GitLab) => ProviderKind::GitLab,
                _ => ProviderKind::Gitea,
            };
            (chosen_provider, format!("{scheme}://{host_no_www}"))
        };

        let (owner, repo) = extract_owner_and_repo(path_part, &provider)?;
        return Ok(ParsedRepo {
            provider,
            base_url,
            owner,
            repo,
        });
    }

    // Shorthand `owner/repo` (or `group/subgroup/repo` for GitLab).
    let provider = parsed_explicit_provider.unwrap_or(ProviderKind::GitHub);
    let base_url = match provider {
        ProviderKind::GitHub => DEFAULT_GITHUB_BASE_URL.to_string(),
        _ => normalized_explicit_base.unwrap_or_else(|| provider.default_base_url().to_string()),
    };

    let (owner, repo) = extract_owner_and_repo(cleaned, &provider)?;
    Ok(ParsedRepo {
        provider,
        base_url,
        owner,
        repo,
    })
}

fn is_valid_segment(seg: &str) -> bool {
    !seg.is_empty()
        && seg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && seg != "."
        && seg != ".."
}

/// Decodes standard Base64 ignoring ASCII whitespace (used by GitHub, Gitea, and GitLab APIs).
pub(crate) fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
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

/// Percent-encodes a URL path segment according to RFC 3986 (encoding `/` as `%2F`).
pub(crate) fn percent_encode_path_segment(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_shorthand_owner_repo_defaults_to_github() {
        let parsed = parse_repo_input("tauri-apps/tauri", None, None).unwrap();
        assert_eq!(parsed.provider, ProviderKind::GitHub);
        assert_eq!(parsed.base_url, "https://github.com");
        assert_eq!(parsed.owner, "tauri-apps");
        assert_eq!(parsed.repo, "tauri");
    }

    #[test]
    fn parses_shorthand_with_explicit_gitea_and_base_url() {
        let parsed = parse_repo_input(
            "team/my-port",
            Some("gitea"),
            Some("https://git.example.org/"),
        )
        .unwrap();
        assert_eq!(parsed.provider, ProviderKind::Gitea);
        assert_eq!(parsed.base_url, "https://git.example.org");
        assert_eq!(parsed.owner, "team");
        assert_eq!(parsed.repo, "my-port");
    }

    #[test]
    fn parses_full_github_url_with_git_suffix() {
        let parsed = parse_repo_input("https://github.com/rust-lang/rust.git", None, None).unwrap();
        assert_eq!(parsed.provider, ProviderKind::GitHub);
        assert_eq!(parsed.base_url, "https://github.com");
        assert_eq!(parsed.owner, "rust-lang");
        assert_eq!(parsed.repo, "rust");
    }

    #[test]
    fn parses_codeberg_url_as_gitea() {
        let parsed =
            parse_repo_input("https://codeberg.org/forgejo/forgejo/releases", None, None).unwrap();
        assert_eq!(parsed.provider, ProviderKind::Gitea);
        assert_eq!(parsed.base_url, "https://codeberg.org");
        assert_eq!(parsed.owner, "forgejo");
        assert_eq!(parsed.repo, "forgejo");
    }

    #[test]
    fn parses_gitlab_url_and_nested_subgroups() {
        let parsed = parse_repo_input(
            "https://gitlab.com/org/sub/my-port/-/releases/v1.0.0",
            None,
            None,
        )
        .unwrap();
        assert_eq!(parsed.provider, ProviderKind::GitLab);
        assert_eq!(parsed.base_url, "https://gitlab.com");
        assert_eq!(parsed.owner, "org/sub");
        assert_eq!(parsed.repo, "my-port");
    }

    #[test]
    fn parses_custom_host_defaults_to_gitea_and_allows_gitlab_override() {
        let as_gitea =
            parse_repo_input("https://git.mi-servidor.ejemplo/dev/port.git", None, None).unwrap();
        assert_eq!(as_gitea.provider, ProviderKind::Gitea);
        assert_eq!(as_gitea.base_url, "https://git.mi-servidor.ejemplo");
        assert_eq!(as_gitea.owner, "dev");
        assert_eq!(as_gitea.repo, "port");

        let as_gitlab = parse_repo_input(
            "https://gitlab.mi-servidor.ejemplo/group/sub/port",
            Some("gitlab"),
            None,
        )
        .unwrap();
        assert_eq!(as_gitlab.provider, ProviderKind::GitLab);
        assert_eq!(as_gitlab.base_url, "https://gitlab.mi-servidor.ejemplo");
        assert_eq!(as_gitlab.owner, "group/sub");
        assert_eq!(as_gitlab.repo, "port");
    }

    #[test]
    fn parses_www_http_and_strips_query_and_fragment() {
        let parsed = parse_repo_input(
            "http://www.github.com/my-org/my-port/?tab=readme#top",
            None,
            None,
        )
        .unwrap();
        assert_eq!(parsed.provider, ProviderKind::GitHub);
        assert_eq!(parsed.base_url, "https://github.com");
        assert_eq!(parsed.owner, "my-org");
        assert_eq!(parsed.repo, "my-port");
    }

    #[test]
    fn parses_bare_custom_host_with_path() {
        let parsed = parse_repo_input("codeberg.org/owner/my-port/releases", None, None).unwrap();
        assert_eq!(parsed.provider, ProviderKind::Gitea);
        assert_eq!(parsed.base_url, "https://codeberg.org");
        assert_eq!(parsed.owner, "owner");
        assert_eq!(parsed.repo, "my-port");
    }

    #[test]
    fn rejects_invalid_inputs() {
        assert!(parse_repo_input("", None, None).is_err());
        assert!(parse_repo_input("just-a-name", None, None).is_err());
        assert!(parse_repo_input("../repo", None, None).is_err());
        assert!(parse_repo_input("owner/bad repo", None, None).is_err());
        assert!(parse_repo_input("https://only-host.com", None, None).is_err());
    }

    #[test]
    fn percent_encodes_gitlab_project_paths() {
        assert_eq!(
            percent_encode_path_segment("org/sub/my-port.rs"),
            "org%2Fsub%2Fmy-port.rs"
        );
    }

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

    #[test]
    fn builds_provider_auth_headers() {
        assert_eq!(
            auth_header_for_provider(&ProviderKind::GitHub, " ghp_123 "),
            Some(("Authorization", "Bearer ghp_123".to_string()))
        );
        assert_eq!(
            auth_header_for_provider(&ProviderKind::GitLab, " glpat_456 "),
            Some(("PRIVATE-TOKEN", "glpat_456".to_string()))
        );
        assert_eq!(
            auth_header_for_provider(&ProviderKind::Gitea, " tok_789 "),
            Some(("Authorization", "token tok_789".to_string()))
        );
        assert_eq!(auth_header_for_provider(&ProviderKind::GitHub, "   "), None);
    }

    #[test]
    fn matches_repo_host_safely() {
        assert!(url_matches_repo_host(
            &ProviderKind::GitHub,
            "https://github.com",
            "https://api.github.com/repos/a/b"
        ));
        assert!(url_matches_repo_host(
            &ProviderKind::GitHub,
            "https://github.com",
            "https://github.com/a/b/releases/download/v1/app.zip"
        ));
        assert!(!url_matches_repo_host(
            &ProviderKind::GitHub,
            "https://github.com",
            "https://objects.githubusercontent.com/file.zip"
        ));
        assert!(url_matches_repo_host(
            &ProviderKind::Gitea,
            "https://git.midominio.com",
            "https://git.midominio.com/org/repo/releases/download/v1/app.zip"
        ));
        assert!(!url_matches_repo_host(
            &ProviderKind::Gitea,
            "https://git.midominio.com",
            "https://codeberg.org/org/repo/releases/download/v1/app.zip"
        ));
    }
}
