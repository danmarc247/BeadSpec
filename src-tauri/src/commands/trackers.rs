//! Commands for outside issue trackers. The work happens in `crate::trackers`.
use crate::bd::snapshot::IssueSnapshot;
use crate::db::pool::ProjectRegistry;
use crate::settings::AppSettings;
use crate::trackers::{
    CredentialSource, Limits, OutsideLink, Token, TrackerConnection, TrackerCredentials,
    TrackerError, TrackerKind, TrackerReading, TrackerSyncDirection, TrackerSyncPreview,
    TrackerSyncResult,
};
use serde::Serialize;
use specta::Type;
use std::sync::{Arc, Mutex};
use tauri::State;

/// What the settings mean, without contacting the tracker.
#[derive(Debug, Clone, Serialize, Type)]
pub struct TrackerConnectionInfo {
    /// The settings as they are used, with the usual address filled in.
    pub connection: TrackerConnection,
    /// The only host that gets the token.
    pub host: String,
    /// Where the token comes from. None if there is none.
    pub credential: Option<CredentialSource>,
    /// The environment variable that can hold the token.
    pub token_variable: String,
}

/// A bead with what it says about an outside issue.
#[derive(Debug, Clone, Serialize, Type)]
pub struct TrackerBead {
    pub id: String,
    pub title: String,
    pub status: String,
    pub priority: i32,
    pub task_type: String,
    pub updated_at: String,
    /// The OpenSpec changes it belongs to.
    pub changes: Vec<String>,
    pub external_ref: Option<String>,
    pub link: OutsideLink,
}

fn variable(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

fn inspect(
    connection: &TrackerConnection,
    credentials: &TrackerCredentials,
    variable: impl Fn(&str) -> Option<String>,
) -> Result<TrackerConnectionInfo, TrackerError> {
    Ok(TrackerConnectionInfo {
        connection: connection.normalized()?,
        host: connection.host()?,
        credential: credentials
            .find(connection, variable)?
            .map(|(_, source)| source),
        token_variable: connection.kind.token_variable().to_owned(),
    })
}

#[tauri::command]
pub fn inspect_tracker_connection(
    connection: TrackerConnection,
    credentials: State<'_, TrackerCredentials>,
) -> Result<TrackerConnectionInfo, TrackerError> {
    inspect(&connection, &credentials, variable)
}

/// Keeps the token in memory until the app closes.
#[tauri::command]
pub fn save_tracker_token(
    connection: TrackerConnection,
    token: String,
    credentials: State<'_, TrackerCredentials>,
) -> Result<TrackerConnectionInfo, TrackerError> {
    credentials.save(&connection, Token::new(&token)?)?;
    inspect(&connection, &credentials, variable)
}

#[tauri::command]
pub fn forget_tracker_token(
    connection: TrackerConnection,
    credentials: State<'_, TrackerCredentials>,
) -> Result<TrackerConnectionInfo, TrackerError> {
    credentials.forget(&connection)?;
    inspect(&connection, &credentials, variable)
}

fn beads(
    snapshot: &IssueSnapshot,
    connection: &TrackerConnection,
) -> Result<Vec<TrackerBead>, TrackerError> {
    let references = connection.references()?;
    Ok(snapshot
        .rows()
        .filter(|row| !row.is_deleted() && !row.task.is_system)
        .map(|row| TrackerBead {
            id: row.task.id.clone(),
            title: row.task.title.clone(),
            status: row.task.status.clone(),
            priority: row.task.priority,
            task_type: row.task.task_type.clone(),
            updated_at: row.task.updated_at.clone(),
            changes: row.change_slugs().map(str::to_owned).collect(),
            link: references.link(row.external_ref.as_deref()),
            external_ref: row.external_ref.clone(),
        })
        .collect())
}

/// The beads of a project and the outside issues they name. Does not contact the tracker.
#[tauri::command]
pub async fn list_tracker_beads(
    project_path: String,
    connection: TrackerConnection,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<TrackerBead>, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) if registry.is_open_without_beads(&project_path).await => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    beads(&*source.snapshot().await?, &connection).map_err(|error| error.message)
}

