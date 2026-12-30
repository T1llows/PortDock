use futures_util::future::join_all;
use reqwest::header::{ACCEPT, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fmt;
use std::time::{Duration, Instant};

use crate::providers::{map_curseforge_class_id, MOD_USER_AGENT};

const SEARCH_TIMEOUT_SECS: u64 = 9;
const CACHE_TTL_SECS: u64 = 150;
const CACHE_MAX_ENTRIES: usize = 64;
pub const DEFAULT_LIMIT_PER_PROVIDER: u8 = 10;
pub const MAX_LIMIT_PER_PROVIDER: u8 = 25;
const MAX_DESCRIPTION_CHARS: usize = 200;

const GITHUB_SEARCH_API: &str = "https://api.github.com/search/repositories";
const MODRINTH_SEARCH_API: &str = "https://api.modrinth.com/v2/search";
const HANGAR_SEARCH_API: &str = "https://hangar.papermc.io/api/v1/projects";
const CURSEFORGE_SEARCH_API: &str = "https://api.curseforge.com/v1/mods/search";
const GITLAB_SEARCH_API: &str = "https://gitlab.com/api/v4/projects";
const CODEBERG_SEARCH_API: &str = "https://codeberg.org/api/v1/repos/search";

const GITHUB_API_VERSION: &str = "2022-11-28";
const MINECRAFT_GAME_ID: &str = "432";

const KNOWN_MODRINTH_LOADERS: &[&str] = &[
    "fabric",
    "forge",
    "neoforge",
    "quilt",
    "liteloader",
    "rift",
    "paper",
    "purpur",
    "spigot",
    "bukkit",
    "folia",
    "velocity",
    "waterfall",
    "bungeecord",
    "sponge",
    "datapack",
    "iris",
    "optifine",
    "canvas",
    "minecraft",
];

/// Unified result model returned by all online search providers.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OnlineSearchResult {
    pub provider: String,
    pub id: String,
    pub title: String,
    pub author: String,
    pub description: String,
    pub url: String,
    pub icon_url: Option<String>,
    pub banner_url: Option<String>,
    pub language: Option<String>,
    pub popularity: u64,
    pub popularity_kind: String,
    pub project_type: Option<String>,
    pub loaders: Vec<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
    #[serde(default)]
    pub downloads: Option<u64>,
    #[serde(default)]
    pub stars: Option<u64>,
}

/// Aggregated response from parallel online project searches.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct OnlineSearchResponse {
    pub results: Vec<OnlineSearchResult>,
    pub errors_by_provider: HashMap<String, String>,
}

/// Optional tokens extracted from `AppSettings` for authenticated search calls.
/// All values are redacted in `Debug` output.
#[derive(Clone, Default)]
pub struct SearchTokens {
    pub github: Option<String>,
    pub gitlab: Option<String>,
    pub codeberg: Option<String>,
    pub curseforge: Option<String>,
}

impl fmt::Debug for SearchTokens {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SearchTokens")
            .field("github", &self.github.as_ref().map(|_| "[REDACTED]"))
            .field("gitlab", &self.gitlab.as_ref().map(|_| "[REDACTED]"))
            .field("codeberg", &self.codeberg.as_ref().map(|_| "[REDACTED]"))
            .field(
                "curseforge",
                &self.curseforge.as_ref().map(|_| "[REDACTED]"),
            )
            .finish()
    }
}

/// Normalized cache key for in-memory search response caching.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct SearchCacheKey {
    pub query: String,
    pub providers: Vec<String>,
    pub mc_project_type: Option<String>,
    pub limit_per_provider: u8,
    pub sort: Option<String>,
}

impl SearchCacheKey {
    pub fn new(
        query: &str,
        providers: &[String],
        mc_project_type: Option<&str>,
        limit_per_provider: u8,
        sort: Option<&str>,
    ) -> Self {
        let mut sorted_providers = normalize_providers(providers);
        sorted_providers.sort();
        Self {
            query: query.trim().to_lowercase(),
            providers: sorted_providers,
            mc_project_type: normalize_mc_project_type(mc_project_type),
            limit_per_provider: clamp_limit(Some(limit_per_provider)),
            sort: normalize_sort(sort),
        }
    }
}

struct CachedSearchEntry {
    stored_at: Instant,
    response: OnlineSearchResponse,
}

/// Short-lived in-memory TTL cache to avoid hitting provider rate limits on repeated searches.
pub struct SearchCache {
    ttl: Duration,
    max_entries: usize,
    entries: HashMap<SearchCacheKey, CachedSearchEntry>,
}

impl Default for SearchCache {
    fn default() -> Self {
        Self::new()
    }
}

impl SearchCache {
    pub fn new() -> Self {
        Self::with_ttl(Duration::from_secs(CACHE_TTL_SECS), CACHE_MAX_ENTRIES)
    }

    pub fn with_ttl(ttl: Duration, max_entries: usize) -> Self {
        Self {
            ttl,
            max_entries: max_entries.max(1),
            entries: HashMap::new(),
        }
    }

    pub fn get(&mut self, key: &SearchCacheKey) -> Option<OnlineSearchResponse> {
        let entry = self.entries.get(key)?;
        if entry.stored_at.elapsed() >= self.ttl {
            self.entries.remove(key);
            return None;
        }
        Some(entry.response.clone())
    }

    pub fn insert(&mut self, key: SearchCacheKey, response: OnlineSearchResponse) {
        let ttl = self.ttl;
        self.entries
            .retain(|_, entry| entry.stored_at.elapsed() < ttl);

        if self.entries.len() >= self.max_entries && !self.entries.contains_key(&key) {
            if let Some(oldest_key) = self
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.stored_at)
                .map(|(k, _)| k.clone())
            {
                self.entries.remove(&oldest_key);
            }
        }

        self.entries.insert(
            key,
            CachedSearchEntry {
                stored_at: Instant::now(),
                response,
            },
        );
    }

    pub fn clear(&mut self) {
        self.entries.clear();
    }
}

