//! One-shot `PATH` repair for GUI launches.
//!
//! macOS / Linux GUI apps launched from Finder / Dock / Spotlight inherit a
//! minimal `PATH` (e.g. `/usr/bin:/bin:/usr/sbin:/sbin`) that omits the user's
//! shell-rc additions — `~/.bd/bin`, `/opt/homebrew/bin`, `~/.local/bin`, etc.
//! That breaks every subsequent spawn that relies on tools the user installed
//! into those locations (`bd`, `dolt`, `ruflo`, `openspec`, `gitnexus`, …).
//!
//! `repair_path` runs once at app startup: it asks the user's interactive
//! login shell for its `PATH`, merges it into the inherited `PATH`, and
//! prepends a curated list of fallback install dirs. Subsequent
//! `Command::spawn` calls inherit the result for free.
//!
//! On Windows there is no shell to ask. A running app also keeps the `PATH` it was started with,
//! so the folders in which installers put tools are added on every system.

use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

/// Repair the process `PATH` so spawned tools resolve like they would from a
/// normal interactive shell. Safe to call once at startup; subsequent calls
/// are idempotent.
pub fn repair_path() {
    let original = std::env::var_os("PATH").unwrap_or_default();
    let shell = shell_path();
    let fallbacks: Vec<PathBuf> = fallback_dirs().into_iter().map(expand_tilde).collect();
    let installs = install_dirs();
    let Some(joined) = build_repaired_path(&original, shell.as_deref(), &fallbacks, &installs)
    else {
        return;
    };
    std::env::set_var("PATH", &joined);
    crate::app_log::info(&format!(
        "[env] repaired PATH = {}",
        joined.to_string_lossy()
    ));
}

/// Pure, deterministic core of [`repair_path`]: merges fallback dirs, shell PATH,
/// inherited PATH, and future install dirs without touching process state or spawning a shell.
fn build_repaired_path(
    original: &OsStr,
    shell_path: Option<&str>,
    fallbacks: &[PathBuf],
    installs: &[PathBuf],
) -> Option<OsString> {
    let mut combined: Vec<PathBuf> = Vec::new();

    // 1. Prepend curated fallback dirs that may not appear in either PATH below
    //    (e.g. freshly-installed bd before the user opened a new shell).
    combined.extend(fallbacks.iter().cloned());

    // 2. Pull the user's interactive shell PATH if available (unix only).
    if let Some(shell_path) = shell_path {
        combined.extend(std::env::split_paths(shell_path));
    }

    // 3. Keep the inherited PATH after the shell PATH so anything Tauri set
    //    (test sandboxes, packaged installs) remains reachable as a fallback.
    combined.extend(std::env::split_paths(original));

    // 4. Dedupe while preserving order; drop entries that don't exist.
    let mut seen: HashSet<PathBuf> = HashSet::new();
    let mut kept: Vec<PathBuf> = combined
        .into_iter()
        .filter(|p| !p.as_os_str().is_empty() && p.is_dir() && seen.insert(p.clone()))
        .collect();

    // 5. Tools & Updates can create these while the app runs, so they count without existing.
    //    At the end they never hide a program that was found before.
    kept.extend(
        installs
            .iter()
            .filter(|dir| seen.insert((*dir).clone()))
            .cloned(),
    );

    if kept.is_empty() {
        return None;
    }
    std::env::join_paths(kept.iter()).ok()
}

/// Add the folders of the interactive shell and the usual install folders behind the ones on
/// `PATH`, if one of `tools` is not found. Unlike [`repair_path`] this never changes which
/// program an existing `PATH` finds, and prints nothing.
pub fn complete_path(tools: &[&str]) {
    let original = std::env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<PathBuf> = std::env::split_paths(&original).collect();
    let found = |tool: &&str| {
        let suffixes: &[&str] = if cfg!(windows) {
            &[".exe", ".cmd", ".bat"]
        } else {
            &[""]
        };
        dirs.iter().any(|dir| {
            suffixes
                .iter()
                .any(|suffix| dir.join(format!("{tool}{suffix}")).is_file())
        })
    };
    if tools.iter().all(found) {
        return;
    }
    if let Some(shell_path) = shell_path() {
        dirs.extend(std::env::split_paths(&shell_path));
    }
    dirs.extend(fallback_dirs().into_iter().map(expand_tilde));
    let mut seen = HashSet::new();
    dirs.retain(|dir| seen.insert(dir.clone()));
    if let Ok(joined) = std::env::join_paths(dirs) {
        std::env::set_var("PATH", joined);
    }
}

/// Spawn the user's interactive login shell and capture its `PATH`. Returns
/// `None` on Windows, on shell-spawn failure, or on timeout.
fn shell_path() -> Option<String> {
    if cfg!(windows) {
        return None;
    }
    const START: &str = "__BEADSPEC_PATH_START__";
    const END: &str = "__BEADSPEC_PATH_END__";
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty())?;
    let mut child = Command::new(&shell)
        .arg("-ilc")
        .arg(format!("printf '{START}%s{END}' \"$PATH\""))
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .ok()?;
    let start = std::time::Instant::now();
    let timeout = Duration::from_secs(2);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => {
                use std::io::Read;
                let mut out = String::new();
                if let Some(mut pipe) = child.stdout.take() {
                    let _ = pipe.read_to_string(&mut out);
                }
                let sliced = out
                    .split_once(START)
                    .and_then(|(_, rest)| rest.split_once(END))
                    .map(|(path, _)| path)
                    .unwrap_or(&out);
                let trimmed = sliced.trim();
                return if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed.to_string())
                };
            }
            Ok(Some(_)) => return None,
            Ok(None) => {
                if start.elapsed() > timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(_) => return None,
        }
    }
}

