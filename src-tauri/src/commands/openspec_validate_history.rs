use crate::commands::external::{derive_workspace_context, WorkspaceContext};
use crate::db::pool::ProjectRegistry;
use crate::permissions::require_write_in_project;
use crate::ruflo::{join_key, key_part, Ruflo};
use crate::settings::AppSettings;
use chrono::{TimeZone, Utc};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type, PartialEq, Eq)]
pub struct ValidationHistoryEntry {
    pub change_slug: String,
    pub valid: bool,
    pub errors: Vec<String>,
    pub ts_epoch: u32,
    pub ts_iso: String,
}

#[derive(Debug, serde::Deserialize)]
struct ValidationResultShape {
    valid: bool,
    errors: Vec<String>,
}

pub(crate) fn build_history_key(
    workspace: &WorkspaceContext,
    change_slug: &str,
    valid: bool,
    ts_ms: u128,
) -> String {
    join_key(&[
        &workspace.label_branch,
        &workspace.label_worktree,
        &workspace.label_repo,
        &format!("openspec:{change_slug}"),
        "type:validate-history",
        if valid {
            "outcome:pass"
        } else {
            "outcome:fail"
        },
        &format!("ts:{ts_ms}"),
    ])
}

pub(crate) fn history_value(
    change_slug: &str,
    valid: bool,
    errors: Vec<String>,
    ts_ms: u128,
) -> ValidationHistoryEntry {
    let ts_epoch = ((ts_ms / 1000).min(u32::MAX as u128)) as u32;
    let ts_iso = Utc
        .timestamp_millis_opt(ts_ms as i64)
        .single()
        .unwrap_or_else(Utc::now)
        .to_rfc3339();
    ValidationHistoryEntry {
        change_slug: change_slug.into(),
        valid,
        errors,
        ts_epoch,
        ts_iso,
    }
}

#[tauri::command]
pub async fn record_openspec_validation(
    project_path: String,
    change_slug: String,
    result_json: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<(), String> {
    require_write_in_project(&settings, &registry, &project_path).await?;
    let parsed: ValidationResultShape = serde_json::from_str(&result_json)
        .map_err(|e| format!("invalid validation result JSON: {e}"))?;
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    let workspace = derive_workspace_context(&project_path).await?;
    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let key = build_history_key(&workspace, &change_slug, parsed.valid, ts_ms);
    let value = serde_json::to_string(&history_value(
        &change_slug,
        parsed.valid,
        parsed.errors,
        ts_ms,
    ))
    .map_err(|e| e.to_string())?;
    ruflo.store(&key, &value).await
}

#[tauri::command]
pub async fn list_openspec_validations(
    project_path: String,
    change_slug: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<Vec<ValidationHistoryEntry>, String> {
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    read_history(&ruflo, &change_slug).await
}

/// The newest results first.
async fn read_history(
    ruflo: &Ruflo,
    change_slug: &str,
) -> Result<Vec<ValidationHistoryEntry>, String> {
    let notes = ruflo
        .notes_with_text(50, |entry| {
            key_part(&entry.key, "type") == Some("validate-history")
                && key_part(&entry.key, "openspec") == Some(change_slug)
        })
        .await?;
    let mut entries: Vec<ValidationHistoryEntry> = notes
        .iter()
        .filter_map(|(_, text)| serde_json::from_str(text).ok())
        .filter(|entry: &ValidationHistoryEntry| entry.change_slug == change_slug)
        .collect();
    entries.sort_by_key(|entry| std::cmp::Reverse(entry.ts_epoch));
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> WorkspaceContext {
        WorkspaceContext {
            branch: "feat/x".into(),
            label_branch: "branch:feat/x".into(),
            label_worktree: "worktree:wt".into(),
            label_repo: "repo:BeadSpec".into(),
        }
    }

    #[test]
    fn key_has_a_separator_that_ruflo_accepts() {
        assert_eq!(
            build_history_key(&ctx(), "change-a", true, 1234),
            "branch:feat/x,worktree:wt,repo:BeadSpec,openspec:change-a,type:validate-history,outcome:pass,ts:1234"
        );
    }

    #[test]
    fn history_value_uses_seconds_epoch() {
        let value = history_value("change", false, vec!["err".into()], 2000);
        assert_eq!(value.ts_epoch, 2);
        assert!(chrono::DateTime::parse_from_rfc3339(&value.ts_iso).is_ok());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn history_is_stored_in_the_project_and_read_with_both_kinds_of_keys() {
        let fake = crate::ruflo::fake::FakeRuflo::new();
        let key = build_history_key(&ctx(), "a", true, 2000);
        let new = serde_json::to_string(&history_value("a", true, vec![], 2000)).unwrap();
        fake.ruflo.store(&key, &new).await.unwrap();
        assert!(fake.calls()[0].starts_with("memory|store|--key=branch:feat/x,"));

        let old = serde_json::to_string(&history_value("a", false, vec![], 9000)).unwrap();
        fake.notes(&[
            (&key, &new),
            ("x|openspec:a|type:validate-history|ts:9000", &old),
            ("x|openspec:b|type:validate-history|ts:2", &old),
            ("x|openspec:a|type:trajectory|ts:3", "{}"),
            ("x,openspec:a,type:validate-history,ts:4", "not-json"),
        ]);
        let history = read_history(&fake.ruflo, "a").await.unwrap();
        let times: Vec<_> = history.iter().map(|entry| entry.ts_epoch).collect();
        assert_eq!(times, [9, 2]);
    }
}