pub fn clamp_limit(limit: Option<u8>) -> u8 {
    limit
        .unwrap_or(DEFAULT_LIMIT_PER_PROVIDER)
        .clamp(1, MAX_LIMIT_PER_PROVIDER)
}

pub fn normalize_mc_project_type(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase())
}

pub fn normalize_sort(raw: Option<&str>) -> Option<String> {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("updated") => Some("updated".to_string()),
        Some("popularity") | Some("stars") => Some("popularity".to_string()),
        Some("downloads") => Some("downloads".to_string()),
        Some("name") => Some("name".to_string()),
        _ => None,
    }
}

fn normalize_provider_name(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "github" | "gh" => "github".to_string(),
        "modrinth" | "mr" => "modrinth".to_string(),
        "hangar" | "papermc" => "hangar".to_string(),
        "curseforge" | "cf" => "curseforge".to_string(),
        "gitlab" | "gl" => "gitlab".to_string(),
        "codeberg" | "gitea" | "forgejo" => "codeberg".to_string(),
        other => other.to_string(),
    }
}

pub fn normalize_providers(raw: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in raw {
        let name = normalize_provider_name(item);
        if name.is_empty() {
            continue;
        }
        if seen.insert(name.clone()) {
            out.push(name);
        }
    }
    out
}

fn clean_token(token: Option<&str>) -> Option<&str> {
    token.map(str::trim).filter(|t| !t.is_empty())
}

fn curseforge_class_id_for_type(project_type: &str) -> Option<&'static str> {
    match project_type {
        "mod" => Some("6"),
        "modpack" => Some("4471"),
        "resourcepack" => Some("12"),
        "shader" => Some("6552"),
        "plugin" => Some("5"),
        "datapack" => Some("6945"),
        _ => None,
    }
}

fn curseforge_loader_name(loader_id: u32) -> Option<&'static str> {
    match loader_id {
        1 => Some("forge"),
        2 => Some("cauldron"),
        3 => Some("liteloader"),
        4 => Some("fabric"),
        5 => Some("quilt"),
        6 => Some("neoforge"),
        _ => None,
    }
}

/// Collapses consecutive whitespace and truncates cleanly on a UTF-8 char boundary.
pub fn truncate_description(raw: Option<&str>) -> String {
    let Some(text) = raw else {
        return String::new();
    };
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() <= MAX_DESCRIPTION_CHARS {
        return collapsed;
    }
    let truncated: String = collapsed
        .chars()
        .take(MAX_DESCRIPTION_CHARS.saturating_sub(1))
        .collect();
    format!("{}…", truncated.trim_end())
}

fn format_http_error(provider: &str, status: StatusCode) -> String {
    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return format!("{provider}: HTTP {} (auth/rate limit)", status.as_u16());
    }
    if status == StatusCode::TOO_MANY_REQUESTS {
        return format!("{provider}: RateLimited (429)");
    }
    format!("{provider}: HTTP {}", status.as_u16())
}

/// Executes online searches across the selected providers in parallel with per-provider timeouts.
pub async fn execute_online_search(
    query: &str,
    providers: &[String],
    mc_project_type: Option<&str>,
    limit_per_provider: u8,
    sort: Option<&str>,
    tokens: &SearchTokens,
) -> OnlineSearchResponse {
    let query = query.trim();
    let normalized_providers = normalize_providers(providers);
    let normalized_type = normalize_mc_project_type(mc_project_type);
    let normalized_sort = normalize_sort(sort);
    let limit = clamp_limit(Some(limit_per_provider));

    if query.is_empty() || normalized_providers.is_empty() {
        return OnlineSearchResponse::default();
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(SEARCH_TIMEOUT_SECS))
        .build()
        .unwrap_or_default();

    let tasks = normalized_providers.into_iter().map(|provider| {
        let client = client.clone();
        let query = query.to_string();
        let mc_type = normalized_type.clone();
        let sort = normalized_sort.clone();
        let tokens = tokens.clone();
        async move {
            let fut = search_single_provider(
                &client,
                &provider,
                &query,
                mc_type.as_deref(),
                limit,
                sort.as_deref(),
                &tokens,
            );
            let outcome = tokio::time::timeout(Duration::from_secs(SEARCH_TIMEOUT_SECS), fut).await;
            let result = match outcome {
                Ok(inner) => inner,
                Err(_) => Err(format!("Timeout after {SEARCH_TIMEOUT_SECS}s")),
            };
            (provider, result)
        }
    });

    let mut response = OnlineSearchResponse::default();
    for (provider, result) in join_all(tasks).await {
        match result {
            Ok(items) => response.results.extend(items),
            Err(err) => {
                response.errors_by_provider.insert(provider, err);
            }
        }
    }

    response
}

async fn search_single_provider(
    client: &Client,
    provider: &str,
    query: &str,
    mc_project_type: Option<&str>,
    limit: u8,
    sort: Option<&str>,
    tokens: &SearchTokens,
) -> Result<Vec<OnlineSearchResult>, String> {
    match provider {
        "github" => search_github(client, query, limit, sort, tokens.github.as_deref()).await,
        "modrinth" => search_modrinth(client, query, mc_project_type, limit, sort).await,
        "hangar" => search_hangar(client, query, limit, sort).await,
        "curseforge" => {
            search_curseforge(
                client,
                query,
                mc_project_type,
                limit,
                sort,
                tokens.curseforge.as_deref(),
            )
            .await
        }
        "gitlab" => search_gitlab(client, query, limit, sort, tokens.gitlab.as_deref()).await,
        "codeberg" => search_codeberg(client, query, limit, sort, tokens.codeberg.as_deref()).await,
        other => Err(format!("UnsupportedProvider: {other}")),
    }
}

