//! Commands for what changed since the user last looked.

use crate::bd::api::BeadsDataSource;
use crate::bd::snapshot::IssueSnapshot;
use crate::db::pool::{canonical_path, ProjectRegistry};
use crate::seen::plans::{read_plans, PlanState, TextCache};
use crate::seen::{Seen, UnseenIssues, UnseenPlan};
use chrono::Utc;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use tauri::State;

fn now_ms() -> f64 {
    Utc::now().timestamp_millis() as f64
}

/// An open project: its issues, if it has any, and the name under which its marks are kept.
struct Project {
    path: String,
    source: Option<BeadsDataSource>,
    workspace: String,
}

impl Project {
    async fn open(path: String, registry: &ProjectRegistry) -> Result<Self, String> {
        let (source, workspace) = match registry.get(&path).await {
            Ok(source) => {
                let workspace = source.workspace().to_owned();
                (Some(source), workspace)
            }
            // Without Beads there is no workspace, and no other folder shares the marks.
            Err(_) if registry.is_open_without_beads(&path).await => (None, canonical_path(&path)?),
            Err(error) => return Err(error),
        };
        Ok(Self {
            path,
            source,
            workspace,
        })
    }

    async fn snapshot(&self) -> Result<Option<Arc<IssueSnapshot>>, String> {
        match &self.source {
            Some(source) => source.snapshot().await.map(Some),
            None => Ok(None),
        }
    }

    async fn plans(&self, cache: &Arc<TextCache>) -> Result<BTreeMap<String, PlanState>, String> {
        // Without the issues, a plan only loses the rule that their progress is not told twice.
        let snapshot = self.snapshot().await?;
        read_plans(&self.path, snapshot.as_deref(), cache).await
    }
}

/// The issues with news, and what happened since the last visit.
pub async fn unseen_issues(source: &BeadsDataSource, seen: &Seen) -> Result<UnseenIssues, String> {
    // First the own writes, then the list: so the list includes them.
    let own = source.own_writes().take_done();
    let snapshot = match source.snapshot().await {
        Ok(snapshot) => snapshot,
        Err(error) => {
            source.own_writes().put_back(own);
            return Err(error);
        }
    };
    let pending = source.own_writes().pending();
    Ok(seen.issues(source.workspace(), &snapshot, &own, &pending, now_ms()))
}

#[tauri::command]
pub async fn get_unseen_issues(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
) -> Result<UnseenIssues, String> {
    let project = Project::open(project_path, &registry).await?;
    match &project.source {
        Some(source) => unseen_issues(source, &seen).await,
        None => Ok(UnseenIssues {
            issues: Vec::new(),
            visit: None,
        }),
    }
}

#[tauri::command]
pub async fn get_unseen_plans(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
    cache: State<'_, Arc<TextCache>>,
) -> Result<Vec<UnseenPlan>, String> {
    let project = Project::open(project_path, &registry).await?;
    let plans = project.plans(&cache).await?;
    Ok(seen.plans(&project.workspace, &plans))
}

/// The user looked at these issues and plans.
#[tauri::command]
pub async fn mark_seen(
    project_path: String,
    issues: Vec<String>,
    plans: Vec<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
    cache: State<'_, Arc<TextCache>>,
) -> Result<(), String> {
    let project = Project::open(project_path, &registry).await?;
    if !issues.is_empty() {
        if let Some(snapshot) = project.snapshot().await? {
            seen.see_issues(&project.workspace, &issues, &snapshot, now_ms());
        }
    }
    if !plans.is_empty() {
        let slugs: BTreeSet<String> = plans.into_iter().collect();
        let read = project.plans(&cache).await?;
        seen.see_plans(&project.workspace, &slugs, &read);
    }
    Ok(())
}

/// `plans` is false while OpenSpec is switched off: they were not on screen then.
#[tauri::command]
pub async fn mark_all_seen(
    project_path: String,
    plans: bool,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
    cache: State<'_, Arc<TextCache>>,
) -> Result<(), String> {
    let project = Project::open(project_path, &registry).await?;
    let snapshot = project.snapshot().await?;
    let plans = if plans {
        Some(project.plans(&cache).await?)
    } else {
        None
    };
    seen.see_all(
        &project.workspace,
        snapshot.as_deref(),
        plans.as_ref(),
        now_ms(),
    );
    Ok(())
}

/// Takes the last `mark_all_seen` back. False when the app was started again since then.
#[tauri::command]
pub async fn undo_mark_all_seen(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
) -> Result<bool, String> {
    let project = Project::open(project_path, &registry).await?;
    Ok(seen.undo_see_all(&project.workspace))
}

/// The user is there. True when a new visit begins with this.
#[tauri::command]
pub async fn note_visit(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    seen: State<'_, Seen>,
) -> Result<bool, String> {
    let project = Project::open(project_path, &registry).await?;
    Ok(seen.sign_of_user(&project.workspace, now_ms()))
}

// The stand-in for bd is a shell script.
#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::bd::fake::FakeBd;
    use crate::commands::write::write_issue;
    use serde_json::json;

    #[tokio::test]
    async fn an_own_change_is_no_news_and_the_same_change_by_others_is() {
        let fake = FakeBd::new();
        let issue = |id: &str, status: &str| {
            json!({"id": id, "title": id, "status": status, "comment_count": 0,
                "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"})
        };
        fake.answer("list", &json!([issue("B-1", "open"), issue("B-2", "open")]));
        fake.write("update", "ok");
        let source = fake.connect().await;
        let seen = Seen::new(None);
        assert!(unseen_issues(&source, &seen)
            .await
            .unwrap()
            .issues
            .is_empty());

        write_issue(&source, &["update", "B-1", "--status=blocked"])
            .await
            .unwrap();
        fake.answer(
            "list",
            &json!([issue("B-1", "blocked"), issue("B-2", "blocked")]),
        );
        fake.answer("commit", &json!({"branch": "main", "commit": "c2"}));
        let news = unseen_issues(&source, &seen).await.unwrap().issues;
        assert_eq!(news.len(), 1);
        assert_eq!(news[0].id, "B-2");
        assert_eq!(news[0].status_before.as_deref(), Some("open"));
    }

    #[tokio::test]
    async fn a_failed_read_keeps_the_note_of_an_own_change() {
        let fake = FakeBd::new();
        fake.write("update", "ok");
        let source = fake.connect().await;
        write_issue(&source, &["update", "B-1", "--status=blocked"])
            .await
            .unwrap();
        fake.fail("list", "database is locked");
        assert!(unseen_issues(&source, &Seen::new(None)).await.is_err());
        assert_eq!(source.own_writes().pending().len(), 1);
    }
}
