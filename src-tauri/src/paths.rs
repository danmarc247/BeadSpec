//! Cross-platform user directory and file identity helpers.
//!
//! Centralizes home directory resolution (so Windows with `HOME` unset falls
//! back cleanly to `USERPROFILE` / `HOMEDRIVE`+`HOMEPATH`) and filesystem
//! identity comparison (so case-insensitive filesystems on macOS and Windows
//! deduplicate aliases like `~/Projects` and `~/projects` without collapsing
//! distinct directories on case-sensitive filesystems).

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// Return the current user's home directory, checking `HOME`, `USERPROFILE`,
/// and `HOMEDRIVE` + `HOMEPATH` in order (skipping empty values).
pub fn home_dir() -> Option<PathBuf> {
    home_dir_from(|name| std::env::var_os(name))
}

/// Pure, testable core of [`home_dir`] accepting a custom environment lookup.
pub(crate) fn home_dir_from<F>(get_env: F) -> Option<PathBuf>
where
    F: Fn(&str) -> Option<OsString>,
{
    let non_empty = |name: &str| get_env(name).filter(|value| !value.is_empty());

    if let Some(home) = non_empty("HOME") {
        return Some(PathBuf::from(home));
    }
    if let Some(profile) = non_empty("USERPROFILE") {
        return Some(PathBuf::from(profile));
    }
    if let (Some(drive), Some(path)) = (non_empty("HOMEDRIVE"), non_empty("HOMEPATH")) {
        let mut combined = drive;
        combined.push(path);
        return Some(PathBuf::from(combined));
    }
    None
}

/// The identifier in `tauri.conf.json`, which names the app's data folder.
const APP_IDENTIFIER: &str = "com.beadsspec.app";

/// The folder Tauri calls `app_data_dir`, for programs that run without Tauri.
pub fn app_data_dir() -> Option<PathBuf> {
    app_data_dir_from(|name| std::env::var_os(name))
}

fn app_data_dir_from<F>(get_env: F) -> Option<PathBuf>
where
    F: Fn(&str) -> Option<OsString>,
{
    let folder = |name: &str| {
        get_env(name)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let base = if cfg!(windows) {
        folder("APPDATA")?
    } else if cfg!(target_os = "macos") {
        home_dir_from(get_env)?.join("Library/Application Support")
    } else {
        folder("XDG_DATA_HOME").or_else(|| Some(home_dir_from(get_env)?.join(".local/share")))?
    };
    Some(base.join(APP_IDENTIFIER))
}

/// Return the current user's login name (`USER` on Unix, `USERNAME` on Windows).
pub fn current_username() -> Option<String> {
    current_username_from(|name| std::env::var(name).ok())
}

pub(crate) fn current_username_from<F>(get_env: F) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    let non_empty = |name: &str| get_env(name).filter(|value| !value.is_empty());
    non_empty("USER").or_else(|| non_empty("USERNAME"))
}

/// Opaque identity of an existing file or directory on disk.
///
/// Two paths with equal [`FileIdentity`] refer to the same underlying
/// directory or file, even when reached through different casing on macOS /
/// Windows or via symlinks.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum FileIdentity {
    #[cfg(unix)]
    Unix { dev: u64, ino: u64 },
    #[cfg(not(unix))]
    CanonicalPath(String),
}

