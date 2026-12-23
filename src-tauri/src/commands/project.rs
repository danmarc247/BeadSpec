use crate::bd::api::ProjectBackendStatus;
use crate::db::dolt_server::DoltServerRegistry;
use crate::db::poller::BeadsSync;
use crate::db::pool::ProjectRegistry;
use crate::db::watchers::{OpenSpecWatcher, WatcherRegistry};
use crate::settings::AppSettings;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ProjectMeta {
    /// Canonical filesystem path to the project root (user-displayable).
    pub project_path: String,
    /// Opaque identifier derived from the canonical project path (hex-encoded
    /// first 8 bytes of SHA-256). Never contains connection secrets.
    pub project_id: String,
    pub name: String,
    pub prefix: String,
    pub compatible: bool,
    pub schema_message: String,
}

/// Derive an opaque, stable project identifier from the canonical project path.
/// Returns the hex-encoded first 8 bytes of SHA-256(path).
pub(crate) fn project_id_from_path(canonical_path: &str) -> String {
    let hash = Sha256::digest(canonical_path.as_bytes());
    hash[..8].iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_id_from_path_is_deterministic() {
        let path = "/tmp/test-project";
        let id1 = project_id_from_path(path);
        let id2 = project_id_from_path(path);
        assert_eq!(id1, id2, "project_id should be deterministic");
    }

    #[test]
    fn project_id_differs_for_different_paths() {
        let id1 = project_id_from_path("/tmp/project-a");
        let id2 = project_id_from_path("/tmp/project-b");
        assert_ne!(
            id1, id2,
            "different paths should have different project IDs"
        );
    }

    #[test]
    fn project_id_is_16_hex_chars() {
        // 8 bytes × 2 hex digits = 16 characters
        let id = project_id_from_path("/tmp/some-project");
        assert_eq!(id.len(), 16, "project_id should be 16 hex chars");
        assert!(
            id.chars().all(|c| c.is_ascii_hexdigit()),
            "project_id should contain only hex digits"
        );
    }

    #[test]
    fn project_meta_has_no_database_url_field() {
        // Compile-time check: ProjectMeta must not have a database_url field.
        // If this compiles, the field was successfully removed (or never existed).
        let meta = ProjectMeta {
            project_id: "test01".to_string(),
            project_path: "/tmp".to_string(),
            name: "test".to_string(),
            prefix: "beads".to_string(),
            compatible: true,
            schema_message: "ok".to_string(),
        };
        // Verify project_path is accessible (not database_url)
        assert_eq!(meta.project_path, "/tmp");
        assert_eq!(meta.project_id, "test01");
    }
}

#[derive(serde::Deserialize)]
pub(crate) struct BeadsMetadata {
    pub(crate) dolt_database: Option<String>,
}

pub(crate) fn read_metadata(beads_dir: &Path) -> Option<BeadsMetadata> {
    let content = std::fs::read_to_string(beads_dir.join("metadata.json")).ok()?;
    serde_json::from_str(&content).ok()
}

/// Resolve the Beads database name for an already-canonicalised project path.
/// Prefers `metadata.json`'s `dolt_database` field; falls back to enumerating
/// the data directory only when the metadata file is missing.
pub(crate) fn resolve_db_name(project_path: &str) -> Option<String> {
    let beads_dir = Path::new(project_path).join(".beads");
    read_metadata(&beads_dir)
        .and_then(|m| m.dolt_database)
        .or_else(|| discover_db_name_fallback(&beads_dir))
}

