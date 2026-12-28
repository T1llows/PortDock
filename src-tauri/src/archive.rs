use std::collections::HashSet;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use zip::ZipArchive;

/// Replaces invalid filesystem characters so a string is safe as a single path segment.
pub fn sanitize_path_segment(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();

    let trimmed = cleaned.trim_matches(|c: char| c == ' ' || c == '.');
    if trimmed.is_empty() {
        "port".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Normalizes a ZIP entry path to forward slashes without leading `./` or `/`.
fn normalize_zip_entry(raw: &str) -> String {
    let replaced = raw.replace('\\', "/");
    let mut s = replaced.as_str();
    while let Some(rest) = s.strip_prefix("./").or_else(|| s.strip_prefix('/')) {
        s = rest;
    }
    s.to_string()
}

fn is_ignored_metadata(normalized: &str) -> bool {
    if normalized.is_empty() {
        return true;
    }
    if normalized == "__MACOSX" || normalized.starts_with("__MACOSX/") {
        return true;
    }
    let file_name = normalized
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("");
    file_name == ".DS_Store"
}

/// Detects whether all meaningful entries in a ZIP archive share a single redundant
/// top-level directory (e.g., `Port1/game.exe`, `Port1/data/...`).
///
/// Returns `Some("Port1")` if extracting directly would cause unnecessary nesting
/// (`Port1/Port1/`), or `None` if entries are already flat or have multiple roots.
pub fn detect_redundant_root_dir<I, S>(entry_paths: I) -> Option<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut roots: HashSet<String> = HashSet::new();

    for raw in entry_paths {
        let normalized = normalize_zip_entry(raw.as_ref());
        if is_ignored_metadata(&normalized) {
            continue;
        }

        let is_dir = normalized.ends_with('/');
        let trimmed = normalized.trim_end_matches('/');
        if trimmed.is_empty() {
            continue;
        }

        let mut parts = trimmed.split('/').filter(|p| !p.is_empty());
        let first = parts.next()?;
        if first == ".." || first == "." {
            return None;
        }
        let has_nested = parts.next().is_some();

        // A file sitting directly at the archive root means there is no redundant root folder.
        if !has_nested && !is_dir {
            return None;
        }

        roots.insert(first.to_string());
        if roots.len() > 1 {
            return None;
        }
    }

    if roots.len() == 1 {
        roots.into_iter().next()
    } else {
        None
    }
}

/// Builds a backup directory name: `<repo>_<version>_<timestamp>`.
pub fn build_backup_dir_name(repo_name: &str, version: Option<&str>, timestamp: &str) -> String {
    let safe_repo = sanitize_path_segment(repo_name);
    let safe_version = version
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(sanitize_path_segment)
        .unwrap_or_else(|| "unknown".to_string());
    let safe_ts = sanitize_path_segment(timestamp);

    format!("{safe_repo}_{safe_version}_{safe_ts}")
}

/// Validates that a relative path does not escape its destination directory (Zip Slip protection).
fn safe_relative_path(raw: &str) -> Option<PathBuf> {
    let normalized = normalize_zip_entry(raw);
    let candidate = Path::new(&normalized);
    let mut out = PathBuf::new();

    for component in candidate.components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }

    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

/// Extracts a `.zip` archive into `dest_dir`, automatically stripping a single
/// redundant root folder if detected.
pub fn extract_zip_archive(
    zip_path: &Path,
    dest_dir: &Path,
    cancel_flag: &AtomicBool,
    mut on_progress: impl FnMut(usize, usize),
) -> Result<(), String> {
    let file = File::open(zip_path).map_err(|e| {
        format!(
            "No se pudo abrir el archivo ZIP {}: {e}",
            zip_path.display()
        )
    })?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| format!("El archivo ZIP no es válido o está dañado: {e}"))?;

    let total = archive.len();
    let mut entry_names = Vec::with_capacity(total);
    for i in 0..total {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("Error leyendo entrada ZIP #{i}: {e}"))?;
        entry_names.push(entry.name().to_string());
    }

    let redundant_root = detect_redundant_root_dir(&entry_names);

    fs::create_dir_all(dest_dir).map_err(|e| {
        format!(
            "No se pudo crear carpeta destino {}: {e}",
            dest_dir.display()
        )
    })?;

    for i in 0..total {
        if cancel_flag.load(Ordering::Relaxed) {
            return Err("Descarga cancelada por el usuario".to_string());
        }

        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Error extrayendo entrada ZIP #{i}: {e}"))?;

        let raw_name = entry.name().to_string();
        let normalized = normalize_zip_entry(&raw_name);
        if is_ignored_metadata(&normalized) {
            on_progress(i + 1, total);
            continue;
        }

        let stripped = match redundant_root.as_deref() {
            Some(root) => {
                if normalized == root || normalized == format!("{root}/") {
                    on_progress(i + 1, total);
                    continue;
                }
                normalized
                    .strip_prefix(&format!("{root}/"))
                    .unwrap_or(&normalized)
                    .to_string()
            }
            None => normalized,
        };

        let is_dir = entry.is_dir() || raw_name.ends_with('/') || raw_name.ends_with('\\');
        let Some(relative) = safe_relative_path(&stripped) else {
            return Err(format!(
                "Ruta insegura detectada dentro del ZIP: {raw_name}"
            ));
        };

        let out_path = dest_dir.join(relative);
        if is_dir {
            fs::create_dir_all(&out_path)
                .map_err(|e| format!("No se pudo crear carpeta {}: {e}", out_path.display()))?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| {
                    format!("No se pudo crear carpeta padre {}: {e}", parent.display())
                })?;
            }
            let mut out_file = File::create(&out_path)
                .map_err(|e| format!("No se pudo crear archivo {}: {e}", out_path.display()))?;
            io::copy(&mut entry, &mut out_file)
                .map_err(|e| format!("Error escribiendo archivo {}: {e}", out_path.display()))?;

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if let Some(mode) = entry.unix_mode() {
                    let _ = fs::set_permissions(&out_path, fs::Permissions::from_mode(mode));
                }
            }
        }

        on_progress(i + 1, total);
    }

    Ok(())
}

