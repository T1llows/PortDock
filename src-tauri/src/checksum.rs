use reqwest::header::USER_AGENT;
use serde::{Deserialize, Serialize};
use std::time::Duration;

use crate::providers::{auth_header_for_provider, url_matches_repo_host, AssetInfo, ProviderKind};

pub const MAX_CHECKSUM_FILE_BYTES: u64 = 1024 * 1024;
const CHECKSUM_FETCH_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_CANDIDATES: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChecksumAlgorithm {
    Sha256,
    Sha512,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpectedChecksum {
    pub algorithm: ChecksumAlgorithm,
    pub hex: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum ChecksumVerification {
    Verified {
        sha256: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        algorithm: Option<ChecksumAlgorithm>,
    },
    Mismatch {
        expected: String,
        actual: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        algorithm: Option<ChecksumAlgorithm>,
    },
    Unavailable {
        actual: String,
    },
    Skipped,
}

/// Normalizes a SHA-256 string (optional `sha256:` prefix, 64 ASCII hex chars) to lowercase.
pub fn normalize_sha256_hex(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex = if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("sha256:") {
        trimmed[7..].trim()
    } else {
        trimmed
    };

    if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

/// Normalizes a SHA-512 string (optional `sha512:` prefix, 128 ASCII hex chars) to lowercase.
pub fn normalize_sha512_hex(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let hex = if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("sha512:") {
        trimmed[7..].trim()
    } else {
        trimmed
    };

    if hex.len() == 128 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

/// Parses an API-provided digest string (`sha512:...` or `sha256:...` or bare hex).
pub fn parse_expected_api_digest(raw: &str) -> Option<ExpectedChecksum> {
    if let Some(hex) = normalize_sha512_hex(raw) {
        return Some(ExpectedChecksum {
            algorithm: ChecksumAlgorithm::Sha512,
            hex,
        });
    }
    if let Some(hex) = normalize_sha256_hex(raw) {
        return Some(ExpectedChecksum {
            algorithm: ChecksumAlgorithm::Sha256,
            hex,
        });
    }
    None
}

/// Formats raw digest bytes as a lowercase hexadecimal string.
pub fn format_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Formats raw SHA-256 digest bytes as a lowercase hexadecimal string.
pub fn format_sha256_hex(bytes: &[u8]) -> String {
    format_hex(bytes)
}

fn checksum_candidate_rank(candidate_name: &str, target_asset_name: &str) -> Option<u8> {
    let cand = candidate_name.trim().to_ascii_lowercase();
    let target = target_asset_name.trim().to_ascii_lowercase();

    if cand.is_empty() || cand == target {
        return None;
    }

    if cand == format!("{target}.sha256")
        || cand == format!("{target}.sha256sum")
        || cand == format!("{target}.sha256.txt")
    {
        return Some(0);
    }

    if cand.contains("sha256sum") {
        return Some(1);
    }

    if cand == "checksums.txt"
        || cand == "checksums.sha256"
        || cand == "sha256.txt"
        || (cand.contains("checksum") && cand.contains("sha256"))
    {
        return Some(2);
    }

    if cand.ends_with(".sha256") || cand.ends_with(".sha256sum") {
        return Some(3);
    }

    None
}

/// Returns up to 5 compatible checksum assets from the same release, sorted by priority.
/// Skips the target asset itself and any asset larger than 1 MB (`size == 0` is allowed
/// when a provider omits asset size, and enforced while reading the HTTP response).
pub fn find_checksum_candidates<'a>(
    release_assets: &'a [AssetInfo],
    target_asset_name: &str,
) -> Vec<&'a AssetInfo> {
    let mut ranked: Vec<(u8, &'a AssetInfo)> = release_assets
        .iter()
        .filter(|asset| asset.size <= MAX_CHECKSUM_FILE_BYTES)
        .filter_map(|asset| {
            checksum_candidate_rank(&asset.name, target_asset_name).map(|rank| (rank, asset))
        })
        .collect();

    ranked.sort_by_key(|(rank, asset)| (*rank, asset.name.to_ascii_lowercase()));
    ranked
        .into_iter()
        .take(MAX_CANDIDATES)
        .map(|(_, asset)| asset)
        .collect()
}

fn clean_filename(raw: &str) -> &str {
    let mut s = raw.trim();
    if let Some(rest) = s.strip_prefix('*') {
        s = rest.trim();
    }
    while let Some(rest) = s.strip_prefix("./").or_else(|| s.strip_prefix(".\\")) {
        s = rest;
    }
    s
}

fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

fn filenames_match_exact(entry_name: &str, target_name: &str) -> bool {
    clean_filename(entry_name).eq_ignore_ascii_case(clean_filename(target_name))
}

fn filenames_match_base(entry_name: &str, target_name: &str) -> bool {
    basename(clean_filename(entry_name)).eq_ignore_ascii_case(basename(clean_filename(target_name)))
}

fn parse_checksum_line(line: &str) -> Option<(String, Option<String>)> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }

    // Format 2: BSD / OpenSSL `SHA256 (filename) = <64-hex>` or `SHA256(filename)= <64-hex>`
    if trimmed.len() > 6 && trimmed[..6].eq_ignore_ascii_case("sha256") {
        let rest = trimmed[6..].trim_start();
        if let Some(after_open) = rest.strip_prefix('(') {
            if let Some((file_part, hash_part)) = after_open.split_once(')') {
                let hash_raw = hash_part.trim().strip_prefix('=')?.trim();
                if let Some(hash) = normalize_sha256_hex(hash_raw) {
                    let file = file_part.trim();
                    if !file.is_empty() {
                        return Some((hash, Some(file.to_string())));
                    }
                }
            }
        }
    }

    // Format 4: Standalone hash `<64-hex>` or `sha256:<64-hex>`
    if !trimmed.contains(char::is_whitespace) {
        if let Some(hash) = normalize_sha256_hex(trimmed) {
            return Some((hash, None));
        }
    }

    // Format 1: GNU coreutils / shasum `<64-hex>  <filename>` or `<64-hex> *<filename>`
    if let Some((first, rest)) = trimmed.split_once(char::is_whitespace) {
        let candidate_hash = first.trim_end_matches(':');
        if let Some(hash) = normalize_sha256_hex(candidate_hash) {
            let file = rest.trim();
            if !file.is_empty() {
                return Some((hash, Some(file.to_string())));
            }
        }
    }

    // Format 3: Reversed `<filename> <64-hex>` or `<filename>: <64-hex>`
    if let Some((file_part, last)) = trimmed.rsplit_once(char::is_whitespace) {
        if let Some(hash) = normalize_sha256_hex(last) {
            let file = file_part.trim().trim_end_matches(':').trim();
            if !file.is_empty() {
                return Some((hash, Some(file.to_string())));
            }
        }
    }

    None
}

/// Parses a checksum file's text to extract the expected SHA-256 hex digest for `target_asset_name`.
/// Matches exact filenames first, then basenames (`./dir/app.zip` -> `app.zip`).
/// Standalone hashes (without filename) are accepted only when `is_single_asset_file` is `true`.
pub fn parse_sha256_from_checksum_text(
    content: &str,
    target_asset_name: &str,
    is_single_asset_file: bool,
) -> Option<String> {
    let mut basename_match: Option<String> = None;
    let mut standalone_match: Option<String> = None;

    for line in content.lines() {
        let Some((hash, maybe_file)) = parse_checksum_line(line) else {
            continue;
        };

        match maybe_file {
            Some(file) => {
                if filenames_match_exact(&file, target_asset_name) {
                    return Some(hash);
                }
                if basename_match.is_none() && filenames_match_base(&file, target_asset_name) {
                    basename_match = Some(hash);
                }
            }
            None if is_single_asset_file && standalone_match.is_none() => {
                standalone_match = Some(hash);
            }
            None => {}
        }
    }

    basename_match.or(standalone_match)
}

async fn fetch_checksum_text(
    client: &reqwest::Client,
    asset: &AssetInfo,
    provider: &ProviderKind,
    repo_base_url: &str,
    auth_token: Option<&str>,
) -> Option<String> {
    let mut req = client
        .get(&asset.download_url)
        .timeout(CHECKSUM_FETCH_TIMEOUT)
        .header(USER_AGENT, concat!("PortDock/", env!("CARGO_PKG_VERSION")));

    if let Some((name, value)) = auth_token
        .filter(|_| url_matches_repo_host(provider, repo_base_url, &asset.download_url))
        .and_then(|t| auth_header_for_provider(provider, t))
    {
        req = req.header(name, value);
    }

    let mut resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    if let Some(len) = resp.content_length() {
        if len > MAX_CHECKSUM_FILE_BYTES {
            return None;
        }
    }

    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if buf.len() as u64 + chunk.len() as u64 > MAX_CHECKSUM_FILE_BYTES {
            return None;
        }
        buf.extend_from_slice(&chunk);
    }

    String::from_utf8(buf).ok()
}