async fn search_github(
    client: &Client,
    query: &str,
    limit: u8,
    sort: Option<&str>,
    token: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let limit_str = limit.to_string();
    let mut params = vec![("q", query), ("per_page", &limit_str)];
    match sort {
        Some("updated") => params.push(("sort", "updated")),
        Some("popularity") => params.push(("sort", "stars")),
        _ => {}
    }

    let mut req = client
        .get(GITHUB_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", GITHUB_API_VERSION);

    if let Some(tok) = clean_token(token) {
        req = req.header("Authorization", format!("Bearer {tok}"));
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format_http_error("github", resp.status()));
    }

    let payload: GitHubSearchResponse = resp.json().await.map_err(|e| e.to_string())?;
    Ok(map_github_results(payload))
}

async fn search_modrinth(
    client: &Client,
    query: &str,
    mc_project_type: Option<&str>,
    limit: u8,
    sort: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let limit_str = limit.to_string();
    let mut params = vec![("query", query.to_string()), ("limit", limit_str)];
    if let Some(project_type) = mc_project_type.filter(|t| !t.is_empty()) {
        params.push(("facets", format!("[[\"project_type:{project_type}\"]]")));
    }
    match sort {
        Some("updated") => params.push(("index", "updated".to_string())),
        Some("popularity") => params.push(("index", "follows".to_string())),
        Some("downloads") => params.push(("index", "downloads".to_string())),
        _ => {}
    }

    let resp = client
        .get(MODRINTH_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format_http_error("modrinth", resp.status()));
    }

    let payload: ModrinthSearchResponse = resp.json().await.map_err(|e| e.to_string())?;
    Ok(map_modrinth_results(payload))
}

async fn search_hangar(
    client: &Client,
    query: &str,
    limit: u8,
    sort: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let limit_str = limit.to_string();
    let mut params = vec![("q", query), ("limit", &limit_str)];
    match sort {
        Some("updated") => params.push(("sort", "-updated")),
        Some("popularity") => params.push(("sort", "-stars")),
        Some("downloads") => params.push(("sort", "-downloads")),
        _ => {}
    }

    let resp = client
        .get(HANGAR_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format_http_error("hangar", resp.status()));
    }

    let payload: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("hangar: {e}"))?;
    Ok(parse_hangar_value(&payload))
}

async fn search_curseforge(
    client: &Client,
    query: &str,
    mc_project_type: Option<&str>,
    limit: u8,
    sort: Option<&str>,
    api_key: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let Some(key) = clean_token(api_key) else {
        return Err("MissingCurseForgeKey".to_string());
    };

    let limit_str = limit.to_string();
    let mut params = vec![
        ("gameId", MINECRAFT_GAME_ID.to_string()),
        ("searchFilter", query.to_string()),
        ("pageSize", limit_str),
    ];
    if let Some(class_id) = mc_project_type.and_then(curseforge_class_id_for_type) {
        params.push(("classId", class_id.to_string()));
    }
    match sort {
        Some("updated") => {
            params.push(("sortField", "3".to_string()));
            params.push(("sortOrder", "desc".to_string()));
        }
        Some("popularity") => {
            params.push(("sortField", "2".to_string()));
            params.push(("sortOrder", "desc".to_string()));
        }
        Some("downloads") => {
            params.push(("sortField", "6".to_string()));
            params.push(("sortOrder", "desc".to_string()));
        }
        Some("name") => {
            params.push(("sortField", "4".to_string()));
            params.push(("sortOrder", "asc".to_string()));
        }
        _ => {}
    }

    let resp = client
        .get(CURSEFORGE_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/json")
        .header("x-api-key", key)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format_http_error("curseforge", resp.status()));
    }

    let payload: CurseForgeSearchResponse = resp.json().await.map_err(|e| e.to_string())?;
    Ok(map_curseforge_results(payload))
}

async fn search_gitlab(
    client: &Client,
    query: &str,
    limit: u8,
    sort: Option<&str>,
    token: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let limit_str = limit.to_string();
    let mut params = vec![
        ("search", query),
        ("per_page", &limit_str),
        ("simple", "true"),
    ];
    match sort {
        Some("updated") => {
            params.push(("order_by", "last_activity_at"));
            params.push(("sort", "desc"));
        }
        Some("popularity") => {
            params.push(("order_by", "star_count"));
            params.push(("sort", "desc"));
        }
        Some("name") => {
            params.push(("order_by", "name"));
            params.push(("sort", "asc"));
        }
        _ => {}
    }

    let mut req = client
        .get(GITLAB_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/json");

    if let Some(tok) = clean_token(token) {
        req = req.header("PRIVATE-TOKEN", tok);
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format_http_error("gitlab", resp.status()));
    }

    let payload: Vec<GitLabProject> = resp.json().await.map_err(|e| e.to_string())?;
    Ok(map_gitlab_results(payload))
}

async fn search_codeberg(
    client: &Client,
    query: &str,
    limit: u8,
    sort: Option<&str>,
    token: Option<&str>,
) -> Result<Vec<OnlineSearchResult>, String> {
    let limit_str = limit.to_string();
    let mut params = vec![("q", query), ("limit", &limit_str)];
    match sort {
        Some("updated") => {
            params.push(("sort", "updated"));
            params.push(("order", "desc"));
        }
        Some("popularity") => {
            params.push(("sort", "stars"));
            params.push(("order", "desc"));
        }
        Some("name") => {
            params.push(("sort", "alpha"));
            params.push(("order", "asc"));
        }
        _ => {}
    }

    let mut req = client
        .get(CODEBERG_SEARCH_API)
        .query(&params)
        .header(USER_AGENT, MOD_USER_AGENT)
        .header(ACCEPT, "application/json");

    if let Some(tok) = clean_token(token) {
        req = req.header("Authorization", format!("token {tok}"));
    }

    let resp = req.send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format_http_error("codeberg", resp.status()));
    }

    let payload: CodebergSearchResponse = resp.json().await.map_err(|e| e.to_string())?;
    Ok(map_codeberg_results(payload))
}