/// Moves a single file into `backup_file` (creating parent dirs).
/// Falls back to copy + remove if renaming across volumes fails.
pub fn move_file_to_backup(source_file: &Path, backup_file: &Path) -> Result<(), String> {
    if let Some(parent) = backup_file.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!(
                "No se pudo crear carpeta de backups {}: {e}",
                parent.display()
            )
        })?;
    }

    match fs::rename(source_file, backup_file) {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(source_file, backup_file).map_err(|e| {
                format!(
                    "No se pudo copiar {} a {}: {e}",
                    source_file.display(),
                    backup_file.display()
                )
            })?;
            fs::remove_file(source_file).map_err(|e| {
                format!(
                    "Backup creado, pero no se pudo eliminar el archivo anterior {}: {e}",
                    source_file.display()
                )
            })
        }
    }
}

/// Moves an existing installation directory into `backup_dir`.
/// Falls back to recursive copy + remove if renaming across volumes fails.
pub fn move_dir_to_backup(source_dir: &Path, backup_dir: &Path) -> Result<(), String> {
    if let Some(parent) = backup_dir.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!(
                "No se pudo crear carpeta de backups {}: {e}",
                parent.display()
            )
        })?;
    }

    match fs::rename(source_dir, backup_dir) {
        Ok(()) => Ok(()),
        Err(_) => {
            copy_dir_recursive(source_dir, backup_dir)?;
            fs::remove_dir_all(source_dir).map_err(|e| {
                format!(
                    "Backup creado, pero no se pudo limpiar la carpeta anterior {}: {e}",
                    source_dir.display()
                )
            })
        }
    }
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst)
        .map_err(|e| format!("No se pudo crear carpeta {}: {e}", dst.display()))?;

    let entries =
        fs::read_dir(src).map_err(|e| format!("No se pudo leer carpeta {}: {e}", src.display()))?;

    for entry_res in entries {
        let entry = entry_res.map_err(|e| format!("Error leyendo entrada: {e}"))?;
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Error leyendo tipo de entrada: {e}"))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());

        if file_type.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to).map_err(|e| {
                format!(
                    "No se pudo copiar {} a {}: {e}",
                    from.display(),
                    to.display()
                )
            })?;
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::time::{SystemTime, UNIX_EPOCH};
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("portdock_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_test_zip(zip_path: &Path, entries: &[(&str, &[u8])]) {
        let file = File::create(zip_path).unwrap();
        let mut writer = ZipWriter::new(file);
        let options = SimpleFileOptions::default();

        for (name, data) in entries {
            if name.ends_with('/') {
                writer.add_directory(*name, options).unwrap();
            } else {
                writer.start_file(*name, options).unwrap();
                writer.write_all(data).unwrap();
            }
        }
        writer.finish().unwrap();
    }

    #[test]
    fn detects_single_redundant_root_with_dir_entry() {
        let entries = ["Port1/", "Port1/game.exe", "Port1/assets/data.bin"];
        assert_eq!(detect_redundant_root_dir(entries), Some("Port1".into()));
    }

    #[test]
    fn detects_single_redundant_root_without_explicit_dir_entry() {
        let entries = ["Port1/game.exe", "Port1/assets/data.bin"];
        assert_eq!(detect_redundant_root_dir(entries), Some("Port1".into()));
    }

    #[test]
    fn ignores_macos_metadata_when_detecting_root() {
        let entries = [
            "Port1/game.exe",
            "__MACOSX/Port1/._game.exe",
            "Port1/.DS_Store",
        ];
        assert_eq!(detect_redundant_root_dir(entries), Some("Port1".into()));
    }

    #[test]
    fn returns_none_for_multiple_roots_or_root_files() {
        assert_eq!(
            detect_redundant_root_dir(["Port1/game.exe", "Other/readme.txt"]),
            None
        );
        assert_eq!(
            detect_redundant_root_dir(["game.exe", "assets/data.bin"]),
            None
        );
        assert_eq!(detect_redundant_root_dir::<[&str; 0], _>([]), None);
    }

    #[test]
    fn builds_sanitized_backup_dir_name() {
        assert_eq!(
            build_backup_dir_name("My:Port*", Some("v1.2/alpha"), "20261224_010500"),
            "My_Port__v1.2_alpha_20261224_010500"
        );
        assert_eq!(
            build_backup_dir_name("sample-port", None, "20261224_010500"),
            "sample-port_unknown_20261224_010500"
        );
    }

    #[test]
    fn extracts_zip_flattening_redundant_root() {
        let temp = make_temp_dir("flatten");
        let zip_path = temp.join("release.zip");
        let dest_dir = temp.join("extracted");

        write_test_zip(
            &zip_path,
            &[
                ("Port1/", b""),
                ("Port1/game.exe", b"binary"),
                ("Port1/data/config.ini", b"key=val"),
            ],
        );

        let cancel = AtomicBool::new(false);
        extract_zip_archive(&zip_path, &dest_dir, &cancel, |_, _| {}).unwrap();

        assert!(dest_dir.join("game.exe").exists());
        assert!(dest_dir.join("data/config.ini").exists());
        assert!(!dest_dir.join("Port1").exists());

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn extracts_flat_zip_preserving_structure() {
        let temp = make_temp_dir("flat");
        let zip_path = temp.join("flat.zip");
        let dest_dir = temp.join("extracted");

        write_test_zip(
            &zip_path,
            &[("game.exe", b"bin"), ("assets/data.bin", b"123")],
        );

        let cancel = AtomicBool::new(false);
        extract_zip_archive(&zip_path, &dest_dir, &cancel, |_, _| {}).unwrap();

        assert!(dest_dir.join("game.exe").exists());
        assert!(dest_dir.join("assets/data.bin").exists());

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn rejects_zip_slip_entries() {
        let temp = make_temp_dir("slip");
        let zip_path = temp.join("evil.zip");
        let dest_dir = temp.join("extracted");

        write_test_zip(&zip_path, &[("../evil.txt", b"nope")]);

        let cancel = AtomicBool::new(false);
        let result = extract_zip_archive(&zip_path, &dest_dir, &cancel, |_, _| {});
        assert!(result.is_err());

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn moves_single_file_to_backup_preserving_siblings() {
        let temp = make_temp_dir("single_backup");
        let mods_dir = temp.join("mods");
        let backup_file = temp.join("_backups/sodium_old/sodium-0.5.jar");
        fs::create_dir_all(&mods_dir).unwrap();
        let target_mod = mods_dir.join("sodium-0.5.jar");
        let other_mod = mods_dir.join("lithium-0.12.jar");
        fs::write(&target_mod, b"old-sodium").unwrap();
        fs::write(&other_mod, b"keep-lithium").unwrap();

        move_file_to_backup(&target_mod, &backup_file).unwrap();
        assert!(!target_mod.exists());
        assert!(backup_file.exists());
        assert!(other_mod.exists());

        let _ = fs::remove_dir_all(&temp);
    }
}