/// Resolves the expected SHA-256 hex digest using API `digest` first, then compatible
/// checksum assets (< 1 MB) from the same release.
pub async fn resolve_expected_sha256(
    client: &reqwest::Client,
    target_asset_name: &str,
    api_digest: Option<&str>,
    release_assets: &[AssetInfo],
    provider: &ProviderKind,
    repo_base_url: &str,
    auth_token: Option<&str>,
) -> Option<String> {
    if let Some(digest) = api_digest.and_then(normalize_sha256_hex) {
        return Some(digest);
    }

    let candidates = find_checksum_candidates(release_assets, target_asset_name);
    for candidate in candidates {
        let is_single = checksum_candidate_rank(&candidate.name, target_asset_name) == Some(0);
        if let Some(text) =
            fetch_checksum_text(client, candidate, provider, repo_base_url, auth_token).await
        {
            if let Some(hash) = parse_sha256_from_checksum_text(&text, target_asset_name, is_single)
            {
                return Some(hash);
            }
        }
    }

    None
}

/// Resolves the expected checksum using API `digest` (`sha512:` or `sha256:`) first,
/// then compatible SHA-256 checksum assets (< 1 MB) from the same release.
pub async fn resolve_expected_checksum(
    client: &reqwest::Client,
    target_asset_name: &str,
    api_digest: Option<&str>,
    release_assets: &[AssetInfo],
    provider: &ProviderKind,
    repo_base_url: &str,
    auth_token: Option<&str>,
) -> Option<ExpectedChecksum> {
    if let Some(expected) = api_digest.and_then(parse_expected_api_digest) {
        return Some(expected);
    }

    let hex = resolve_expected_sha256(
        client,
        target_asset_name,
        None,
        release_assets,
        provider,
        repo_base_url,
        auth_token,
    )
    .await?;

    Some(ExpectedChecksum {
        algorithm: ChecksumAlgorithm::Sha256,
        hex,
    })
}

