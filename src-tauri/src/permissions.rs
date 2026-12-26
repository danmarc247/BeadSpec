//! Per-project permission levels (`view_only` / `normal` / `full`).
//!
//! Remote projects (`ssh://`, `http://`, `https://`, or joined shared Beads servers) default to
//! `view_only` until explicitly changed by the user for that project. Local and WSL projects
//! default to `normal`.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::bd::api::BeadsDataSource;
use crate::db::pool::ProjectRegistry;
use crate::settings::AppSettings;

/// Calm explanation returned whenever a write command is refused in `view_only` mode.
pub const VIEW_ONLY_ERROR: &str =
    "This project is set to View only. Change its permission in Project settings to make edits.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ProjectPermission {
    ViewOnly,
    #[default]
    Normal,
    Full,
}

impl ProjectPermission {
    /// Whether standard writes and mutations are allowed at this permission level.
    pub const fn allows_writes(self) -> bool {
        !matches!(self, Self::ViewOnly)
    }

    /// Whether advanced / destructive tool operations are permitted (confirmations still apply).
    pub const fn allows_full(self) -> bool {
        matches!(self, Self::Full)
    }
}

/// Returns `true` for remote project addresses (`ssh://`, `http://`, `https://`).
/// Local paths and WSL paths (`\\wsl.localhost\...`, `\\wsl$\...`, `wsl://...`) return `false`.
pub fn is_remote_project(project_path: &str) -> bool {
    let trimmed = project_path.trim();
    trimmed
        .get(..6)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case("ssh://"))
        || trimmed
            .get(..7)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("http://"))
        || trimmed
            .get(..8)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("https://"))
}

/// Default permission for a project when the user has not saved an explicit choice.
pub fn default_permission(project_path: &str) -> ProjectPermission {
    default_permission_with_remote(project_path, false)
}

/// Default permission taking into account whether the project is joined to a remote server.
pub fn default_permission_with_remote(
    project_path: &str,
    is_remote_server: bool,
) -> ProjectPermission {
    if is_remote_project(project_path) || is_remote_server {
        ProjectPermission::ViewOnly
    } else {
        ProjectPermission::Normal
    }
}

/// Look up an explicit saved permission, checking exact path first and a trailing-slash-trimmed
/// key second so equivalent paths resolve consistently.
fn lookup_explicit(settings: &AppSettings, project_path: &str) -> Option<ProjectPermission> {
    if let Some(&permission) = settings.project_permissions.get(project_path) {
        return Some(permission);
    }
    let trimmed = project_path.trim_end_matches(['/', '\\']);
    if !trimmed.is_empty() && trimmed != project_path {
        if let Some(&permission) = settings.project_permissions.get(trimmed) {
            return Some(permission);
        }
    }
    None
}

/// Effective permission for a project path from `AppSettings`.
pub fn resolve_permission(settings: &AppSettings, project_path: &str) -> ProjectPermission {
    resolve_permission_with_remote(settings, project_path, false)
}

/// Effective permission for a project path, accounting for joined remote HTTP servers.
pub fn resolve_permission_with_remote(
    settings: &AppSettings,
    project_path: &str,
    is_remote_server: bool,
) -> ProjectPermission {
    lookup_explicit(settings, project_path)
        .unwrap_or_else(|| default_permission_with_remote(project_path, is_remote_server))
}

/// Guard for write/mutating commands on a project path.
pub fn require_write(
    settings: &AppSettings,
    project_path: &str,
) -> Result<ProjectPermission, String> {
    require_write_with_remote(settings, project_path, false)
}

/// Guard for write/mutating commands when remote server status is known.
pub fn require_write_with_remote(
    settings: &AppSettings,
    project_path: &str,
    is_remote_server: bool,
) -> Result<ProjectPermission, String> {
    let permission = resolve_permission_with_remote(settings, project_path, is_remote_server);
    if permission.allows_writes() {
        Ok(permission)
    } else {
        Err(VIEW_ONLY_ERROR.to_string())
    }
}

/// Guard using the managed `Mutex<AppSettings>` state.
pub fn require_write_state(
    settings: &Mutex<AppSettings>,
    project_path: &str,
) -> Result<ProjectPermission, String> {
    let guard = settings.lock().unwrap_or_else(|err| err.into_inner());
    require_write(&guard, project_path)
}

/// Guard for commands operating on an already-connected `BeadsDataSource`.
/// Accounts for SSH addresses, HTTP URLs, and joined shared Beads servers (`bd connect`).
pub fn require_write_for_source(
    settings: &Mutex<AppSettings>,
    source: &BeadsDataSource,
) -> Result<ProjectPermission, String> {
    let guard = settings.lock().unwrap_or_else(|err| err.into_inner());
    require_write_with_remote(&guard, &source.project_path, source.is_joined())
}

