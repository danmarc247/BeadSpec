//! Extension catalogue action preview and permission-guarded confirmation command.
//!
//! BeadSpec+ never executes arbitrary shell strings or downloads unverified extensions here.
//! This command enforces per-project permissions, rejects blocked tools, validates the confirmed
//! command text, and returns a clear result.

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::permissions;
use crate::settings::AppSettings;

/// Extension IDs that BeadSpec+ refuses to install or run.
const BLOCKED_EXTENSION_IDS: &[&str] = &[
    "cass",
    "beads_viewer",
    "beads_rust",
    "beads_viewer_rust",
    "bead-forge",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionActionKind {
    Install,
    Remove,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionActionOutcome {
    Succeeded,
    ManualRequired,
    Refused,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct ExtensionActionResult {
    pub extension_id: String,
    pub action: ExtensionActionKind,
    pub outcome: ExtensionActionOutcome,
    pub message: String,
    pub command_preview: String,
}

fn is_blocked_extension(extension_id: &str) -> bool {
    let normalized = extension_id.trim().to_ascii_lowercase();
    BLOCKED_EXTENSION_IDS
        .iter()
        .any(|blocked| normalized == *blocked)
}

fn validate_extension_request(
    settings: &AppSettings,
    project_path: &str,
    extension_id: &str,
    action: ExtensionActionKind,
    confirmed_command: &str,
) -> Result<ExtensionActionResult, String> {
    permissions::require_write(settings, project_path)?;
    if extension_id.trim().is_empty() {
        return Err("Choose an extension first.".into());
    }
    if is_blocked_extension(extension_id) {
        return Err(format!(
            "Extension '{extension_id}' is blocked and cannot be installed or removed from BeadSpec+."
        ));
    }
    let command = confirmed_command.trim();
    if command.is_empty() {
        return Err("Review and confirm the exact command before continuing.".into());
    }
    let verb = match action {
        ExtensionActionKind::Install => "install",
        ExtensionActionKind::Remove => "remove",
    };
    Ok(ExtensionActionResult {
        extension_id: extension_id.trim().to_owned(),
        action,
        outcome: ExtensionActionOutcome::ManualRequired,
        message: format!(
            "Confirmed {verb} command for {extension_id}. Run this command in your project terminal to apply it."
        ),
        command_preview: command.to_owned(),
    })
}

/// Validates permission and confirmation for an extension install or remove preview.
#[tauri::command]
pub async fn run_extension_action(
    project_path: String,
    extension_id: String,
    action: ExtensionActionKind,
    confirmed_command: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<ExtensionActionResult, String> {
    let snapshot = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .clone();
    validate_extension_request(
        &snapshot,
        &project_path,
        &extension_id,
        action,
        &confirmed_command,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::permissions::{ProjectPermission, VIEW_ONLY_ERROR};

    #[test]
    fn blocks_view_only_and_remote_projects() {
        let settings = AppSettings::default();
        let err = validate_extension_request(
            &settings,
            "ssh://build-box/srv/city/lighthouse",
            "beads-agent-setup",
            ExtensionActionKind::Install,
            "bd setup claude",
        )
        .unwrap_err();
        assert_eq!(err, VIEW_ONLY_ERROR);
    }

    #[test]
    fn refuses_blocked_extension_ids() {
        let settings = AppSettings::default();
        for blocked in BLOCKED_EXTENSION_IDS {
            let err = validate_extension_request(
                &settings,
                "/home/dev/code/harbor",
                blocked,
                ExtensionActionKind::Install,
                "echo test",
            )
            .unwrap_err();
            assert!(err.contains("blocked"), "{blocked}: {err}");
        }
    }

    #[test]
    fn accepts_confirmed_command_when_writable() {
        let mut settings = AppSettings::default();
        settings.project_permissions.insert(
            "ssh://build-box/srv/city/lighthouse".into(),
            ProjectPermission::Normal,
        );
        let result = validate_extension_request(
            &settings,
            "ssh://build-box/srv/city/lighthouse",
            "beads-agent-setup",
            ExtensionActionKind::Install,
            "bd setup claude",
        )
        .unwrap();
        assert_eq!(result.outcome, ExtensionActionOutcome::ManualRequired);
        assert_eq!(result.command_preview, "bd setup claude");
    }
}