/// Compares an optional expected SHA-256/SHA-512 checksum against calculated digests (case-insensitive).
pub fn compare_expected_checksum(
    expected: Option<ExpectedChecksum>,
    actual_sha256: String,
    actual_sha512: String,
) -> ChecksumVerification {
    let actual_sha256_lower = actual_sha256.to_ascii_lowercase();
    let actual_sha512_lower = actual_sha512.to_ascii_lowercase();

    match expected {
        Some(ExpectedChecksum {
            algorithm: ChecksumAlgorithm::Sha512,
            hex,
        }) => {
            let exp_lower = hex.to_ascii_lowercase();
            if exp_lower == actual_sha512_lower {
                ChecksumVerification::Verified {
                    sha256: actual_sha512_lower,
                    algorithm: Some(ChecksumAlgorithm::Sha512),
                }
            } else {
                ChecksumVerification::Mismatch {
                    expected: exp_lower,
                    actual: actual_sha512_lower,
                    algorithm: Some(ChecksumAlgorithm::Sha512),
                }
            }
        }
        Some(ExpectedChecksum {
            algorithm: ChecksumAlgorithm::Sha256,
            hex,
        }) => {
            let exp_lower = hex.to_ascii_lowercase();
            if exp_lower == actual_sha256_lower {
                ChecksumVerification::Verified {
                    sha256: actual_sha256_lower,
                    algorithm: Some(ChecksumAlgorithm::Sha256),
                }
            } else {
                ChecksumVerification::Mismatch {
                    expected: exp_lower,
                    actual: actual_sha256_lower,
                    algorithm: Some(ChecksumAlgorithm::Sha256),
                }
            }
        }
        None => ChecksumVerification::Unavailable {
            actual: actual_sha256_lower,
        },
    }
}