/// Fallback db-name discovery for projects without metadata.json.
fn discover_db_name_fallback(beads_dir: &Path) -> Option<String> {
    for data_dir in [beads_dir.join("dolt"), beads_dir.join("embeddeddolt")] {
        if let Ok(entries) = std::fs::read_dir(&data_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        if !name.starts_with('.') {
                            return Some(name.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

#[tauri::command]
#[specta::specta]
pub async fn connect_project(
    project_path: String,
    app: AppHandle,
    registry: State<'_, Arc<ProjectRegistry>>,
    _server_registry: State<'_, Arc<DoltServerRegistry>>,
    watcher_registry: State<'_, Arc<WatcherRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ProjectMeta, String> {
    // Keep the selected checkout as the project root. Beads resolves shared
    // storage independently via bd context, including from linked worktrees.
    let canonical_project_path = crate::db::pool::canonical_path(&project_path)?;
    let remote = crate::ssh::SshWorkspace::parse(&canonical_project_path)?;
    let wsl = crate::wsl::WslWorkspace::parse(&canonical_project_path)?;

    let gate = watcher_registry.lifecycle_gate(&canonical_project_path);
    let _lifecycle = gate.lock().await;
    let project_name = if let Some(remote) = remote.as_ref() {
        Path::new(&remote.path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&canonical_project_path)
            .to_string()
    } else if let Some(wsl) = wsl.as_ref() {
        wsl.file_name()
            .unwrap_or(&canonical_project_path)
            .to_string()
    } else {
        Path::new(&canonical_project_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&canonical_project_path)
            .to_string()
    };
    let (bd_path, actor) = {
        let settings = settings.lock().map_err(|_| "Settings unavailable")?;
        (settings.binary_paths.bd.clone(), settings.actor.clone())
    };
    let source = registry
        .get_or_connect(&canonical_project_path, &bd_path, &actor)
        .await?;
    let prefix = if remote.is_some() || wsl.is_some() {
        source.database_name().to_owned()
    } else {
        resolve_db_name(&canonical_project_path).unwrap_or_default()
    };
    let poll_handle = BeadsSync::new(source, app.clone()).start();
    let openspec_watch_handle =
        OpenSpecWatcher::new(canonical_project_path.clone(), app.clone()).start();
    watcher_registry.register(
        canonical_project_path.clone(),
        poll_handle,
        openspec_watch_handle,
    );
    Ok(ProjectMeta {
        project_id: project_id_from_path(&canonical_project_path),
        project_path: canonical_project_path,
        name: project_name,
        prefix,
        compatible: true,
        schema_message: "Beads backend compatible".into(),
    })
}

/// Drop any half-spawned sidecar registration and re-run `connect_project`.
/// Used by the recovery dialog's "Retry" button after a spawn failure: the
/// previous attempt may have left a partially-initialised entry that would
/// otherwise short-circuit `spawn_or_get`.
#[tauri::command]
#[specta::specta]
pub async fn retry_connect_project(
    project_path: String,
    app: AppHandle,
    registry: State<'_, Arc<ProjectRegistry>>,
    server_registry: State<'_, Arc<DoltServerRegistry>>,
    watcher_registry: State<'_, Arc<WatcherRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ProjectMeta, String> {
    {
        let gate = watcher_registry.lifecycle_gate(&project_path);
        let _lifecycle = gate.lock().await;
        watcher_registry.stop_project(&project_path);
        registry.close(&project_path).await;
        server_registry.invalidate(&project_path).await;
    }
    connect_project(
        project_path,
        app,
        registry,
        server_registry,
        watcher_registry,
        settings,
    )
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn disconnect_project(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    _server_registry: State<'_, Arc<DoltServerRegistry>>,
    watcher_registry: State<'_, Arc<WatcherRegistry>>,
) -> Result<(), String> {
    let gate = watcher_registry.lifecycle_gate(&project_path);
    let _lifecycle = gate.lock().await;
    watcher_registry.stop_project(&project_path);
    registry.close(&project_path).await;
    Ok(())
}

/// Discover a remote city's Beads workspaces from the city's own files.
/// Refuses a folder without `city.toml`.
#[tauri::command]
#[specta::specta]
pub async fn list_ssh_city_rigs(
    city_address: String,
    gas: State<'_, Arc<crate::gascity::GasCity>>,
) -> Result<Vec<ProjectMeta>, String> {
    let rigs = gas.remote_rigs(&city_address).await?;
    Ok(rigs
        .into_iter()
        .map(|rig| ProjectMeta {
            project_id: project_id_from_path(&rig.project_path),
            project_path: rig.project_path,
            name: rig.name,
            prefix: rig.prefix,
            compatible: false,
            schema_message: "SSH rig discovered".into(),
        })
        .collect())
}

/// Discover a WSL Gas City's Beads workspaces using `gc` inside that WSL distro.
#[tauri::command]
#[specta::specta]
pub async fn list_wsl_city_rigs(city_address: String) -> Result<Vec<ProjectMeta>, String> {
    let city = crate::wsl::WslWorkspace::parse(&city_address)?
        .ok_or(r"Enter a WSL path for the Gas City directory, such as \\wsl.localhost\Ubuntu\home\user\city")?;
    let result = city
        .text(&["gc", "--city", &city.linux_path, "rig", "list", "--json"])
        .await?;
    parse_wsl_city_rigs(&city, &result)
}

fn parse_city_rigs<F>(
    result: &str,
    schema_message: &str,
    resolve_path: F,
) -> Result<Vec<ProjectMeta>, String>
where
    F: Fn(&str) -> Result<String, String>,
{
    #[derive(serde::Deserialize)]
    struct Rig {
        name: String,
        path: String,
        #[serde(default)]
        prefix: String,
        beads: String,
    }

    #[derive(serde::Deserialize)]
    struct RigList {
        rigs: Vec<Rig>,
    }

    let result: RigList = serde_json::from_str(result)
        .map_err(|error| format!("Gas City did not return a rig list: {error}"))?;
    result
        .rigs
        .into_iter()
        .filter(|rig| rig.beads == "initialized")
        .map(|rig| {
            let project_path = resolve_path(&rig.path)?;
            Ok(ProjectMeta {
                project_id: project_id_from_path(&project_path),
                project_path,
                name: rig.name,
                prefix: rig.prefix,
                compatible: false,
                schema_message: schema_message.into(),
            })
        })
        .collect()
}

#[cfg(test)]
fn parse_ssh_city_rigs(
    city: &crate::ssh::SshWorkspace,
    result: &str,
) -> Result<Vec<ProjectMeta>, String> {
    parse_city_rigs(result, "SSH rig discovered", |path| {
        Ok(city.with_path(path)?.to_string())
    })
}

fn parse_wsl_city_rigs(
    city: &crate::wsl::WslWorkspace,
    result: &str,
) -> Result<Vec<ProjectMeta>, String> {
    parse_city_rigs(
        result,
        &format!("WSL ({}) rig discovered", city.distro),
        |path| Ok(city.with_path(path)?.to_string()),
    )
}

pub(crate) fn discover_projects_in_home(home: &Path) -> Vec<ProjectMeta> {
    let search_dirs: Vec<std::path::PathBuf> =
        ["workspaces", "Projects", "projects", "code", "dev"]
            .into_iter()
            .map(|sub| home.join(sub))
            .collect();
    discover_projects_in_dirs(&search_dirs)
}

pub(crate) fn discover_projects_in_dirs(search_dirs: &[std::path::PathBuf]) -> Vec<ProjectMeta> {
    let mut seen_roots = std::collections::HashSet::new();
    let mut seen_projects = std::collections::HashSet::new();
    let mut projects = Vec::new();

    for dir_path in search_dirs {
        // On case-insensitive filesystems (macOS APFS/HFS+, Windows NTFS),
        // `~/Projects` and `~/projects` share the same FileIdentity. Skip
        // already-scanned root directories before walking them.
        if let Some(root_id) = crate::paths::file_identity(dir_path) {
            if !seen_roots.insert(root_id) {
                continue;
            }
        }
        let Ok(entries) = std::fs::read_dir(dir_path) else {
            continue;
        };
        let mut child_paths: Vec<std::path::PathBuf> =
            entries.flatten().map(|entry| entry.path()).collect();
        child_paths.sort();

        for path in child_paths {
            let beads_dir = path.join(".beads");
            if !beads_dir.is_dir() {
                continue;
            }
            if let Some(proj_id) = crate::paths::file_identity(&path) {
                if !seen_projects.insert(proj_id) {
                    continue;
                }
            }
            let project_path = path.to_string_lossy().to_string();
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("unknown")
                .to_string();

            let meta = read_metadata(&beads_dir);
            let prefix = meta
                .as_ref()
                .and_then(|m| m.dolt_database.clone())
                .or_else(|| discover_db_name_fallback(&beads_dir))
                .unwrap_or_default();

            projects.push(ProjectMeta {
                project_id: project_id_from_path(&project_path),
                project_path,
                name,
                prefix,
                compatible: false,
                schema_message: "Not connected".into(),
            });
        }
    }
    projects
}

pub(crate) fn discover_projects_from_env<F>(get_env: F) -> Vec<ProjectMeta>
where
    F: Fn(&str) -> Option<std::ffi::OsString>,
{
    let Some(home) = crate::paths::home_dir_from(get_env) else {
        return Vec::new();
    };
    discover_projects_in_home(&home)
}

#[tauri::command]
#[specta::specta]
pub async fn list_projects() -> Result<Vec<ProjectMeta>, String> {
    let mut projects = discover_projects_from_env(|name| std::env::var_os(name));
    let wsl_projects = crate::wsl::discover_wsl_projects().await;
    let mut seen_paths: std::collections::HashSet<String> = projects
        .iter()
        .map(|project| project.project_path.clone())
        .collect();
    for project in wsl_projects {
        if seen_paths.insert(project.project_path.clone()) {
            projects.push(project);
        }
    }
    Ok(projects)
}

#[tauri::command]
#[specta::specta]
pub async fn get_project_backend_status(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<ProjectBackendStatus, String> {
    Ok(registry.get(&project_path).await?.status().await)
}
#[tauri::command]
#[specta::specta]
pub async fn enable_project_journal(
    project_path: String,
    app: AppHandle,
    registry: State<'_, Arc<ProjectRegistry>>,
    watcher_registry: State<'_, Arc<WatcherRegistry>>,
) -> Result<ProjectBackendStatus, String> {
    let gate = watcher_registry.lifecycle_gate(&project_path);
    let _lifecycle = gate.lock().await;
    watcher_registry.stop_project(&project_path);
    let source = registry.get(&project_path).await?;
    let result = source.enable_journal().await;
    if registry.get(&project_path).await.is_err() {
        return Err("Project disconnected while enabling live updates".into());
    }
    let project_path = source.project_path.clone();
    let poll = BeadsSync::new(source, app.clone()).start();
    watcher_registry.register(
        project_path.clone(),
        poll,
        OpenSpecWatcher::new(project_path, app.clone()).start(),
    );
    if let Ok(status) = &result {
        app.emit("project_backend_status_changed", status).ok();
    }
    result
}
#[cfg(test)]
mod ssh_tests {
    use super::*;

    #[test]
    fn rig_list_keeps_remote_host_and_port_and_filters_uninitialized_rigs() {
        let city = crate::ssh::SshWorkspace::parse("ssh://dev@host:2222/srv/city")
            .unwrap()
            .unwrap();
        let data = r#"{"ok":true,"rigs":[{"name":"web","path":"/srv/web checkout","prefix":"web","beads":"initialized"},
            {"name":"queued","path":"/srv/queued","beads":"missing"}]}"#;
        let rigs = parse_ssh_city_rigs(&city, data).unwrap();
        assert_eq!(rigs.len(), 1);
        assert_eq!(rigs[0].project_path, "ssh://dev@host:2222/srv/web checkout");
        assert_eq!(rigs[0].prefix, "web");
        assert!(parse_ssh_city_rigs(&city, r#"{"ok":false}"#).is_err());
    }

    #[test]
    fn wsl_rig_list_maps_linux_paths_to_canonical_unc_and_filters_uninitialized() {
        let city = crate::wsl::WslWorkspace::parse(r"\\wsl$\Ubuntu\home\alice\city")
            .unwrap()
            .unwrap();
        let data = r#"{"ok":true,"rigs":[{"name":"harbor","path":"/home/alice/work/harbor","prefix":"hb","beads":"initialized"},
            {"name":"queued","path":"/home/alice/work/queued","beads":"missing"}]}"#;
        let rigs = parse_wsl_city_rigs(&city, data).unwrap();
        assert_eq!(rigs.len(), 1);
        assert_eq!(
            rigs[0].project_path,
            r"\\wsl.localhost\Ubuntu\home\alice\work\harbor"
        );
        assert_eq!(rigs[0].prefix, "hb");
        assert!(rigs[0].schema_message.contains("Ubuntu"));
    }

    #[test]
    fn discovery_finds_projects_with_home_unset_via_userprofile() {
        let tmp = tempfile::tempdir().unwrap();
        let proj = tmp.path().join("Projects").join("alpha");
        std::fs::create_dir_all(proj.join(".beads")).unwrap();
        std::fs::write(
            proj.join(".beads").join("metadata.json"),
            r#"{"dolt_database":"alpha_db"}"#,
        )
        .unwrap();

        let profile = tmp.path().as_os_str().to_os_string();
        let found = discover_projects_from_env(|key| {
            if key == "USERPROFILE" {
                Some(profile.clone())
            } else {
                None
            }
        });
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "alpha");
        assert_eq!(found[0].prefix, "alpha_db");
    }

    #[cfg(unix)]
    #[test]
    fn discovery_deduplicates_aliased_roots_and_projects_by_file_identity() {
        let tmp = tempfile::tempdir().unwrap();
        let projects_upper = tmp.path().join("Projects");
        let projects_lower = tmp.path().join("projects");
        let app = projects_upper.join("harbor");
        std::fs::create_dir_all(app.join(".beads")).unwrap();
        // Simulate a case-insensitive filesystem alias (macOS ~/Projects == ~/projects)
        // plus a direct project symlink inside ~/code.
        std::os::unix::fs::symlink(&projects_upper, &projects_lower).unwrap();
        let code_dir = tmp.path().join("code");
        std::fs::create_dir_all(&code_dir).unwrap();
        std::os::unix::fs::symlink(&app, code_dir.join("harbor-link")).unwrap();

        let found = discover_projects_in_home(tmp.path());
        assert_eq!(
            found.len(),
            1,
            "aliased roots/projects should appear once: {found:?}"
        );
        assert_eq!(found[0].name, "harbor");
    }

    #[cfg(unix)]
    #[test]
    fn discovery_keeps_distinct_projects_with_same_name_on_case_sensitive_fs() {
        let tmp = tempfile::tempdir().unwrap();
        let upper = tmp.path().join("Projects").join("harbor");
        let lower = tmp.path().join("projects").join("harbor");
        std::fs::create_dir_all(upper.join(".beads")).unwrap();
        std::fs::create_dir_all(lower.join(".beads")).unwrap();
        // On a case-insensitive Unix FS (macOS), upper and lower are the same inode;
        // on case-sensitive Linux, they have distinct inodes and both must be kept.
        let same_inode = crate::paths::file_identity(&upper) == crate::paths::file_identity(&lower);
        let found = discover_projects_in_home(tmp.path());
        assert_eq!(found.len(), if same_inode { 1 } else { 2 });
    }

    #[cfg(windows)]
    #[test]
    fn discovery_deduplicates_case_insensitive_roots_on_windows() {
        let tmp = tempfile::tempdir().unwrap();
        let app = tmp.path().join("Projects").join("harbor");
        std::fs::create_dir_all(app.join(".beads")).unwrap();

        // discover_projects_in_home scans both Projects and projects.
        let found = discover_projects_in_home(tmp.path());
        assert_eq!(
            found.len(),
            1,
            "NTFS case-insensitive roots must not duplicate projects: {found:?}"
        );
        assert_eq!(found[0].name, "harbor");
    }
}