/// Guard for commands that write next to Beads. Also knows an open project that is joined to a
/// shared Beads server.
pub async fn require_write_in_project(
    settings: &Mutex<AppSettings>,
    registry: &ProjectRegistry,
    project_path: &str,
) -> Result<ProjectPermission, String> {
    match registry.get(project_path).await {
        Ok(source) => {
            require_write_state(settings, project_path)?;
            require_write_for_source(settings, &source)
        }
        Err(_) => require_write_state(settings, project_path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_projects_default_to_view_only() {
        for path in [
            "ssh://build-box/srv/city/lighthouse",
            "SSH://dev@host:2222/srv/repo",
            "http://beads.example.com:8443/harbor",
            "https://beads.example.com/harbor",
        ] {
            assert!(is_remote_project(path), "{path}");
            assert_eq!(default_permission(path), ProjectPermission::ViewOnly);
            let settings = AppSettings::default();
            assert_eq!(
                resolve_permission(&settings, path),
                ProjectPermission::ViewOnly
            );
            assert_eq!(require_write(&settings, path), Err(VIEW_ONLY_ERROR.into()));
        }
    }

    #[test]
    fn joined_remote_server_defaults_to_view_only_unless_explicitly_upgraded() {
        let mut settings = AppSettings::default();
        let path = "/home/dev/code/joined-harbor";
        assert_eq!(
            resolve_permission_with_remote(&settings, path, true),
            ProjectPermission::ViewOnly
        );
        assert_eq!(
            require_write_with_remote(&settings, path, true),
            Err(VIEW_ONLY_ERROR.into())
        );

        settings
            .project_permissions
            .insert(path.into(), ProjectPermission::Normal);
        assert_eq!(
            require_write_with_remote(&settings, path, true),
            Ok(ProjectPermission::Normal)
        );
    }

    #[test]
    fn local_and_wsl_projects_default_to_normal() {
        for path in [
            "/home/dev/code/harbor",
            "C:\\Users\\dev\\code\\harbor",
            "\\\\wsl.localhost\\Ubuntu\\home\\dev\\code\\breakwater",
            "\\\\wsl$\\Ubuntu\\home\\dev\\code\\breakwater",
            "wsl://Ubuntu/home/dev/code/breakwater",
        ] {
            assert!(!is_remote_project(path), "{path}");
            assert_eq!(default_permission(path), ProjectPermission::Normal);
            assert_eq!(
                require_write(&AppSettings::default(), path),
                Ok(ProjectPermission::Normal)
            );
        }
    }

    #[test]
    fn view_only_blocks_writes_and_switching_to_normal_or_full_allows_them() {
        let mut settings = AppSettings::default();
        let local = "/home/dev/code/harbor";
        let remote = "ssh://build-box/srv/city/lighthouse";

        // Explicitly restricting a local project to view_only refuses writes.
        settings
            .project_permissions
            .insert(local.into(), ProjectPermission::ViewOnly);
        assert_eq!(require_write(&settings, local), Err(VIEW_ONLY_ERROR.into()));

        // Switching the local project back to normal allows writes again.
        settings
            .project_permissions
            .insert(local.into(), ProjectPermission::Normal);
        assert_eq!(
            require_write(&settings, local),
            Ok(ProjectPermission::Normal)
        );

        // Upgrading a remote project from view_only default to normal allows writes.
        assert_eq!(
            require_write(&settings, remote),
            Err(VIEW_ONLY_ERROR.into())
        );
        settings
            .project_permissions
            .insert(remote.into(), ProjectPermission::Normal);
        assert_eq!(
            require_write(&settings, remote),
            Ok(ProjectPermission::Normal)
        );

        // Upgrading to full also allows writes and reports allows_full().
        settings
            .project_permissions
            .insert(remote.into(), ProjectPermission::Full);
        let perm = require_write(&settings, remote).unwrap();
        assert_eq!(perm, ProjectPermission::Full);
        assert!(perm.allows_writes());
        assert!(perm.allows_full());
    }

    #[test]
    fn trailing_slash_matches_saved_permission() {
        let mut settings = AppSettings::default();
        settings.project_permissions.insert(
            "ssh://build-box/srv/city/lighthouse".into(),
            ProjectPermission::Normal,
        );
        assert_eq!(
            resolve_permission(&settings, "ssh://build-box/srv/city/lighthouse/"),
            ProjectPermission::Normal
        );
    }

    #[test]
    fn require_write_state_uses_managed_mutex() {
        let mut settings = AppSettings::default();
        let remote = "ssh://build-box/srv/city/lighthouse";
        let state = Mutex::new(settings.clone());
        assert_eq!(
            require_write_state(&state, remote),
            Err(VIEW_ONLY_ERROR.into())
        );

        settings
            .project_permissions
            .insert(remote.into(), ProjectPermission::Normal);
        *state.lock().unwrap() = settings;
        assert_eq!(
            require_write_state(&state, remote),
            Ok(ProjectPermission::Normal)
        );
    }
}