/// Compares an optional expected SHA-256 hash against the actual calculated digest (case-insensitive).
pub fn compare_checksums(expected: Option<String>, actual: String) -> ChecksumVerification {
    let actual_lower = actual.to_ascii_lowercase();
    match expected {
        Some(exp) => {
            let exp_lower = exp.to_ascii_lowercase();
            if exp_lower == actual_lower {
                ChecksumVerification::Verified {
                    sha256: actual_lower,
                    algorithm: None,
                }
            } else {
                ChecksumVerification::Mismatch {
                    expected: exp_lower,
                    actual: actual_lower,
                    algorithm: None,
                }
            }
        }
        None => ChecksumVerification::Unavailable {
            actual: actual_lower,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_HASH_A: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const SAMPLE_HASH_B: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    fn mock_asset(name: &str, size: u64) -> AssetInfo {
        AssetInfo {
            id: name.to_string(),
            name: name.to_string(),
            size,
            download_url: format!("https://example.com/{name}"),
            content_type: None,
            download_count: None,
            digest: None,
            external_only: false,
        }
    }

    #[test]
    fn normalize_sha256_accepts_prefix_and_uppercase() {
        let upper = format!("  SHA256:{}  ", SAMPLE_HASH_A.to_ascii_uppercase());
        assert_eq!(normalize_sha256_hex(&upper).as_deref(), Some(SAMPLE_HASH_A));
        assert_eq!(
            normalize_sha256_hex(&format!("sha256:{SAMPLE_HASH_B}")).as_deref(),
            Some(SAMPLE_HASH_B)
        );
        assert_eq!(
            normalize_sha256_hex(SAMPLE_HASH_A).as_deref(),
            Some(SAMPLE_HASH_A)
        );
    }

    #[test]
    fn normalize_sha256_rejects_invalid_values() {
        assert_eq!(normalize_sha256_hex(""), None);
        assert_eq!(normalize_sha256_hex("abc123"), None);
        assert_eq!(normalize_sha256_hex(&"z".repeat(64)), None);
        assert_eq!(normalize_sha256_hex(&"a".repeat(63)), None);
        assert_eq!(
            normalize_sha256_hex("md5:d41d8cd98f00b204e9800998ecf8427e"),
            None
        );
    }

    #[test]
    fn parses_gnu_bsd_reversed_and_standalone_formats() {
        let gnu =
            format!("# comment\n{SAMPLE_HASH_A} *other.zip\n{SAMPLE_HASH_B}  ./dist/app.zip\n");
        assert_eq!(
            parse_sha256_from_checksum_text(&gnu, "app.zip", false).as_deref(),
            Some(SAMPLE_HASH_B)
        );

        let bsd = format!(
            "SHA256 (app.zip) = {}\n",
            SAMPLE_HASH_A.to_ascii_uppercase()
        );
        assert_eq!(
            parse_sha256_from_checksum_text(&bsd, "app.zip", false).as_deref(),
            Some(SAMPLE_HASH_A)
        );

        let reversed = format!("app.zip: {SAMPLE_HASH_B}\n");
        assert_eq!(
            parse_sha256_from_checksum_text(&reversed, "app.zip", false).as_deref(),
            Some(SAMPLE_HASH_B)
        );

        let standalone = format!("{SAMPLE_HASH_A}\n");
        assert_eq!(
            parse_sha256_from_checksum_text(&standalone, "app.zip", true).as_deref(),
            Some(SAMPLE_HASH_A)
        );
        assert_eq!(
            parse_sha256_from_checksum_text(&standalone, "app.zip", false),
            None
        );
    }

    #[test]
    fn finds_and_ranks_checksum_candidates_skipping_large_files() {
        let assets = vec![
            mock_asset("app.zip", 500_000),
            mock_asset("other.sha256", 128),
            mock_asset("checksums.txt", 256),
            mock_asset("SHA256SUMS.txt", 256),
            mock_asset("app.zip.sha256", 128),
            mock_asset("huge-SHA256SUMS.txt", MAX_CHECKSUM_FILE_BYTES + 1),
        ];

        let candidates = find_checksum_candidates(&assets, "app.zip");
        let names: Vec<&str> = candidates.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "app.zip.sha256",
                "SHA256SUMS.txt",
                "checksums.txt",
                "other.sha256"
            ]
        );
    }

    #[test]
    fn compare_checksums_handles_all_outcomes() {
        assert_eq!(
            compare_checksums(
                Some(SAMPLE_HASH_A.to_ascii_uppercase()),
                SAMPLE_HASH_A.to_string(),
            ),
            ChecksumVerification::Verified {
                sha256: SAMPLE_HASH_A.to_string(),
                algorithm: None,
            }
        );

        assert_eq!(
            compare_checksums(Some(SAMPLE_HASH_A.to_string()), SAMPLE_HASH_B.to_string()),
            ChecksumVerification::Mismatch {
                expected: SAMPLE_HASH_A.to_string(),
                actual: SAMPLE_HASH_B.to_string(),
                algorithm: None,
            }
        );

        assert_eq!(
            compare_checksums(None, SAMPLE_HASH_A.to_string()),
            ChecksumVerification::Unavailable {
                actual: SAMPLE_HASH_A.to_string(),
            }
        );
    }

    #[test]
    fn parses_and_compares_sha512_digests() {
        let sha512_a = "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e";
        let sha512_b = "b109f3bbbc244eb82441917ed06d618b9008dd09b3befd1b5e07394c706a8bb980b1d7785e5976ec049b46df5f1326af5a2ea6d103fd07c95385ffab0cacbc86";

        let parsed =
            parse_expected_api_digest(&format!("SHA512:{}", sha512_a.to_ascii_uppercase()))
                .expect("sha512 digest");
        assert_eq!(parsed.algorithm, ChecksumAlgorithm::Sha512);
        assert_eq!(parsed.hex, sha512_a);

        assert_eq!(
            compare_expected_checksum(
                Some(parsed.clone()),
                SAMPLE_HASH_A.to_string(),
                sha512_a.to_string(),
            ),
            ChecksumVerification::Verified {
                sha256: sha512_a.to_string(),
                algorithm: Some(ChecksumAlgorithm::Sha512),
            }
        );

        assert_eq!(
            compare_expected_checksum(
                Some(parsed),
                SAMPLE_HASH_A.to_string(),
                sha512_b.to_string(),
            ),
            ChecksumVerification::Mismatch {
                expected: sha512_a.to_string(),
                actual: sha512_b.to_string(),
                algorithm: Some(ChecksumAlgorithm::Sha512),
            }
        );

        assert_eq!(normalize_sha512_hex("sha512:short"), None);
    }
}