// ---------------------------------------------------------------------------
// Provider DTOs & Mappers
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Deserialize)]
struct GitHubSearchResponse {
    #[serde(default)]
    items: Option<Vec<GitHubRepoItem>>,
}

#[derive(Debug, Default, Deserialize)]
struct GitHubRepoItem {
    #[serde(default)]
    full_name: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    owner: Option<GitHubOwner>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    language: Option<String>,
    #[serde(default)]
    stargazers_count: Option<u64>,
    #[serde(default)]
    pushed_at: Option<String>,
    #[serde(default)]
    updated_at: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct GitHubOwner {
    #[serde(default)]
    login: Option<String>,
    #[serde(default)]
    avatar_url: Option<String>,
}

fn map_github_results(payload: GitHubSearchResponse) -> Vec<OnlineSearchResult> {
    payload
        .items
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| {
            let full_name = item.full_name.filter(|s| !s.trim().is_empty())?;
            let title = item
                .name
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| full_name.clone());
            let (author, icon_url) = match item.owner {
                Some(owner) => (
                    owner.login.unwrap_or_default(),
                    owner.avatar_url.filter(|u| !u.trim().is_empty()),
                ),
                None => (String::new(), None),
            };
            let url = item
                .html_url
                .filter(|u| !u.trim().is_empty())
                .unwrap_or_else(|| format!("https://github.com/{full_name}"));
            let updated_at = item
                .pushed_at
                .filter(|s| !s.trim().is_empty())
                .or_else(|| item.updated_at.filter(|s| !s.trim().is_empty()));
            Some(OnlineSearchResult {
                provider: "github".to_string(),
                id: full_name,
                title,
                author,
                description: truncate_description(item.description.as_deref()),
                url,
                icon_url,
                banner_url: None,
                language: item.language.filter(|l| !l.trim().is_empty()),
                popularity: item.stargazers_count.unwrap_or(0),
                popularity_kind: "stars".to_string(),
                project_type: Some("repo".to_string()),
                loaders: Vec::new(),
                updated_at,
                downloads: None,
                stars: item.stargazers_count,
            })
        })
        .collect()
}

#[derive(Debug, Default, Deserialize)]
struct ModrinthSearchResponse {
    #[serde(default)]
    hits: Option<Vec<ModrinthHit>>,
}

#[derive(Debug, Default, Deserialize)]
struct ModrinthHit {
    #[serde(default)]
    project_id: Option<String>,
    #[serde(default)]
    slug: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    project_type: Option<String>,
    #[serde(default)]
    downloads: Option<u64>,
    #[serde(default)]
    follows: Option<u64>,
    #[serde(default)]
    date_modified: Option<String>,
    #[serde(default)]
    icon_url: Option<String>,
    #[serde(default)]
    featured_gallery: Option<String>,
    #[serde(default)]
    categories: Option<Vec<String>>,
    #[serde(default)]
    display_categories: Option<Vec<String>>,
}

fn map_modrinth_results(payload: ModrinthSearchResponse) -> Vec<OnlineSearchResult> {
    payload
        .hits
        .unwrap_or_default()
        .into_iter()
        .filter_map(|hit| {
            let slug = hit.slug.unwrap_or_default();
            let project_id = hit.project_id.unwrap_or_default();
            let id = if !slug.trim().is_empty() {
                slug
            } else if !project_id.trim().is_empty() {
                project_id
            } else {
                return None;
            };
            let title = hit
                .title
                .filter(|t| !t.trim().is_empty())
                .unwrap_or_else(|| id.clone());
            let project_type = hit
                .project_type
                .map(|t| t.trim().to_ascii_lowercase())
                .filter(|t| !t.is_empty());
            let path_segment = project_type.as_deref().unwrap_or("project");
            let url = format!("https://modrinth.com/{path_segment}/{id}");

            let mut loaders = BTreeSet::new();
            for cat in hit
                .categories
                .unwrap_or_default()
                .into_iter()
                .chain(hit.display_categories.unwrap_or_default())
            {
                let lower = cat.trim().to_ascii_lowercase();
                if KNOWN_MODRINTH_LOADERS.contains(&lower.as_str()) {
                    loaders.insert(lower);
                }
            }

            Some(OnlineSearchResult {
                provider: "modrinth".to_string(),
                id,
                title,
                author: hit.author.unwrap_or_default(),
                description: truncate_description(hit.description.as_deref()),
                url,
                icon_url: hit.icon_url.filter(|u| !u.trim().is_empty()),
                banner_url: hit.featured_gallery.filter(|u| !u.trim().is_empty()),
                language: None,
                popularity: hit.downloads.unwrap_or(0),
                popularity_kind: "downloads".to_string(),
                project_type,
                loaders: loaders.into_iter().collect(),
                updated_at: hit.date_modified.filter(|s| !s.trim().is_empty()),
                downloads: hit.downloads,
                stars: hit.follows,
            })
        })
        .collect()
}

fn value_as_opt_u64(val: Option<&serde_json::Value>) -> Option<u64> {
    let v = val?;
    if let Some(n) = v.as_u64() {
        return Some(n);
    }
    if let Some(f) = v.as_f64() {
        if f.is_finite() && f >= 0.0 {
            return Some(f as u64);
        }
    }
    None
}

fn value_as_non_empty_string(val: Option<&serde_json::Value>) -> Option<String> {
    val.and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
}

fn parse_hangar_platforms(val: Option<&serde_json::Value>) -> Vec<String> {
    let mut loaders = BTreeSet::new();
    match val {
        Some(serde_json::Value::Array(items)) => {
            for item in items {
                if let Some(s) = item.as_str() {
                    let lower = s.trim().to_ascii_lowercase();
                    if !lower.is_empty() {
                        loaders.insert(lower);
                    }
                }
            }
        }
        Some(serde_json::Value::Object(map)) => {
            for key in map.keys() {
                let lower = key.trim().to_ascii_lowercase();
                if !lower.is_empty() {
                    loaders.insert(lower);
                }
            }
        }
        _ => {}
    }
    loaders.into_iter().collect()
}

