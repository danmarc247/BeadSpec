use crate::bd::api::{LiveUpdateMode, ProjectBackendStatus, Transport, HISTORY_COVERAGE};
use crate::db::dolt_server::DoltServerRegistry;
use crate::db::poller::BeadsSync;
use crate::db::pool::ProjectRegistry;
use crate::db::watchers::{OpenSpecWatcher, WatcherRegistry};
use crate::settings::AppSettings;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

#[derive(
    Debug, Clone, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct ProjectCapabilities {
    pub has_beads: bool,
    pub has_openspec: bool,
    pub has_gas_city: bool,
    pub has_gitnexus: bool,
    pub has_git: bool,
    pub detected_trackers: Vec<String>,
}

impl ProjectCapabilities {
    pub fn has_any_module(&self) -> bool {
        self.has_beads
            || self.has_openspec
            || self.has_gas_city
            || self.has_gitnexus
            || self.has_git
    }
}

/// The remote twin of [`detect_local_capabilities`] and [`enclosing_checkout`].
pub(crate) const REMOTE_CAPABILITIES_PROBE: &str = r#"
[ -d openspec ] && printf 'openspec\n'
[ -f city.toml ] && printf 'gascity\n'
[ -d .gitnexus ] && printf 'gitnexus\n'
beads=0; git=0; dir=$(pwd -P)
while :; do
    [ -d "$dir/.beads" ] && beads=1
    if [ -d "$dir/.git" ]; then git=1; break; fi
    if [ -f "$dir/.git" ]; then
        git=1
        gitdir=$(sed -n 's/^gitdir: *//p' "$dir/.git" 2>/dev/null)
        case "$gitdir" in /*) ;; *) gitdir="$dir/$gitdir" ;; esac
        common=$(cat "$gitdir/commondir" 2>/dev/null)
        if [ -n "$common" ]; then
            case "$common" in /*) ;; *) common="$gitdir/$common" ;; esac
            [ -d "$common/../.beads" ] && beads=1
        fi
        break
    fi
    [ "$dir" = / ] && break
    dir=${dir%/*}; dir=${dir:-/}
done
if [ -d .beads ] || { [ "$git" = 1 ] && [ "$beads" = 1 ]; }; then printf 'beads\n'; fi
[ "$git" = 1 ] && printf 'git\n'
exit 0
"#;

struct Checkout {
    has_beads: bool,
}

/// The git checkout around a folder. Like `bd`, it looks for Beads in the parent folders up
/// to the checkout's root and, for a linked worktree, in the main checkout.
/// Outside git a `.beads/` further up is not used: it can be an unrelated one in the home folder.
fn enclosing_checkout(folder: &Path) -> Option<Checkout> {
    let folders = checkout_folders(folder)?;
    let has_beads = folders.iter().any(|dir| dir.join(".beads").is_dir());
    Some(Checkout { has_beads })
}

/// The folder, its parents up to the checkout's root, and the main checkout of a worktree.
fn checkout_folders(folder: &Path) -> Option<Vec<std::path::PathBuf>> {
    let mut folders = Vec::new();
    for dir in folder.ancestors() {
        folders.push(dir.to_path_buf());
        let git = dir.join(".git");
        if git.is_dir() {
            return Some(folders);
        }
        if git.is_file() {
            folders.extend(main_checkout(dir));
            return Some(folders);
        }
    }
    None
}

/// Whether a file or folder belongs to a local project. A `.beads/redirect`, a link, or an
/// empty `.beads/` below another project can lead to the data of an unrelated one.
pub(crate) fn owns_path(project: &Path, path: &Path) -> bool {
    let Ok(path) = dunce::canonicalize(path) else {
        return false;
    };
    checkout_folders(project)
        .unwrap_or_else(|| vec![project.to_path_buf()])
        .iter()
        .filter_map(|folder| dunce::canonicalize(folder).ok())
        .any(|folder| path.starts_with(folder))
}

/// The remote twin of [`owns_path`]. It gets the folder to check as its argument.
const REMOTE_OWNER_PROBE: &str = r#"
target=$(cd "$1" && pwd -P) || exit 1
here=$(pwd -P); root=$here; main=; dir=$here
while :; do
    if [ -d "$dir/.git" ]; then root=$dir; break; fi
    if [ -f "$dir/.git" ]; then
        root=$dir
        gitdir=$(sed -n 's/^gitdir: *//p' "$dir/.git" 2>/dev/null)
        case "$gitdir" in /*) ;; *) gitdir="$dir/$gitdir" ;; esac
        common=$(cat "$gitdir/commondir" 2>/dev/null)
        if [ -n "$common" ]; then
            case "$common" in /*) ;; *) common="$gitdir/$common" ;; esac
            main=$(cd "$common/.." 2>/dev/null && pwd -P)
        fi
        break
    fi
    [ "$dir" = / ] && break
    dir=${dir%/*}; dir=${dir:-/}
done
for folder in "$root" "$main"; do
    [ -n "$folder" ] || continue
    case "$target/" in "${folder%/}"/*) printf 'own\n'; exit 0 ;; esac
done
printf 'other\n'
"#;

/// Whether Beads data belongs to a project, also when both are on another machine.
pub(crate) async fn owns_beads(project_path: &str, beads_dir: &Path) -> Result<bool, String> {
    let folder = beads_dir.to_string_lossy();
    let probe = ["sh", "-c", REMOTE_OWNER_PROBE, "sh", &folder];
    let answer = if let Some(remote) = crate::ssh::SshWorkspace::parse(project_path)? {
        remote.text(&probe).await?
    } else if let Some(wsl) = crate::wsl::WslWorkspace::parse(project_path)? {
        wsl.text(&probe).await?
    } else {
        return Ok(owns_path(Path::new(project_path), beads_dir));
    };
    Ok(answer.trim() == "own")
}

/// The main checkout that a linked worktree belongs to.
fn main_checkout(worktree: &Path) -> Option<std::path::PathBuf> {
    let link = std::fs::read_to_string(worktree.join(".git")).ok()?;
    let git_dir = worktree.join(link.lines().next()?.strip_prefix("gitdir:")?.trim());
    let common = std::fs::read_to_string(git_dir.join("commondir")).ok()?;
    let common = dunce::canonicalize(git_dir.join(common.trim())).ok()?;
    common.parent().map(Path::to_path_buf)
}

/// What the folder itself holds.
pub(crate) fn detect_local_capabilities(root: &Path) -> ProjectCapabilities {
    let has_beads = root.join(".beads").is_dir();
    let has_openspec = root.join("openspec").is_dir();
    let has_gas_city = root.join("city.toml").is_file();
    let has_gitnexus = root.join(".gitnexus").is_dir();
    // `.git` may be a directory (standard repo) or a file (linked worktree).
    let has_git = root.join(".git").exists();
    let mut detected_trackers = Vec::new();
    if has_beads {
        detected_trackers.push("beads".to_string());
    }
    ProjectCapabilities {
        has_beads,
        has_openspec,
        has_gas_city,
        has_gitnexus,
        has_git,
        detected_trackers,
    }
}

pub(crate) fn parse_remote_capabilities(stdout: &str) -> ProjectCapabilities {
    let mut caps = ProjectCapabilities::default();
    for line in stdout.lines().map(str::trim) {
        match line {
            "beads" => caps.has_beads = true,
            "openspec" => caps.has_openspec = true,
            "gascity" => caps.has_gas_city = true,
            "gitnexus" => caps.has_gitnexus = true,
            "git" => caps.has_git = true,
            _ => {}
        }
    }
    if caps.has_beads {
        caps.detected_trackers.push("beads".to_string());
    }
    caps
}

pub(crate) async fn detect_capabilities_for_path(
    project_path: &str,
) -> Result<ProjectCapabilities, String> {
    // A failed probe is an error, never "nothing here": that would hide a remote project's views.
    let probe = ["sh", "-c", REMOTE_CAPABILITIES_PROBE];
    if let Some(remote) = crate::ssh::SshWorkspace::parse(project_path)? {
        return Ok(parse_remote_capabilities(&remote.text(&probe).await?));
    }
    if let Some(wsl) = crate::wsl::WslWorkspace::parse(project_path)? {
        return Ok(parse_remote_capabilities(&wsl.text(&probe).await?));
    }
    let resolved = dunce::canonicalize(project_path)
        .unwrap_or_else(|_| std::path::PathBuf::from(project_path));
    if !resolved.is_dir() {
        return Ok(ProjectCapabilities::default());
    }
    let mut capabilities = detect_local_capabilities(&resolved);
    if let Some(checkout) = enclosing_checkout(&resolved) {
        capabilities.has_git = true;
        if checkout.has_beads && !capabilities.has_beads {
            capabilities.has_beads = true;
            capabilities.detected_trackers.push("beads".to_string());
        }
    }
    Ok(capabilities)
}

#[tauri::command]
#[specta::specta]
pub async fn detect_project_capabilities(
    project_path: String,
) -> Result<ProjectCapabilities, String> {
    detect_capabilities_for_path(&project_path).await
}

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

pub(crate) async fn open_project_in_registry(
    project_path: &str,
    bd_path: &str,
    actor: &str,
    registry: &Arc<ProjectRegistry>,
) -> Result<
    (
        ProjectMeta,
        Option<crate::bd::api::BeadsDataSource>,
        ProjectCapabilities,
    ),
    String,
> {
    // Keep the selected checkout as the project root. Beads resolves shared
    // storage independently via bd context, including from linked worktrees.
    let canonical_project_path = crate::db::pool::canonical_path(project_path)?;
    let remote = crate::ssh::SshWorkspace::parse(&canonical_project_path)?;
    let wsl = crate::wsl::WslWorkspace::parse(&canonical_project_path)?;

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
        let local_path = Path::new(&canonical_project_path);
        if !local_path.is_dir() {
            return Err(format!(
                "Project path is not a directory: {canonical_project_path}"
            ));
        }
        local_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&canonical_project_path)
            .to_string()
    };

    let capabilities = detect_capabilities_for_path(&canonical_project_path).await?;
    let is_remote = remote.is_some() || wsl.is_some();

    if !capabilities.has_any_module() {
        return Err(
            "No supported workspace found in this folder (expected .beads/, openspec/, city.toml, .gitnexus/, or .git/).".into(),
        );
    }

    // Open without `.beads/` and without `bd`.
    if !capabilities.has_beads {
        registry
            .register_without_beads(&canonical_project_path)
            .await?;
        let meta = ProjectMeta {
            project_id: project_id_from_path(&canonical_project_path),
            project_path: canonical_project_path,
            name: project_name,
            prefix: String::new(),
            compatible: true,
            schema_message: "Workspace open (Beads not initialized)".into(),
        };
        return Ok((meta, None, capabilities));
    }

    let source = registry
        .get_or_connect(&canonical_project_path, bd_path, actor)
        .await?;
    let prefix = if is_remote {
        source.database_name().to_owned()
    } else {
        resolve_db_name(&canonical_project_path).unwrap_or_default()
    };
    let meta = ProjectMeta {
        project_id: project_id_from_path(&canonical_project_path),
        project_path: canonical_project_path,
        name: project_name,
        prefix,
        compatible: true,
        schema_message: "Beads backend compatible".into(),
    };
    Ok((meta, Some(source), capabilities))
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
    let canonical_project_path = crate::db::pool::canonical_path(&project_path)?;
    let gate = watcher_registry.lifecycle_gate(&canonical_project_path);
    let _lifecycle = gate.lock().await;
    let (bd_path, actor) = {
        let settings = settings.lock().map_err(|_| "Settings unavailable")?;
        (settings.binary_paths.bd.clone(), settings.actor.clone())
    };
    let (meta, source, _capabilities) =
        open_project_in_registry(&canonical_project_path, &bd_path, &actor, registry.inner())
            .await?;
    let poll_handle = source.map(|src| BeadsSync::new(src, app.clone()).start());
    let openspec_watch_handle =
        OpenSpecWatcher::new(meta.project_path.clone(), app.clone()).start();
    watcher_registry.register(
        meta.project_path.clone(),
        poll_handle,
        openspec_watch_handle,
    );
    Ok(meta)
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
            if !path.is_dir() {
                continue;
            }
            let caps = detect_local_capabilities(&path);
            if !caps.has_any_module() {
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

            let prefix = if caps.has_beads {
                let beads_dir = path.join(".beads");
                read_metadata(&beads_dir)
                    .as_ref()
                    .and_then(|m| m.dolt_database.clone())
                    .or_else(|| discover_db_name_fallback(&beads_dir))
                    .unwrap_or_default()
            } else {
                String::new()
            };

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
    if registry.is_open_without_beads(&project_path).await {
        return Ok(ProjectBackendStatus {
            project_path,
            read_transport: Transport::Cli,
            write_transport: Transport::Cli,
            live_update_mode: LiveUpdateMode::Disabled,
            journal_enabled: false,
            historical_coverage: HISTORY_COVERAGE.into(),
            reason: Some("Beads is not initialized in this workspace.".into()),
        });
    }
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
    if registry.is_open_without_beads(&project_path).await {
        return Err("Live Beads updates are unavailable because Beads is not initialized in this workspace.".into());
    }
    let source = registry.get(&project_path).await?;
    watcher_registry.stop_project(&project_path);
    let result = source.enable_journal().await;
    if registry.get(&project_path).await.is_err() {
        return Err("Project disconnected while enabling live updates".into());
    }
    let project_path = source.project_path.clone();
    let poll = BeadsSync::new(source, app.clone()).start();
    watcher_registry.register(
        project_path.clone(),
        Some(poll),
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
        // On a Mac, ~/Projects and ~/projects are one folder already. Elsewhere a link stands in
        // for that. ~/code has a link to the project itself.
        if !projects_lower.exists() {
            std::os::unix::fs::symlink(&projects_upper, &projects_lower).unwrap();
        }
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

    #[test]
    fn capabilities_detect_openspec_beads_gascity_gitnexus_full_and_empty() {
        // Empty directory
        let empty = tempfile::tempdir().unwrap();
        let caps = detect_local_capabilities(empty.path());
        assert_eq!(caps, ProjectCapabilities::default());
        assert!(!caps.has_any_module());

        // OpenSpec-only
        let openspec = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(openspec.path().join("openspec")).unwrap();
        let caps = detect_local_capabilities(openspec.path());
        assert!(caps.has_openspec);
        assert!(!caps.has_beads);
        assert!(!caps.has_gas_city);
        assert!(!caps.has_gitnexus);
        assert!(!caps.has_git);
        assert!(caps.detected_trackers.is_empty());
        assert!(caps.has_any_module());

        // Beads-only
        let beads = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(beads.path().join(".beads")).unwrap();
        let caps = detect_local_capabilities(beads.path());
        assert!(caps.has_beads);
        assert!(!caps.has_openspec);
        assert!(!caps.has_gas_city);
        assert!(!caps.has_gitnexus);
        assert!(!caps.has_git);
        assert_eq!(caps.detected_trackers, vec!["beads"]);
        assert!(caps.has_any_module());

        // Gas City-only
        let gascity = tempfile::tempdir().unwrap();
        std::fs::write(gascity.path().join("city.toml"), "name = 'port-city'\n").unwrap();
        let caps = detect_local_capabilities(gascity.path());
        assert!(caps.has_gas_city);
        assert!(!caps.has_beads);
        assert!(!caps.has_openspec);
        assert!(!caps.has_gitnexus);
        assert!(!caps.has_git);
        assert!(caps.detected_trackers.is_empty());
        assert!(caps.has_any_module());

        // GitNexus-only
        let gitnexus = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(gitnexus.path().join(".gitnexus")).unwrap();
        let caps = detect_local_capabilities(gitnexus.path());
        assert!(caps.has_gitnexus);
        assert!(!caps.has_beads);
        assert!(!caps.has_openspec);
        assert!(!caps.has_gas_city);
        assert!(!caps.has_git);
        assert!(caps.has_any_module());

        // Git worktree (.git as a file)
        let worktree = tempfile::tempdir().unwrap();
        std::fs::write(
            worktree.path().join(".git"),
            "gitdir: /some/repo/.git/worktrees/wt\n",
        )
        .unwrap();
        let caps = detect_local_capabilities(worktree.path());
        assert!(caps.has_git);
        assert!(caps.has_any_module());

        // Full-platform
        let full = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(full.path().join(".beads")).unwrap();
        std::fs::create_dir_all(full.path().join("openspec")).unwrap();
        std::fs::write(full.path().join("city.toml"), "name = 'city'\n").unwrap();
        std::fs::create_dir_all(full.path().join(".gitnexus")).unwrap();
        std::fs::create_dir_all(full.path().join(".git")).unwrap();
        let caps = detect_local_capabilities(full.path());
        assert!(caps.has_beads);
        assert!(caps.has_openspec);
        assert!(caps.has_gas_city);
        assert!(caps.has_gitnexus);
        assert!(caps.has_git);
        assert_eq!(caps.detected_trackers, vec!["beads"]);
        assert!(caps.has_any_module());
    }

    #[test]
    fn parse_remote_capabilities_parses_probe_output() {
        let caps = parse_remote_capabilities("openspec\ngit\ngitnexus\n");
        assert!(!caps.has_beads);
        assert!(caps.has_openspec);
        assert!(!caps.has_gas_city);
        assert!(caps.has_gitnexus);
        assert!(caps.has_git);
        assert!(caps.detected_trackers.is_empty());

        let with_beads = parse_remote_capabilities("beads\ngascity\n");
        assert!(with_beads.has_beads);
        assert!(with_beads.has_gas_city);
        assert_eq!(with_beads.detected_trackers, vec!["beads"]);
    }

    #[test]
    fn discovery_finds_partial_projects_and_skips_empty_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("projects");
        std::fs::create_dir_all(root.join("openspec-only").join("openspec")).unwrap();
        std::fs::create_dir_all(root.join("gascity-only")).unwrap();
        std::fs::write(root.join("gascity-only").join("city.toml"), "name = 'hq'\n").unwrap();
        std::fs::create_dir_all(root.join("gitnexus-only").join(".gitnexus")).unwrap();
        std::fs::create_dir_all(root.join("beads-only").join(".beads")).unwrap();
        std::fs::create_dir_all(root.join("empty-folder")).unwrap();

        let found = discover_projects_in_dirs(&[root]);
        let names: Vec<&str> = found.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "beads-only",
                "gascity-only",
                "gitnexus-only",
                "openspec-only"
            ]
        );
    }

    /// A repository with an untracked `.beads/`, a linked worktree and a separate nested one.
    fn checkouts_sharing_beads(root: &Path) {
        let write = |path: &str, text: &str| {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        std::fs::create_dir_all(root.join("main/.beads")).unwrap();
        std::fs::create_dir_all(root.join("main/docs/openspec")).unwrap();
        std::fs::create_dir_all(root.join("main/vendor/.git")).unwrap();
        write("main/.git/worktrees/wt/commondir", "../..\n");
        write("wt/.git", "gitdir: ../main/.git/worktrees/wt\n");
        // Not a checkout, below a folder that happens to have a `.beads/`.
        std::fs::create_dir_all(root.join(".beads")).unwrap();
        std::fs::create_dir_all(root.join("plain/openspec")).unwrap();
    }

    /// Folder, whether `bd` finds a database for it, whether it is in git.
    const SHARED_BEADS: [(&str, bool, bool); 5] = [
        ("main", true, true),
        ("main/docs", true, true),
        ("main/vendor", false, true),
        ("wt", true, true),
        ("plain", false, false),
    ];

    #[tokio::test]
    async fn finds_beads_that_a_checkout_shares_with_its_worktrees_and_subfolders() {
        let temp = tempfile::tempdir().unwrap();
        checkouts_sharing_beads(temp.path());
        for (folder, beads, git) in SHARED_BEADS {
            let path = temp.path().join(folder);
            let caps = detect_capabilities_for_path(&path.to_string_lossy())
                .await
                .unwrap();
            assert_eq!((caps.has_beads, caps.has_git), (beads, git), "{folder}");
            assert_eq!(caps.detected_trackers.len(), usize::from(beads), "{folder}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn remote_probe_agrees_with_the_local_one() {
        let temp = tempfile::tempdir().unwrap();
        checkouts_sharing_beads(temp.path());
        for (folder, beads, git) in SHARED_BEADS {
            let output = std::process::Command::new("sh")
                .args(["-c", REMOTE_CAPABILITIES_PROBE])
                .current_dir(temp.path().join(folder))
                .output()
                .unwrap();
            assert!(output.status.success(), "{folder}");
            let caps = parse_remote_capabilities(&String::from_utf8_lossy(&output.stdout));
            assert_eq!((caps.has_beads, caps.has_git), (beads, git), "{folder}");
            assert_eq!(
                caps.has_openspec,
                temp.path().join(folder).join("openspec").is_dir()
            );
        }
    }

    #[cfg(not(windows))]
    #[tokio::test]
    async fn unreachable_remote_project_is_an_error_and_not_an_empty_project() {
        // WSL paths only work on Windows, so here every command in one fails.
        let error = detect_capabilities_for_path(r"\\wsl.localhost\Ubuntu\home\alice\harbor").await;
        assert!(error.is_err(), "{error:?}");
    }

    #[tokio::test]
    async fn opens_partial_projects_without_beads_or_bd_binary() {
        let registry = Arc::new(ProjectRegistry::new());
        let missing_bd = "/nonexistent/bd-not-installed";

        // OpenSpec-only opens cleanly without .beads or bd, and never creates .beads
        let openspec = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(openspec.path().join("openspec")).unwrap();
        let openspec_path = openspec.path().to_string_lossy().into_owned();
        let (meta, source, caps) =
            open_project_in_registry(&openspec_path, missing_bd, "tester", &registry)
                .await
                .expect("openspec-only project should open cleanly");
        assert!(source.is_none());
        assert!(meta.compatible);
        assert!(!caps.has_beads);
        assert!(caps.has_openspec);
        assert!(!openspec.path().join(".beads").exists());
        assert!(registry.is_open_without_beads(&openspec_path).await);

        // Git-only worktree (.git file) opens cleanly without creating .beads
        let git_wt = tempfile::tempdir().unwrap();
        std::fs::write(
            git_wt.path().join(".git"),
            "gitdir: /repo/.git/worktrees/wt\n",
        )
        .unwrap();
        let git_wt_path = git_wt.path().to_string_lossy().into_owned();
        let (meta, source, caps) =
            open_project_in_registry(&git_wt_path, missing_bd, "tester", &registry)
                .await
                .expect("git-only worktree should open cleanly");
        assert!(source.is_none());
        assert!(meta.compatible);
        assert!(!caps.has_beads);
        assert!(caps.has_git);
        assert!(!git_wt.path().join(".beads").exists());
        assert!(registry.is_open_without_beads(&git_wt_path).await);

        // Missing directory returns empty capabilities cleanly without panicking
        let missing = openspec.path().join("does-not-exist");
        let missing_caps = detect_capabilities_for_path(&missing.to_string_lossy())
            .await
            .expect("missing directory should not error on capability probe");
        assert_eq!(missing_caps, ProjectCapabilities::default());

        // Gas City-only opens cleanly without .beads or bd
        let gascity = tempfile::tempdir().unwrap();
        std::fs::write(gascity.path().join("city.toml"), "name = 'hq'\n").unwrap();
        let gascity_path = gascity.path().to_string_lossy().into_owned();
        let (meta, source, caps) =
            open_project_in_registry(&gascity_path, missing_bd, "tester", &registry)
                .await
                .expect("gascity-only project should open cleanly");
        assert!(source.is_none());
        assert!(meta.compatible);
        assert!(!caps.has_beads);
        assert!(caps.has_gas_city);
        assert!(registry.is_open_without_beads(&gascity_path).await);

        // Empty directory is rejected cleanly with guidance
        let empty = tempfile::tempdir().unwrap();
        let empty_path = empty.path().to_string_lossy().into_owned();
        let err = match open_project_in_registry(&empty_path, missing_bd, "tester", &registry).await
        {
            Err(err) => err,
            Ok(_) => panic!("empty directory should fail to open"),
        };
        assert!(
            err.contains("openspec/") && err.contains("city.toml"),
            "unexpected error: {err}"
        );

        // Closing removes modular registration
        registry.close(&openspec_path).await;
        assert!(!registry.is_open_without_beads(&openspec_path).await);
    }
}
