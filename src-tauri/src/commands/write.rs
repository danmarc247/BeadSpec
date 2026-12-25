use crate::db::pool::{BeadsDataSource, ProjectRegistry};
use crate::permissions::{require_write_for_source, require_write_state};
use crate::settings::AppSettings;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

use tauri::State;

/// What bd or the Beads server answered to a write command.
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, specta::Type)]
pub struct WriteResult {
    pub output: String,
}

/// Translate supported native operations without changing the existing IPC surface.
fn http_write(args: &[&str], actor: &str) -> Option<(&'static str, &'static str, String, Value)> {
    let id = args.get(1).copied().unwrap_or("");
    let path = format!("/issues/{}", crate::bd::api::encode_segment(id));
    match *args.first()? {
        "create" => {
            let mut body = json!({"actor":actor});
            for arg in &args[1..] {
                let (key, value) = arg.strip_prefix("--")?.split_once('=')?;
                let key = if key == "type" { "issue_type" } else { key };
                body[key] = if key == "priority" {
                    json!(value.parse::<u8>().ok()?)
                } else {
                    json!(value)
                };
            }
            Some(("issues.create", "POST", "/issues".into(), body))
        }
        "update" => {
            let mut patch = json!({});
            for arg in &args[2..] {
                let (key, value) = arg.strip_prefix("--")?.split_once('=')?;
                let key = match key {
                    "type" => "issue_type",
                    "acceptance" => "acceptance_criteria",
                    "add-label" => "add_labels",
                    "remove-label" => "remove_labels",
                    key => key,
                };
                if ![
                    "title",
                    "description",
                    "design",
                    "acceptance_criteria",
                    "notes",
                    "status",
                    "priority",
                    "issue_type",
                    "assignee",
                    "add_labels",
                    "remove_labels",
                ]
                .contains(&key)
                {
                    return None;
                }
                patch[key] = match key {
                    "priority" => json!(value.parse::<u8>().ok()?),
                    "add_labels" | "remove_labels" => json!([value]),
                    _ => json!(value),
                };
            }
            Some((
                "issues.update",
                "PATCH",
                path,
                json!({"actor":actor,"patch":patch}),
            ))
        }
        "tag" => Some((
            "issues.update",
            "PATCH",
            path,
            json!({"actor":actor,"patch":{"add_labels":[args.get(2)?]}}),
        )),
        "close" => Some((
            "issues.close",
            "POST",
            format!("{path}:close"),
            json!({"actor":actor,"force":args.contains(&"--force")}),
        )),
        "reopen" => Some((
            "issues.reopen",
            "POST",
            format!("{path}:reopen"),
            json!({"actor":actor}),
        )),
        "comment" => Some((
            "issues.addComment",
            "POST",
            format!("{path}/comments"),
            json!({"author":actor,"text":args.last()?}),
        )),
        "delete" => Some((
            "issues.delete",
            "POST",
            "/issues:delete".into(),
            json!({"actor":actor,"ids":[id],"force":args.contains(&"--force")}),
        )),
        "dep" => {
            let add = id == "add";
            let edge =
                json!({"issue_id":args.get(2)?,"depends_on_id":args.get(3)?,"type":"blocks"});
            Some((
                if add {
                    "dependencies.add"
                } else {
                    "dependencies.remove"
                },
                "POST",
                format!("/dependencies:{}", if add { "add" } else { "remove" }),
                if add {
                    json!({"actor":actor,"edges":[edge]})
                } else {
                    json!({"actor":actor,"issue_id":args.get(2)?,"depends_on_id":args.get(3)?})
                },
            ))
        }
        _ => None,
    }
}

async fn run_write(
    project_path: &str,
    args: &[&str],
    registry: &State<'_, Arc<ProjectRegistry>>,
    settings: &State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    require_write_state(settings, project_path)?;
    let source = registry.get(project_path).await?;
    require_write_for_source(settings, &source)?;
    Ok(WriteResult {
        output: write_issue(&source, args).await?,
    })
}

/// Run a bd write command, over HTTP when the project and the command support it.
pub async fn write_issue(source: &BeadsDataSource, args: &[&str]) -> Result<String, String> {
    match http_write(args, source.actor()) {
        Some((capability, method, path, body)) => {
            source.write(args, capability, method, &path, body).await
        }
        None => source.run_cli(args).await,
    }
}

/// What decides how an issue can be opened again.
#[derive(Clone, Copy)]
struct IssueState<'a> {
    status: &'a str,
    defer_until: Option<&'a str>,
}