fn parse_hangar_value(payload: &serde_json::Value) -> Vec<OnlineSearchResult> {
    let Some(items) = payload.get("result").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    items
        .iter()
        .filter_map(|item| {
            let namespace = item.get("namespace");
            let owner =
                value_as_non_empty_string(namespace.and_then(|n| n.get("owner"))).unwrap_or_default();
            let slug =
                value_as_non_empty_string(namespace.and_then(|n| n.get("slug"))).unwrap_or_default();

            if owner.is_empty() && slug.is_empty() {
                return None;
            }

            let id = if !owner.is_empty() && !slug.is_empty() {
                format!("{owner}/{slug}")
            } else if !slug.is_empty() {
                slug.clone()
            } else {
                owner.clone()
            };

            let title = value_as_non_empty_string(item.get("name")).unwrap_or_else(|| {
                if !slug.is_empty() {
                    slug.clone()
                } else {
                    id.clone()
                }
            });
            let url = format!("https://hangar.papermc.io/{id}");
            let description =
                truncate_description(item.get("description").and_then(|v| v.as_str()));
            let icon_url = value_as_non_empty_string(item.get("avatarUrl"));

            let stats = item.get("stats");
            let downloads = value_as_opt_u64(stats.and_then(|s| s.get("downloads")));
            let stars = value_as_opt_u64(stats.and_then(|s| s.get("stars")));
            let updated_at = value_as_non_empty_string(item.get("lastUpdated"));
            let loaders = parse_hangar_platforms(item.get("supportedPlatforms"));

            Some(OnlineSearchResult {
                provider: "hangar".to_string(),
                id,
                title,
                author: owner,
                description,
                url,
                icon_url,
                banner_url: None,
                language: None,
                popularity: downloads.unwrap_or(0),
                popularity_kind: "downloads".to_string(),
                project_type: Some("plugin".to_string()),
                loaders,
                updated_at,
                downloads,
                stars,
            })
        })
        .collect()
}