/// OS-keyed list of well-known user-install dirs to prepend, even if absent
/// from both the inherited and shell `PATH`. Mirrors `find_bd`'s fallback list
/// in `src-tauri/src/bd/runner.rs`.
fn fallback_dirs() -> Vec<&'static str> {
    if cfg!(target_os = "macos") {
        vec!["~/.bd/bin", "/opt/homebrew/bin", "/usr/local/bin"]
    } else if cfg!(target_os = "linux") {
        vec!["~/.bd/bin", "~/.local/bin", "/usr/local/bin"]
    } else {
        vec![]
    }
}

/// Where the installers of Tools & Updates put programs.
fn install_dirs() -> Vec<PathBuf> {
    if !cfg!(windows) {
        return vec![expand_tilde("~/.local/bin")];
    }
    let below = |variable: &str, folders: &[&str]| {
        let root = std::env::var_os(variable).filter(|root| !root.is_empty());
        root.map_or_else(Vec::new, |root| {
            let root = PathBuf::from(root);
            folders.iter().map(|folder| root.join(folder)).collect()
        })
    };
    let programs = ["nodejs", r"Git\cmd", "GitHub CLI", r"Dolt\bin"];
    [
        below("APPDATA", &["npm"]),
        below(
            "LOCALAPPDATA",
            &[r"Microsoft\WinGet\Links", r"Programs\openspec"],
        ),
        below("ProgramFiles", &programs),
    ]
    .concat()
}

fn expand_tilde(raw: &str) -> PathBuf {
    let home = crate::paths::home_dir();
    expand_tilde_with_home(raw, home.as_deref().map(std::path::Path::as_os_str))
}

fn expand_tilde_with_home(raw: &str, home: Option<&std::ffi::OsStr>) -> PathBuf {
    if let Some(suffix) = raw.strip_prefix("~/") {
        if let Some(home) = home {
            return PathBuf::from(home).join(suffix);
        }
    }
    PathBuf::from(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn expand_tilde_resolves_home() {
        // Use the injected-home variant so we don't mutate the process-wide
        // HOME — that races with `repair_path`'s shell-spawn in parallel
        // test runs and corrupts the SHELL PATH it captures.
        let home: OsString = "/tmp/homefixture".into();
        let p = expand_tilde_with_home("~/.bd/bin", Some(home.as_os_str()));
        assert_eq!(p, PathBuf::from("/tmp/homefixture/.bd/bin"));
    }

    #[test]
    fn expand_tilde_passes_through_absolute() {
        let home: OsString = "/tmp/homefixture".into();
        let p = expand_tilde_with_home("/opt/homebrew/bin", Some(home.as_os_str()));
        assert_eq!(p, PathBuf::from("/opt/homebrew/bin"));
    }

    #[test]
    fn expand_tilde_no_home_returns_literal() {
        let p = expand_tilde_with_home("~/.bd/bin", None);
        assert_eq!(p, PathBuf::from("~/.bd/bin"));
    }

    #[test]
    fn repair_path_is_idempotent_and_nonempty() {
        let dir = tempfile::tempdir().unwrap();
        let fallback_dir = dir.path().join("fallback");
        let shell_dir = dir.path().join("shell");
        let inherited_dir = dir.path().join("inherited");
        let missing_dir = dir.path().join("does-not-exist");
        let future_install = dir.path().join("future-install");
        for existing in [&fallback_dir, &shell_dir, &inherited_dir] {
            std::fs::create_dir(existing).unwrap();
        }

        let inherited = std::env::join_paths([&inherited_dir, &missing_dir]).unwrap();
        let shell = std::env::join_paths([&shell_dir, &inherited_dir, &missing_dir])
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let fallbacks = vec![fallback_dir.clone(), missing_dir.clone()];
        let installs = vec![future_install.clone()];

        let first = build_repaired_path(&inherited, Some(&shell), &fallbacks, &installs)
            .expect("repaired PATH must be non-empty");
        let second = build_repaired_path(&first, Some(&shell), &fallbacks, &installs)
            .expect("second call must remain non-empty");

        assert!(!first.is_empty());
        assert_eq!(first, second, "second call must not drift");
        let dirs: Vec<PathBuf> = std::env::split_paths(&second).collect();
        assert_eq!(
            dirs,
            vec![fallback_dir, shell_dir, inherited_dir, future_install]
        );

        // When no shell PATH is available (Windows or shell timeout), fallback and inherited still work.
        let without_shell = build_repaired_path(&inherited, None, &fallbacks, &installs).unwrap();
        let without_shell_second =
            build_repaired_path(&without_shell, None, &fallbacks, &installs).unwrap();
        assert_eq!(without_shell, without_shell_second);
    }
}