impl<'a> IssueState<'a> {
    fn of(issue: &'a Value) -> Self {
        Self {
            status: issue["status"].as_str().unwrap_or(""),
            defer_until: issue["defer_until"]
                .as_str()
                .filter(|date| !date.is_empty()),
        }
    }
}

/// The bd command that moves an issue to `target`. `current` matters only for "open".
fn status_args(id: &str, current: IssueState<'_>, target: &str, force: bool) -> Vec<String> {
    let mut args = match (target, current.status) {
        ("closed", _) => vec!["close".into(), id.into()],
        // bd reopen acts on closed issues only. For any other it succeeds and does nothing.
        ("open", "closed") => vec!["reopen".into(), id.into()],
        _ => vec!["update".into(), id.into(), format!("--status={target}")],
    };
    match target {
        "closed" if force => args.push("--force".into()),
        // An open issue with a defer date would stay out of the ready list until that date.
        "open" if current.status != "closed" && current.defer_until.is_some() => {
            args.push("--defer=".into())
        }
        _ => {}
    }
    args
}

/// Change an issue's status, and fail unless the issue has that status afterwards: bd also
/// reports success for a change it did not make.
pub async fn set_issue_status(
    source: &BeadsDataSource,
    id: &str,
    status: &str,
    force: bool,
) -> Result<String, String> {
    let current = match status {
        "open" => source.get_issue(id).await?,
        _ => Value::Null,
    };
    let args = status_args(id, IssueState::of(&current), status, force);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = write_issue(source, &args).await?;

    let issue = source
        .get_issue(id)
        .await
        .map_err(|error| format!("The new status of {id} could not be confirmed: {error}"))?;
    match IssueState::of(&issue).status {
        now if now == status => Ok(output),
        now => Err(format!(
            "bd accepted the change, but {id} is {now} instead of {status}"
        )),
    }
}

fn check_issue_id(id: &str) -> Result<(), String> {
    if crate::commands::external::is_valid_issue_id(id) {
        Ok(())
    } else {
        Err(format!("Invalid issue ID: {id}"))
    }
}

fn check_editable_field(field: &str) -> Result<(), String> {
    const ALLOWED_FIELDS: &[&str] = &[
        "title",
        "description",
        "design",
        "acceptance",
        "acceptance_criteria",
        "notes",
        "status",
        "priority",
        "type",
        "issue_type",
        "assignee",
        "add-label",
        "remove-label",
        "defer",
        "due",
        "estimate",
        "external-ref",
    ];
    if ALLOWED_FIELDS.contains(&field) {
        Ok(())
    } else {
        Err(format!("Unsupported issue field: {field}"))
    }
}

#[tauri::command]
pub async fn update_task_field(
    project_path: String,
    issue_id: String,
    field: String,
    value: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&issue_id)?;
    check_editable_field(&field)?;
    let flag = format!("--{}={}", field, value);
    run_write(
        &project_path,
        &["update", &issue_id, &flag],
        &registry,
        &settings,
    )
    .await
}

#[tauri::command]
pub async fn add_label(
    project_path: String,
    issue_id: String,
    label: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&issue_id)?;
    run_write(
        &project_path,
        &["tag", &issue_id, &label],
        &registry,
        &settings,
    )
    .await
}

#[tauri::command]
pub async fn remove_label(
    project_path: String,
    issue_id: String,
    label: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&issue_id)?;
    let flag = format!("--remove-label={}", label);
    run_write(
        &project_path,
        &["update", &issue_id, &flag],
        &registry,
        &settings,
    )
    .await
}

#[tauri::command]
pub async fn add_comment(
    project_path: String,
    issue_id: String,
    body: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&issue_id)?;
    run_write(
        &project_path,
        &["comment", &issue_id, "--", &body],
        &registry,
        &settings,
    )
    .await
}

#[tauri::command]
pub async fn link_dependency(
    project_path: String,
    blocked_id: String,
    blocking_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&blocked_id)?;
    check_issue_id(&blocking_id)?;
    run_write(
        &project_path,
        &["dep", "add", &blocked_id, &blocking_id],
        &registry,
        &settings,
    )
    .await
}