/// Compute the underlying filesystem identity of an existing path.
/// Returns `None` if the path does not exist or cannot be inspected.
pub fn file_identity(path: &Path) -> Option<FileIdentity> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let meta = std::fs::metadata(path).ok()?;
        Some(FileIdentity::Unix {
            dev: meta.dev(),
            ino: meta.ino(),
        })
    }
    #[cfg(not(unix))]
    {
        let canonical = std::fs::canonicalize(path).ok()?;
        let text = canonical.to_string_lossy();
        // Linux filesystems accessed via WSL UNC paths are case-sensitive,
        // whereas local Windows NTFS paths are case-insensitive.
        let lower = text.to_ascii_lowercase();
        let is_wsl_unc = lower.starts_with(r"\\?\unc\wsl.localhost\")
            || lower.starts_with(r"\\?\unc\wsl$\")
            || lower.starts_with(r"\\wsl.localhost\")
            || lower.starts_with(r"\\wsl$\");
        let key = if is_wsl_unc {
            text.into_owned()
        } else {
            text.to_lowercase()
        };
        Some(FileIdentity::CanonicalPath(key))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
        let map: HashMap<String, OsString> = pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), OsString::from(*v)))
            .collect();
        move |name: &str| map.get(name).cloned()
    }

    #[test]
    fn the_data_folder_is_named_like_in_the_app_configuration() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], APP_IDENTIFIER);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_data_folder_follows_the_environment() {
        let home = ("HOME", "/home/alice");
        let default = Some(PathBuf::from("/home/alice/.local/share/com.beadsspec.app"));
        assert_eq!(app_data_dir_from(lookup(&[home])), default);
        // Tauri ignores a relative folder here as well.
        let relative = lookup(&[home, ("XDG_DATA_HOME", "data")]);
        assert_eq!(app_data_dir_from(relative), default);
        let own = lookup(&[home, ("XDG_DATA_HOME", "/data")]);
        assert_eq!(
            app_data_dir_from(own),
            Some(PathBuf::from("/data/com.beadsspec.app"))
        );
    }

    #[test]
    fn home_dir_uses_home_when_set() {
        let dir = home_dir_from(lookup(&[
            ("HOME", "/home/alice"),
            ("USERPROFILE", r"C:\Users\alice"),
        ]));
        assert_eq!(dir, Some(PathBuf::from("/home/alice")));
    }

    #[test]
    fn home_dir_falls_back_to_userprofile_when_home_unset_or_empty() {
        let unset = home_dir_from(lookup(&[("USERPROFILE", r"C:\Users\alice")]));
        assert_eq!(unset, Some(PathBuf::from(r"C:\Users\alice")));

        let empty = home_dir_from(lookup(&[("HOME", ""), ("USERPROFILE", r"C:\Users\alice")]));
        assert_eq!(empty, Some(PathBuf::from(r"C:\Users\alice")));
    }

    #[test]
    fn home_dir_falls_back_to_homedrive_and_homepath() {
        let dir = home_dir_from(lookup(&[
            ("HOMEDRIVE", "C:"),
            ("HOMEPATH", r"\Users\alice"),
        ]));
        assert_eq!(dir, Some(PathBuf::from(r"C:\Users\alice")));

        // Partial HOMEDRIVE without HOMEPATH must not produce a bogus path.
        assert_eq!(home_dir_from(lookup(&[("HOMEDRIVE", "C:")])), None);
        assert_eq!(home_dir_from(lookup(&[])), None);
    }

    #[test]
    fn current_username_falls_back_to_windows_username() {
        let map = |pairs: &[(&str, &str)]| {
            let m: HashMap<String, String> = pairs
                .iter()
                .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
                .collect();
            move |k: &str| m.get(k).cloned()
        };
        assert_eq!(
            current_username_from(map(&[("USERNAME", "alice")])),
            Some("alice".into())
        );
        assert_eq!(
            current_username_from(map(&[("USER", ""), ("USERNAME", "bob")])),
            Some("bob".into())
        );
        assert_eq!(
            current_username_from(map(&[("USER", "carol"), ("USERNAME", "bob")])),
            Some("carol".into())
        );
    }

    #[test]
    fn file_identity_distinguishes_separate_directories() {
        let tmp = tempfile::tempdir().unwrap();
        let a = tmp.path().join("dir-a");
        let b = tmp.path().join("dir-b");
        std::fs::create_dir(&a).unwrap();
        std::fs::create_dir(&b).unwrap();

        let id_a = file_identity(&a).expect("dir-a identity");
        let id_b = file_identity(&b).expect("dir-b identity");
        assert_eq!(id_a, file_identity(&a).unwrap());
        assert_ne!(id_a, id_b);
        assert!(file_identity(&tmp.path().join("missing")).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn file_identity_matches_symlink_alias_on_unix() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().join("Projects");
        let alias = tmp.path().join("projects");
        std::fs::create_dir(&real).unwrap();
        std::os::unix::fs::symlink(&real, &alias).unwrap();

        assert_eq!(file_identity(&real), file_identity(&alias));
    }

    #[cfg(windows)]
    #[test]
    fn file_identity_matches_case_variant_on_windows() {
        let tmp = tempfile::tempdir().unwrap();
        let real = tmp.path().join("Projects");
        let variant = tmp.path().join("projects");
        std::fs::create_dir(&real).unwrap();

        assert_eq!(file_identity(&real), file_identity(&variant));
    }
}