#[derive(Debug, Default, Deserialize)]
struct CurseForgeSearchResponse {
    #[serde(default)]
    data: Option<Vec<CurseForgeModItem>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeModItem {
    #[serde(default)]
    id: Option<u64>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    summary: Option<String>,
    #[serde(default)]
    class_id: Option<u32>,
    #[serde(default)]
    download_count: Option<f64>,
    #[serde(default)]
    thumbs_up_count: Option<u64>,
    #[serde(default)]
    date_modified: Option<String>,
    #[serde(default)]
    authors: Option<Vec<CurseForgeAuthor>>,
    #[serde(default)]
    links: Option<CurseForgeLinks>,
    #[serde(default)]
    logo: Option<CurseForgeLogo>,
    #[serde(default)]
    latest_files_indexes: Option<Vec<CurseForgeFileIndex>>,
}

#[derive(Debug, Default, Deserialize)]
struct CurseForgeAuthor {
    #[serde(default)]
    name: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeLinks {
    #[serde(default)]
    website_url: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeLogo {
    #[serde(default)]
    thumbnail_url: Option<String>,
    #[serde(default)]
    url: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurseForgeFileIndex {
    #[serde(default)]
    mod_loader: Option<u32>,
}

fn map_curseforge_results(payload: CurseForgeSearchResponse) -> Vec<OnlineSearchResult> {
    payload
        .data
        .unwrap_or_default()
        .into_iter()
        .filter_map(|item| {
            let id = item.id?.to_string();
            let title = item
                .name
                .filter(|n| !n.trim().is_empty())
                .unwrap_or_else(|| id.clone());
            let author = item
                .authors
                .unwrap_or_default()
                .into_iter()
                .find_map(|a| a.name.filter(|n| !n.trim().is_empty()))
                .unwrap_or_default();
            let url = item
                .links
                .and_then(|l| l.website_url)
                .filter(|u| !u.trim().is_empty())
                .unwrap_or_else(|| format!("https://www.curseforge.com/projects/{id}"));
            let icon_url = item
                .logo
                .and_then(|l| l.thumbnail_url.or(l.url))
                .filter(|u| !u.trim().is_empty());
            let project_type = item
                .class_id
                .and_then(map_curseforge_class_id)
                .map(ToOwned::to_owned);
            let loaders = item
                .latest_files_indexes
                .unwrap_or_default()
                .into_iter()
                .filter_map(|idx| idx.mod_loader.and_then(curseforge_loader_name))
                .map(ToOwned::to_owned)
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect();
            let downloads = item
                .download_count
                .filter(|c| c.is_finite() && *c >= 0.0)
                .map(|c| c as u64);

            Some(OnlineSearchResult {
                provider: "curseforge".to_string(),
                id,
                title,
                author,
                description: truncate_description(item.summary.as_deref()),
                url,
                icon_url,
                banner_url: None,
                language: None,
                popularity: downloads.unwrap_or(0),
                popularity_kind: "downloads".to_string(),
                project_type,
                loaders,
                updated_at: item.date_modified.filter(|s| !s.trim().is_empty()),
                downloads,
                stars: item.thumbs_up_count,
            })
        })
        .collect()
}

#[derive(Debug, Deserialize)]
struct GitLabProject {
    path_with_namespace: String,
    name: String,
    namespace: GitLabNamespace,
    #[serde(default)]
    description: Option<String>,
    web_url: String,
    #[serde(default)]
    avatar_url: Option<String>,
    #[serde(default)]
    star_count: Option<u64>,
    #[serde(default)]
    last_activity_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitLabNamespace {
    full_path: String,
}

fn map_gitlab_results(payload: Vec<GitLabProject>) -> Vec<OnlineSearchResult> {
    payload
        .into_iter()
        .map(|item| OnlineSearchResult {
            provider: "gitlab".to_string(),
            id: item.path_with_namespace,
            title: item.name,
            author: item.namespace.full_path,
            description: truncate_description(item.description.as_deref()),
            url: item.web_url,
            icon_url: item.avatar_url.filter(|u| !u.trim().is_empty()),
            banner_url: None,
            language: None,
            popularity: item.star_count.unwrap_or(0),
            popularity_kind: "stars".to_string(),
            project_type: Some("repo".to_string()),
            loaders: Vec::new(),
            updated_at: item.last_activity_at.filter(|s| !s.trim().is_empty()),
            downloads: None,
            stars: item.star_count,
        })
        .collect()
}

#[derive(Debug, Deserialize)]
struct CodebergSearchResponse {
    #[serde(default)]
    data: Vec<CodebergRepoItem>,
}

#[derive(Debug, Deserialize)]
struct CodebergRepoItem {
    full_name: String,
    name: String,
    owner: CodebergOwner,
    #[serde(default)]
    description: Option<String>,
    html_url: String,
    #[serde(default)]
    stars_count: Option<u64>,
    #[serde(default)]
    updated_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CodebergOwner {
    login: String,
    #[serde(default)]
    avatar_url: Option<String>,
}

fn map_codeberg_results(payload: CodebergSearchResponse) -> Vec<OnlineSearchResult> {
    payload
        .data
        .into_iter()
        .map(|item| OnlineSearchResult {
            provider: "codeberg".to_string(),
            id: item.full_name,
            title: item.name,
            author: item.owner.login,
            description: truncate_description(item.description.as_deref()),
            url: item.html_url,
            icon_url: item.owner.avatar_url.filter(|u| !u.trim().is_empty()),
            banner_url: None,
            language: None,
            popularity: item.stars_count.unwrap_or(0),
            popularity_kind: "stars".to_string(),
            project_type: Some("repo".to_string()),
            loaders: Vec::new(),
            updated_at: item.updated_at.filter(|s| !s.trim().is_empty()),
            downloads: None,
            stars: item.stars_count,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_github_payload() {
        let json = r#"{
            "items": [{
                "full_name": "tauri-apps/tauri",
                "name": "tauri",
                "owner": { "login": "tauri-apps", "avatar_url": "https://avatars.example/tauri.png" },
                "description": "Build smaller, faster, and more secure desktop applications.",
                "html_url": "https://github.com/tauri-apps/tauri",
                "language": "Rust",
                "stargazers_count": 85000,
                "pushed_at": "2026-12-20T12:00:00Z",
                "updated_at": "2026-12-21T12:00:00Z"
            }]
        }"#;
        let parsed: GitHubSearchResponse = serde_json::from_str(json).unwrap();
        let results = map_github_results(parsed);
        assert_eq!(results.len(), 1);
        let item = &results[0];
        assert_eq!(item.provider, "github");
        assert_eq!(item.id, "tauri-apps/tauri");
        assert_eq!(item.title, "tauri");
        assert_eq!(item.author, "tauri-apps");
        assert_eq!(item.language.as_deref(), Some("Rust"));
        assert_eq!(item.banner_url, None);
        assert_eq!(item.popularity, 85000);
        assert_eq!(item.popularity_kind, "stars");
        assert_eq!(item.project_type.as_deref(), Some("repo"));
        assert_eq!(item.updated_at.as_deref(), Some("2026-12-20T12:00:00Z"));
        assert_eq!(item.downloads, None);
        assert_eq!(item.stars, Some(85000));
        assert!(item.loaders.is_empty());
    }

    #[test]
    fn maps_modrinth_payload() {
        let json = r#"{
            "hits": [{
                "project_id": "AANobbMI",
                "slug": "sodium",
                "title": "Sodium",
                "author": "jellysquid3",
                "description": "A modern rendering engine for Minecraft",
                "project_type": "mod",
                "downloads": 50000000,
                "follows": 42000,
                "date_modified": "2026-12-18T10:30:00Z",
                "icon_url": "https://cdn.modrinth.com/sodium.png",
                "featured_gallery": "https://cdn.modrinth.com/sodium-banner.png",
                "categories": ["fabric", "optimization", "neoforge"],
                "display_categories": ["fabric"]
            }]
        }"#;
        let parsed: ModrinthSearchResponse = serde_json::from_str(json).unwrap();
        let results = map_modrinth_results(parsed);
        assert_eq!(results.len(), 1);
        let item = &results[0];
        assert_eq!(item.provider, "modrinth");
        assert_eq!(item.id, "sodium");
        assert_eq!(item.url, "https://modrinth.com/mod/sodium");
        assert_eq!(
            item.banner_url.as_deref(),
            Some("https://cdn.modrinth.com/sodium-banner.png")
        );
        assert_eq!(item.language, None);
        assert_eq!(item.popularity, 50000000);
        assert_eq!(item.popularity_kind, "downloads");
        assert_eq!(item.project_type.as_deref(), Some("mod"));
        assert_eq!(item.updated_at.as_deref(), Some("2026-12-18T10:30:00Z"));
        assert_eq!(item.downloads, Some(50000000));
        assert_eq!(item.stars, Some(42000));
        assert_eq!(item.loaders, vec!["fabric", "neoforge"]);
    }

    #[test]
    fn maps_hangar_payload() {
        let json = r#"{
            "result": [{
                "name": "EssentialsX",
                "namespace": { "owner": "EssentialsX", "slug": "Essentials" },
                "description": "Essential commands for Paper servers.",
                "avatarUrl": "https://hangar.papermc.io/avatar.png",
                "lastUpdated": "2026-12-15T08:00:00Z",
                "stats": { "downloads": 123456, "stars": 789 },
                "supportedPlatforms": { "PAPER": ["1.21.4"], "VELOCITY": ["3.3.0"] }
            }]
        }"#;
        let parsed: serde_json::Value = serde_json::from_str(json).unwrap();
        let results = parse_hangar_value(&parsed);
        assert_eq!(results.len(), 1);
        let item = &results[0];
        assert_eq!(item.provider, "hangar");
        assert_eq!(item.id, "EssentialsX/Essentials");
        assert_eq!(item.url, "https://hangar.papermc.io/EssentialsX/Essentials");
        assert_eq!(item.popularity, 123456);
        assert_eq!(item.popularity_kind, "downloads");
        assert_eq!(item.project_type.as_deref(), Some("plugin"));
        assert_eq!(item.updated_at.as_deref(), Some("2026-12-15T08:00:00Z"));
        assert_eq!(item.downloads, Some(123456));
        assert_eq!(item.stars, Some(789));
        assert_eq!(item.loaders, vec!["paper", "velocity"]);
    }

    #[test]
    fn maps_hangar_payload_with_array_and_null_fields() {
        let json = r#"{
            "result": [
                {
                    "name": "ArrayPlugin",
                    "namespace": { "owner": "Owner", "slug": "ArrayPlugin" },
                    "description": null,
                    "avatarUrl": null,
                    "lastUpdated": null,
                    "stats": null,
                    "supportedPlatforms": ["PAPER", "WATERFALL"]
                },
                {
                    "name": null,
                    "namespace": { "owner": "Minimal", "slug": "MinSlug" }
                }
            ]
        }"#;
        let parsed: serde_json::Value = serde_json::from_str(json).unwrap();
        let results = parse_hangar_value(&parsed);
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, "Owner/ArrayPlugin");
        assert_eq!(results[0].icon_url, None);
        assert_eq!(results[0].description, "");
        assert_eq!(results[0].popularity, 0);
        assert_eq!(results[0].updated_at, None);
        assert_eq!(results[0].downloads, None);
        assert_eq!(results[0].stars, None);
        assert_eq!(results[0].loaders, vec!["paper", "waterfall"]);
        assert_eq!(results[1].id, "Minimal/MinSlug");
        assert_eq!(results[1].title, "MinSlug");
        assert!(results[1].loaders.is_empty());
    }

    #[test]
    fn handles_null_fields_in_github_modrinth_and_curseforge() {
        let gh_json = r#"{
            "items": [{
                "full_name": "org/repo",
                "name": null,
                "owner": { "login": "org", "avatar_url": null },
                "description": null,
                "html_url": null,
                "language": null,
                "stargazers_count": null,
                "pushed_at": null,
                "updated_at": null
            }]
        }"#;
        let gh: GitHubSearchResponse = serde_json::from_str(gh_json).unwrap();
        let gh_res = map_github_results(gh);
        assert_eq!(gh_res.len(), 1);
        assert_eq!(gh_res[0].id, "org/repo");
        assert_eq!(gh_res[0].popularity, 0);
        assert_eq!(gh_res[0].updated_at, None);
        assert_eq!(gh_res[0].downloads, None);
        assert_eq!(gh_res[0].stars, None);

        let mr_json = r#"{
            "hits": [{
                "project_id": "abc",
                "slug": null,
                "title": "TestMod",
                "author": null,
                "description": null,
                "project_type": null,
                "downloads": null,
                "follows": null,
                "date_modified": null,
                "icon_url": null,
                "featured_gallery": null,
                "categories": null,
                "display_categories": null
            }]
        }"#;
        let mr: ModrinthSearchResponse = serde_json::from_str(mr_json).unwrap();
        let mr_res = map_modrinth_results(mr);
        assert_eq!(mr_res.len(), 1);
        assert_eq!(mr_res[0].id, "abc");
        assert_eq!(mr_res[0].popularity, 0);
        assert_eq!(mr_res[0].updated_at, None);
        assert_eq!(mr_res[0].downloads, None);
        assert_eq!(mr_res[0].stars, None);

        let cf_json = r#"{
            "data": [{
                "id": 1234,
                "name": null,
                "summary": null,
                "classId": null,
                "downloadCount": null,
                "thumbsUpCount": null,
                "dateModified": null,
                "authors": null,
                "links": null,
                "logo": null,
                "latestFilesIndexes": null
            }]
        }"#;
        let cf: CurseForgeSearchResponse = serde_json::from_str(cf_json).unwrap();
        let cf_res = map_curseforge_results(cf);
        assert_eq!(cf_res.len(), 1);
        assert_eq!(cf_res[0].id, "1234");
        assert_eq!(cf_res[0].popularity, 0);
        assert_eq!(cf_res[0].updated_at, None);
        assert_eq!(cf_res[0].downloads, None);
        assert_eq!(cf_res[0].stars, None);
    }