/// Asks the tracker for its issues, once.
#[tauri::command]
pub async fn read_tracker_issues(
    connection: TrackerConnection,
    credentials: State<'_, TrackerCredentials>,
) -> Result<TrackerReading, TrackerError> {
    credentials
        .read(&connection, variable, &Limits::default())
        .await
}

/// Ends a reading of these issues, if there is one.
#[tauri::command]
pub fn stop_tracker_reading(
    connection: TrackerConnection,
    credentials: State<'_, TrackerCredentials>,
) -> Result<(), TrackerError> {
    credentials.stop(&connection)
}

/// Preview a tracker sync using `bd <kind> sync --dry-run`. Does not modify beads or tracker.
#[tauri::command]
pub async fn preview_tracker_sync(
    project_path: String,
    kind: TrackerKind,
    direction: TrackerSyncDirection,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<TrackerSyncPreview, String> {
    let bd_override = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .binary_paths
        .bd
        .clone();
    crate::trackers::sync::run_preview(&project_path, &bd_override, kind, direction).await
}

/// Run a confirmed tracker sync (`bd <kind> sync`). Enforces project write permission.
#[tauri::command]
pub async fn run_tracker_sync(
    project_path: String,
    kind: TrackerKind,
    direction: TrackerSyncDirection,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<TrackerSyncResult, String> {
    crate::permissions::require_write_in_project(&settings, &registry, &project_path).await?;
    let bd_override = settings
        .lock()
        .unwrap_or_else(|err| err.into_inner())
        .binary_paths
        .bd
        .clone();
    crate::trackers::sync::run_sync(&project_path, &bd_override, kind, direction).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::trackers::TrackerKind;
    use serde_json::json;

    fn github() -> TrackerConnection {
        TrackerConnection {
            kind: TrackerKind::Github,
            address: String::new(),
            project: "harbor-example/harbor".into(),
            account: String::new(),
        }
    }

    #[test]
    fn the_window_learns_where_a_token_comes_from_but_never_the_token() {
        let credentials = TrackerCredentials::default();
        let info = inspect(&github(), &credentials, |_| None).unwrap();
        assert_eq!(info.credential, None);
        assert_eq!(info.host, "api.github.com");
        assert_eq!(info.token_variable, "GITHUB_TOKEN");

        let from_environment = |name: &str| (name == "GITHUB_TOKEN").then(|| "s3cret-env".into());
        let info = inspect(&github(), &credentials, from_environment).unwrap();
        assert_eq!(info.credential, Some(CredentialSource::Environment));

        credentials
            .save(&github(), Token::new("s3cret-typed").unwrap())
            .unwrap();
        let info = inspect(&github(), &credentials, from_environment).unwrap();
        assert_eq!(info.credential, Some(CredentialSource::Session));
        let shown = format!("{info:?}{}", serde_json::to_string(&info).unwrap());
        assert!(!shown.contains("s3cret"), "{shown}");
    }

    #[test]
    fn lists_beads_with_their_links_and_leaves_out_records_of_the_tools() {
        let snapshot = IssueSnapshot::from_values(&[
            json!({"id": "x-1", "title": "Linked", "status": "open", "priority": 1, "issue_type": "task",
                "external_ref": "https://github.com/harbor-example/harbor/issues/112", "labels": ["openspec:add-x"]}),
            json!({"id": "x-2", "title": "Alone", "status": "closed", "priority": 2, "issue_type": "task"}),
            json!({"id": "x-3", "title": "Gone", "status": "deleted", "priority": 2, "issue_type": "task"}),
            json!({"id": "x-4", "title": "Mail", "status": "open", "priority": 2, "issue_type": "message"}),
        ]);
        let beads = beads(&snapshot, &github()).unwrap();
        let links: Vec<_> = beads
            .iter()
            .map(|bead| (bead.id.as_str(), &bead.link))
            .collect();
        assert_eq!(
            links,
            [
                ("x-1", &OutsideLink::Issue { key: "#112".into() }),
                ("x-2", &OutsideLink::None)
            ]
        );
        assert_eq!(beads[0].changes, ["add-x"]);
    }
}
