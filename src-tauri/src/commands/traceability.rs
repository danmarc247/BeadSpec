//! Commands for the "Code changes" section. The work happens in `crate::traceability`.
use super::external::is_valid_issue_id;
use crate::bd::snapshot::IssueSnapshot;
use crate::db::pool::ProjectRegistry;
use crate::traceability::{
    commit_file_patch, commit_files, find_commits as commits_named, linked_commits,
    linked_pull_requests, pull_request_diff, ChangeTarget, CommitFiles, FilePatch, LinkedCommit,
    LinkedCommits, LinkedPullRequests, PullRequestDiff, Target, TraceError, Workspace,
};
use serde::Deserialize;
use specta::Type;
use std::sync::Arc;
use tauri::State;

type Registry<'a> = State<'a, Arc<ProjectRegistry>>;

/// What the user looks at.
#[derive(Debug, Clone, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TraceSubject {
    Issue {
        id: String,
    },
    /// `name` is the folder; an archived one starts with a date that `slug` does not have.
    Change {
        name: String,
        slug: String,
    },
}

impl TraceSubject {
    fn check(&self) -> Result<(), TraceError> {
        let is_name = |name: &str| is_valid_issue_id(name) && !name.contains("..");
        let (what, is_valid) = match self {
            Self::Issue { id } => ("issue ID", is_valid_issue_id(id)),
            Self::Change { name, slug } => ("change name", is_name(name) && is_name(slug)),
        };
        is_valid
            .then_some(())
            .ok_or_else(|| TraceError::invalid(what))
    }

    /// What Beads knows about the subject. Without a snapshot only its own name is left.
    fn target(&self, snapshot: Option<&IssueSnapshot>) -> Target {
        match self {
            Self::Issue { id } => {
                let row = snapshot.and_then(|snapshot| snapshot.get(id));
                Target {
                    issue_ids: vec![id.clone()],
                    change: None,
                    branches: row
                        .into_iter()
                        .flat_map(|row| &row.task.labels)
                        .filter_map(|label| label.strip_prefix("branch:"))
                        .map(str::to_owned)
                        .collect(),
                    external_ref: row.and_then(|row| row.external_ref.clone()),
                }
            }
            Self::Change { name, slug } => Target {
                issue_ids: snapshot
                    .into_iter()
                    .flat_map(|snapshot| snapshot.change_issues(slug))
                    .map(|row| row.task.id.clone())
                    .filter(|id| is_valid_issue_id(id))
                    .collect(),
                change: Some(ChangeTarget {
                    name: name.clone(),
                    slug: slug.clone(),
                }),
                ..Target::default()
            },
        }
    }
}

/// The target, and why Beads could not add to it.
async fn target_of(
    subject: &TraceSubject,
    project_path: &str,
    registry: &Registry<'_>,
) -> Result<(Target, Option<String>), TraceError> {
    subject.check()?;
    let snapshot = match registry.get(project_path).await {
        Ok(source) => source.snapshot().await.map_err(|error| error.to_string()),
        Err(error) => Err(error),
    };
    Ok(match snapshot {
        Ok(snapshot) => (subject.target(Some(&snapshot)), None),
        Err(error) => (subject.target(None), Some(error)),
    })
}

#[tauri::command]
pub async fn list_linked_commits(
    project_path: String,
    subject: TraceSubject,
    offset: u32,
    limit: u32,
    registry: Registry<'_>,
) -> Result<LinkedCommits, TraceError> {
    let (target, beads_error) = target_of(&subject, &project_path, &registry).await?;
    let workspace = Workspace::open(&project_path)?;
    let mut linked = linked_commits(&workspace, &target, offset, limit).await?;
    linked.beads_error = beads_error;
    Ok(linked)
}

/// `commits` are hashes from `list_linked_commits`: pull requests with one of them are linked.
#[tauri::command]
pub async fn list_linked_pull_requests(
    project_path: String,
    subject: TraceSubject,
    commits: Vec<String>,
    registry: Registry<'_>,
) -> Result<LinkedPullRequests, TraceError> {
    let (target, _) = target_of(&subject, &project_path, &registry).await?;
    linked_pull_requests(&Workspace::open(&project_path)?, &target, &commits).await
}

/// The commits among `hashes`, which can be shortened. Unknown ones are left out.
#[tauri::command]
pub async fn find_commits(
    project_path: String,
    hashes: Vec<String>,
) -> Result<Vec<LinkedCommit>, TraceError> {
    commits_named(&Workspace::open(&project_path)?, &hashes).await
}

#[tauri::command]
pub async fn get_commit_files(
    project_path: String,
    commit: String,
) -> Result<CommitFiles, TraceError> {
    commit_files(&Workspace::open(&project_path)?, &commit).await
}

#[tauri::command]
pub async fn get_commit_file_patch(
    project_path: String,
    commit: String,
    path: String,
    old_path: Option<String>,
) -> Result<FilePatch, TraceError> {
    let workspace = Workspace::open(&project_path)?;
    commit_file_patch(&workspace, &commit, &path, old_path.as_deref()).await
}

#[tauri::command]
pub async fn get_pull_request_diff(
    project_path: String,
    number: u32,
) -> Result<PullRequestDiff, TraceError> {
    pull_request_diff(&Workspace::open(&project_path)?, number).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn issue(id: &str) -> TraceSubject {
        TraceSubject::Issue { id: id.into() }
    }
    fn change(name: &str, slug: &str) -> TraceSubject {
        TraceSubject::Change {
            name: name.into(),
            slug: slug.into(),
        }
    }

    #[test]
    fn names_that_could_be_options_or_paths_are_refused() {
        assert!(issue("harbor-9k2.1").check().is_ok());
        assert!(change("2026-01-02-add-x", "add-x").check().is_ok());
        for bad in ["", "--all", "-x", "a b", "a;b", "a\nb", "$(x)"] {
            assert!(issue(bad).check().is_err(), "{bad}");
            assert!(change("ok", bad).check().is_err(), "{bad}");
        }
        assert!(change("a..b", "ok").check().is_err());
        assert!(change("../x", "ok").check().is_err());
    }

    #[test]
    fn labels_and_external_ref_come_from_beads() {
        let snapshot = IssueSnapshot::from_values(&[
            json!({"id": "x-1", "title": "", "status": "open", "external_ref": "gh-7",
                "labels": ["branch:feat/a", "repo:x", "openspec:add-x"]}),
            json!({"id": "x-2", "title": "", "status": "closed", "labels": ["openspec:add-x"]}),
        ]);
        let target = issue("x-1").target(Some(&snapshot));
        assert_eq!(target.branches, ["feat/a"]);
        assert_eq!(target.external_ref.as_deref(), Some("gh-7"));
        let target = change("add-x", "add-x").target(Some(&snapshot));
        assert_eq!(target.issue_ids, ["x-1", "x-2"]);
        assert_eq!(issue("x-1").target(None).issue_ids, ["x-1"]);
    }
}