    #[test]
    fn maps_curseforge_payload() {
        let json = r#"{
            "data": [{
                "id": 238222,
                "name": "Just Enough Items (JEI)",
                "summary": "View Items and Recipes",
                "classId": 6,
                "downloadCount": 400000000.0,
                "thumbsUpCount": 9500,
                "dateModified": "2026-12-10T04:00:00Z",
                "authors": [{ "name": "mezz" }],
                "links": { "websiteUrl": "https://www.curseforge.com/minecraft/mc-mods/jei" },
                "logo": { "thumbnailUrl": "https://media.forgecdn.net/jei.png" },
                "latestFilesIndexes": [
                    { "modLoader": 1 },
                    { "modLoader": 6 },
                    { "modLoader": 1 }
                ]
            }]
        }"#;
        let parsed: CurseForgeSearchResponse = serde_json::from_str(json).unwrap();
        let results = map_curseforge_results(parsed);
        assert_eq!(results.len(), 1);
        let item = &results[0];
        assert_eq!(item.provider, "curseforge");
        assert_eq!(item.id, "238222");
        assert_eq!(item.author, "mezz");
        assert_eq!(item.popularity, 400000000);
        assert_eq!(item.popularity_kind, "downloads");
        assert_eq!(item.project_type.as_deref(), Some("mod"));
        assert_eq!(item.updated_at.as_deref(), Some("2026-12-10T04:00:00Z"));
        assert_eq!(item.downloads, Some(400000000));
        assert_eq!(item.stars, Some(9500));
        assert_eq!(item.loaders, vec!["forge", "neoforge"]);
    }

    #[test]
    fn maps_gitlab_and_codeberg_payloads() {
        let gl_json = r#"[{
            "path_with_namespace": "group/sub/tool",
            "name": "tool",
            "namespace": { "full_path": "group/sub" },
            "description": "A GitLab tool",
            "web_url": "https://gitlab.com/group/sub/tool",
            "avatar_url": null,
            "star_count": 42,
            "last_activity_at": "2026-12-12T00:00:00Z"
        }]"#;
        let gl: Vec<GitLabProject> = serde_json::from_str(gl_json).unwrap();
        let gl_results = map_gitlab_results(gl);
        assert_eq!(gl_results[0].provider, "gitlab");
        assert_eq!(gl_results[0].id, "group/sub/tool");
        assert_eq!(gl_results[0].popularity, 42);
        assert_eq!(gl_results[0].popularity_kind, "stars");
        assert_eq!(
            gl_results[0].updated_at.as_deref(),
            Some("2026-12-12T00:00:00Z")
        );
        assert_eq!(gl_results[0].downloads, None);
        assert_eq!(gl_results[0].stars, Some(42));

        let cb_json = r#"{
            "data": [{
                "full_name": "forge/app",
                "name": "app",
                "owner": { "login": "forge", "avatar_url": "https://codeberg.org/a.png" },
                "description": "A Codeberg repo",
                "html_url": "https://codeberg.org/forge/app",
                "stars_count": 19,
                "updated_at": "2026-12-11T00:00:00Z"
            }]
        }"#;
        let cb: CodebergSearchResponse = serde_json::from_str(cb_json).unwrap();
        let cb_results = map_codeberg_results(cb);
        assert_eq!(cb_results[0].provider, "codeberg");
        assert_eq!(cb_results[0].id, "forge/app");
        assert_eq!(cb_results[0].popularity, 19);
        assert_eq!(cb_results[0].popularity_kind, "stars");
        assert_eq!(
            cb_results[0].updated_at.as_deref(),
            Some("2026-12-11T00:00:00Z")
        );
        assert_eq!(cb_results[0].downloads, None);
        assert_eq!(cb_results[0].stars, Some(19));
    }

    #[test]
    fn truncates_descriptions_on_utf8_boundaries() {
        assert_eq!(truncate_description(None), "");
        assert_eq!(
            truncate_description(Some("  hello   world  ")),
            "hello world"
        );

        let long_utf8 = "áéíóú ".repeat(60);
        let truncated = truncate_description(Some(&long_utf8));
        assert!(truncated.ends_with('…'));
        assert!(truncated.chars().count() <= MAX_DESCRIPTION_CHARS);
    }

    #[test]
    fn normalizes_and_deduplicates_providers() {
        let input = vec![
            "GitHub".to_string(),
            "gh".to_string(),
            "mr".to_string(),
            "MODRINTH".to_string(),
            "papermc".to_string(),
            "cf".to_string(),
            "gitea".to_string(),
            "gl".to_string(),
            " ".to_string(),
        ];
        assert_eq!(
            normalize_providers(&input),
            vec![
                "github",
                "modrinth",
                "hangar",
                "curseforge",
                "codeberg",
                "gitlab"
            ]
        );
    }

    #[test]
    fn normalizes_sort_options() {
        assert_eq!(normalize_sort(None), None);
        assert_eq!(normalize_sort(Some("")), None);
        assert_eq!(normalize_sort(Some("relevance")), None);
        assert_eq!(normalize_sort(Some("unknown")), None);
        assert_eq!(
            normalize_sort(Some(" Updated ")).as_deref(),
            Some("updated")
        );
        assert_eq!(
            normalize_sort(Some("popularity")).as_deref(),
            Some("popularity")
        );
        assert_eq!(
            normalize_sort(Some("stars")).as_deref(),
            Some("popularity")
        );
        assert_eq!(
            normalize_sort(Some("DOWNLOADS")).as_deref(),
            Some("downloads")
        );
        assert_eq!(normalize_sort(Some("name")).as_deref(), Some("name"));
    }

    #[test]
    fn search_cache_hit_miss_expire_and_clear() {
        let mut cache = SearchCache::with_ttl(Duration::from_millis(50), 2);
        let key = SearchCacheKey::new(
            "Sodium",
            &["modrinth".into(), "github".into()],
            Some("MOD"),
            10,
            Some("Updated"),
        );
        let same_key = SearchCacheKey::new(
            "sodium",
            &["gh".into(), "mr".into()],
            Some("mod"),
            10,
            Some("updated"),
        );
        let different_sort_key = SearchCacheKey::new(
            "sodium",
            &["gh".into(), "mr".into()],
            Some("mod"),
            10,
            Some("downloads"),
        );

        assert!(cache.get(&key).is_none());

        let resp = OnlineSearchResponse {
            results: Vec::new(),
            errors_by_provider: HashMap::new(),
        };
        cache.insert(key.clone(), resp.clone());
        assert_eq!(cache.get(&same_key), Some(resp.clone()));
        assert!(cache.get(&different_sort_key).is_none());

        std::thread::sleep(Duration::from_millis(60));
        assert!(cache.get(&key).is_none());

        cache.insert(key.clone(), resp);
        cache.clear();
        assert!(cache.get(&key).is_none());
    }

    #[tokio::test]
    async fn missing_curseforge_key_reports_error_only_for_curseforge() {
        let tokens = SearchTokens::default();
        let response = execute_online_search(
            "sodium",
            &["curseforge".to_string()],
            None,
            5,
            None,
            &tokens,
        )
        .await;
        assert!(response.results.is_empty());
        assert_eq!(
            response
                .errors_by_provider
                .get("curseforge")
                .map(String::as_str),
            Some("MissingCurseForgeKey")
        );
    }
}