#[tauri::command]
pub async fn unlink_dependency(
    project_path: String,
    blocked_id: String,
    blocking_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<WriteResult, String> {
    check_issue_id(&blocked_id)?;
    check_issue_id(&blocking_id)?;
    run_write(
        &project_path,
        &["dep", "remove", &blocked_id, &blocking_id],
        &registry,
        &settings,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserve_create_and_comment_payloads() {
        let (cap, method, path, body) = http_write(
            &["create", "--title=hello", "--priority=2", "--type=task"],
            "me",
        )
        .unwrap();
        assert_eq!(
            (cap, method, path.as_str()),
            ("issues.create", "POST", "/issues")
        );
        assert_eq!(body["priority"], 2);
        assert_eq!(body["issue_type"], "task");
        let (_, _, _, body) = http_write(&["comment", "a", "--", "text"], "me").unwrap();
        assert_eq!(body, json!({"author":"me","text":"text"}));
    }
    #[test]
    fn unsupported_fields_stay_native() {
        assert!(http_write(&["update", "a", "--owner=you"], "me").is_none());
    }
    #[test]
    fn dependency_direction_is_preserved() {
        let (_, _, path, body) = http_write(&["dep", "add", "blocked", "blocking"], "me").unwrap();
        assert_eq!(path, "/dependencies:add");
        assert_eq!(body["edges"][0]["issue_id"], "blocked");
        assert_eq!(body["edges"][0]["depends_on_id"], "blocking");
    }
    #[test]
    fn confirmed_delete_uses_native_and_http_force_semantics() {
        let (_, _, path, body) = http_write(&["delete", "B-1", "--force"], "me").unwrap();
        assert_eq!(path, "/issues:delete");
        assert_eq!(body["force"], true);
    }

    /// Recorded with bd 1.4.1: `reopen`, `update --status=open` and
    /// `update --status=open --defer=` on an issue in each state.
    fn recorded_opens() -> Vec<Value> {
        serde_json::from_str(include_str!("../../tests/fixtures/status/to-open.json")).unwrap()
    }
    #[test]
    fn opening_uses_a_command_that_bd_acts_on_for_every_state() {
        let recorded = recorded_opens();
        let mut states = std::collections::BTreeSet::new();
        for issue in recorded.iter().map(|call| &call["before"]) {
            let id = issue["id"].as_str().unwrap();
            let args = status_args(id, IssueState::of(issue), "open", false);
            // Every state was recorded with all three commands, each on its own issue.
            let same_state = |call: &&Value| {
                call["args"][0] == args[0]
                    && call["args"].as_array().unwrap()[2..] == args[2..]
                    && call["before"]["status"] == issue["status"]
                    && call["before"]["defer_until"] == issue["defer_until"]
            };
            let call = recorded.iter().find(same_state).unwrap();
            assert_eq!(call["exit"], 0);
            assert_eq!(call["after"]["status"], "open", "{args:?} on {issue}");
            assert_eq!(call["ready"], true, "{args:?} on {issue}");
            states.insert((
                issue["status"].as_str().unwrap(),
                issue["defer_until"].is_string(),
            ));
        }
        assert_eq!(
            states.into_iter().collect::<Vec<_>>(),
            [
                ("blocked", false),
                ("closed", false),
                ("closed", true),
                ("deferred", false),
                ("deferred", true),
                ("in_progress", false),
                ("open", false)
            ]
        );
    }
    #[test]
    fn status_commands() {
        let state = |status, defer_until| IssueState {
            status,
            defer_until,
        };
        let date = Some("2098-12-31T23:00:00Z");
        for (current, target, force, expected) in [
            (state("closed", None), "open", false, "reopen B-1"),
            // reopen clears the date itself.
            (state("closed", date), "open", false, "reopen B-1"),
            (
                state("in_progress", None),
                "open",
                false,
                "update B-1 --status=open",
            ),
            (
                state("blocked", None),
                "open",
                false,
                "update B-1 --status=open",
            ),
            (
                state("deferred", None),
                "open",
                false,
                "update B-1 --status=open",
            ),
            (
                state("deferred", date),
                "open",
                false,
                "update B-1 --status=open --defer=",
            ),
            // Started or blocked while deferred: the date is still there.
            (
                state("in_progress", date),
                "open",
                false,
                "update B-1 --status=open --defer=",
            ),
            (
                state("open", date),
                "open",
                false,
                "update B-1 --status=open --defer=",
            ),
            (
                state("closed", None),
                "in_progress",
                false,
                "update B-1 --status=in_progress",
            ),
            (
                state("open", None),
                "blocked",
                false,
                "update B-1 --status=blocked",
            ),
            (state("open", None), "closed", false, "close B-1"),
            (state("open", None), "closed", true, "close B-1 --force"),
        ] {
            assert_eq!(
                status_args("B-1", current, target, force).join(" "),
                expected
            );
        }
    }
    #[test]
    fn opening_is_a_status_patch_unless_a_defer_date_must_be_cleared() {
        let http = |defer_until| {
            let current = IssueState {
                status: "in_progress",
                defer_until,
            };
            let args = status_args("B-1", current, "open", false);
            let args: Vec<&str> = args.iter().map(String::as_str).collect();
            http_write(&args, "me")
        };
        let (capability, method, path, body) = http(None).unwrap();
        assert_eq!(
            (capability, method, path.as_str()),
            ("issues.update", "PATCH", "/issues/B-1")
        );
        assert_eq!(body, json!({"actor":"me","patch":{"status":"open"}}));
        // The HTTP patch has no defer field, so bd itself has to do it.
        assert!(http(Some("2098-12-31T23:00:00Z")).is_none());
    }

    #[test]
    fn rejects_disallowed_fields_and_invalid_issue_ids() {
        assert!(check_editable_field("title").is_ok());
        assert!(check_editable_field("priority").is_ok());
        assert!(check_editable_field("db").is_err());
        assert!(check_editable_field("config").is_err());
        assert!(check_editable_field("actor").is_err());
        assert!(check_issue_id("BEADSPEC-123").is_ok());
        assert!(check_issue_id("--db=/tmp/x").is_err());
        assert!(check_issue_id("../bad").is_err());
    }

    /// A bd that answers every write with success. `show` prints `before` until the
    /// first write and `after` from then on; an empty `after` makes that read fail.
    #[cfg(unix)]
    async fn project_with_bd(
        before: &Value,
        after: Option<&Value>,
    ) -> (tempfile::TempDir, BeadsDataSource) {
        let dir = tempfile::tempdir().unwrap();
        let context = json!({"beads_dir":dir.path(),"dolt_mode":"embedded"});
        for (name, value) in [("context", Some(&context)), ("before", Some(before))] {
            std::fs::write(dir.path().join(name), value.unwrap().to_string()).unwrap();
        }
        if let Some(after) = after {
            std::fs::write(dir.path().join("after"), after.to_string()).unwrap();
        }
        let binary = dir.path().join("bd");
        crate::test_programs::write_program(
            &binary,
            r#"#!/bin/sh
case "$3" in
version) echo 'bd version 1.4.1'; exit ;;
context) cat context; exit ;;
esac
shift 4
case "$1" in
config) echo '{"value":"false"}' ;;
show) if [ -e writes ]; then cat after; else cat before; fi ;;
*) echo "$*" >> writes ;;
esac
"#,
        );
        let path = |path: &std::path::Path| path.to_string_lossy().into_owned();
        let source = BeadsDataSource::connect(&path(dir.path()), &path(&binary), "me")
            .await
            .unwrap();
        (dir, source)
    }
    #[cfg(unix)]
    fn writes(dir: &tempfile::TempDir) -> String {
        std::fs::read_to_string(dir.path().join("writes")).unwrap()
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn opening_reads_the_issue_first_and_clears_its_defer_date() {
        let recorded = recorded_opens();
        let call = recorded
            .iter()
            .find(|call| call["before"]["defer_until"].is_string() && call["ready"] == true)
            .unwrap();
        let (dir, source) = project_with_bd(&call["before"], Some(&call["after"])).await;
        let id = call["before"]["id"].as_str().unwrap();
        set_issue_status(&source, id, "open", false).await.unwrap();
        assert_eq!(
            writes(&dir),
            format!("update {id} --status=open --defer=\n")
        );
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn a_write_that_changes_nothing_is_an_error() {
        let recorded = recorded_opens();
        let ignored = recorded
            .iter()
            .find(|call| call["args"][0] == "reopen" && call["after"]["status"] == "blocked")
            .unwrap();
        for target in ["open", "in_progress", "closed"] {
            let (dir, source) = project_with_bd(&ignored["before"], Some(&ignored["after"])).await;
            let error = set_issue_status(&source, "B-1", target, false)
                .await
                .unwrap_err();
            assert!(error.contains("is blocked instead of"), "{target}: {error}");
            assert_eq!(writes(&dir).lines().count(), 1, "never retried");
        }
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn a_write_that_cannot_be_checked_is_not_reported_as_done() {
        let recorded = recorded_opens();
        let (_dir, source) = project_with_bd(&recorded[0]["before"], None).await;
        let error = set_issue_status(&source, "B-1", "blocked", false)
            .await
            .unwrap_err();
        assert!(error.contains("could not be confirmed"), "{error}");
    }
}
