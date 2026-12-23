//! Commands of the "Needs you" view: what waits for a person, and the answers.

use crate::bd::api::BeadsDataSource;
use crate::commands::external::{human_respond_args, is_valid_issue_id};
use crate::commands::write::{set_issue_status, write_issue};
use crate::db::pool::ProjectRegistry;
use crate::needs_you::{
    latest_reply, needs_you, reply_candidates, waiting_work, NeedsYou, Reply, WaitingItem,
};
use crate::progress::{clean_item_title, parse_ts_ms};
use serde_json::Value;
use sqlx::types::chrono::{Local, NaiveDate, Utc};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::State;

/// One bd call reads the comments of this many issues.
const REPLY_BATCH: usize = 50;
/// A project with more commented open issues than this gets the most recent ones checked.
const MAX_REPLY_ISSUES: usize = 500;

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ReplyItem {
    pub id: String,
    pub title: String,
    pub issue_type: String,
    pub status: String,
    pub priority: i32,
    pub author: String,
    pub text: String,
    pub at: String,
    pub your_text: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct Replies {
    pub items: Vec<ReplyItem>,
    /// Commented issues that were not looked at, because there are too many.
    pub unchecked: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum AnswerThen {
    /// The question is settled: `bd human respond`, which always closes the issue.
    Close,
    /// Work goes on: a comment, then the `human` label goes away.
    HandBack,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AnswerOutcome {
    Done,
    /// The answer is saved as a comment, but the issue still waits. Trying again must not
    /// write the comment a second time.
    CommentOnly {
        error: String,
    },
    /// Somebody else answered or closed it first. Nothing was written.
    NotWaiting {
        status: String,
    },
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PutOffOutcome {
    /// Holds what is needed to undo it.
    Done {
        previous_status: String,
        previous_until: Option<String>,
    },
    /// The issue is not in a state for this any more. Nothing was written.
    Changed { status: String },
}

/// The state an issue was shown in. A change only goes ahead while this still holds, so that
/// an old list never undoes what somebody else did since.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SeenAs {
    pub status: String,
    /// It was shown because it waits for an answer.
    pub is_question: bool,
    /// Its last change, where any change makes a difference.
    pub updated_at: Option<String>,
}

impl SeenAs {
    fn still_holds(&self, issue: &Value) -> bool {
        // The sources differ in how many decimals they write.
        let second = |time: &str| parse_ts_ms(time).map(|ms| (ms / 1000.0).floor());
        text(issue, "status") == self.status
            && (!self.is_question || is_waiting(issue))
            && self.updated_at.as_deref().is_none_or(|at| {
                second(at).is_some() && second(at) == second(text(issue, "updated_at"))
            })
    }
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum MoveOutcome {
    /// Holds whose it was, for an undo.
    Done { previous_assignee: Option<String> },
    /// Somebody else changed it first. Nothing was written.
    Changed { status: String },
}

/// The last reply per issue and project, together with the number of comments it was read at.
#[derive(Default)]
pub struct ReplyCache(Mutex<HashMap<String, KnownReplies>>);
type KnownReplies = HashMap<String, (i64, Option<Reply>)>;

fn text<'a>(issue: &'a Value, key: &str) -> &'a str {
    issue[key].as_str().unwrap_or("")
}

fn is_waiting(issue: &Value) -> bool {
    text(issue, "status") != "closed"
        && issue["labels"]
            .as_array()
            .is_some_and(|labels| labels.iter().any(|label| label == "human"))
}

fn check_id(id: &str) -> Result<(), String> {
    if is_valid_issue_id(id) {
        Ok(())
    } else {
        Err(format!("invalid issue_id '{id}'"))
    }
}

pub async fn load_replies(
    source: &BeadsDataSource,
    known: &mut KnownReplies,
) -> Result<Replies, String> {
    let snapshot = source.snapshot().await?;
    let (candidates, unchecked) = reply_candidates(&snapshot, MAX_REPLY_ISSUES);
    let to_read: Vec<&str> = candidates
        .iter()
        .filter(|(id, count)| count.is_none() || known.get(id).map(|(count, _)| *count) != *count)
        .map(|(id, _)| id.as_str())
        .collect();
    let mut read: KnownReplies = HashMap::new();
    for batch in to_read.chunks(REPLY_BATCH) {
        let mut args = vec!["show"];
        args.extend(batch);
        args.extend(["--include-comments", "--json"]);
        let issues: Vec<Value> = serde_json::from_str(&source.run_cli(&args).await?)
            .map_err(|error| format!("Invalid bd JSON: {error}"))?;
        for issue in issues {
            let comments = issue["comments"].as_array().map_or(&[][..], Vec::as_slice);
            let reply = latest_reply(comments, source.actor());
            read.insert(
                text(&issue, "id").to_owned(),
                (comments.len() as i64, reply),
            );
        }
    }
    // Issues that are closed or gone need no room any more.
    known.retain(|id, _| candidates.iter().any(|(candidate, _)| candidate == id));
    known.extend(read);

    let items = candidates
        .iter()
        .filter_map(|(id, _)| {
            let (_, reply) = known.get(id)?;
            let reply = reply.clone()?;
            let task = &snapshot.get(id)?.task;
            Some(ReplyItem {
                id: id.clone(),
                title: clean_item_title(&task.title),
                issue_type: task.task_type.clone(),
                status: task.status.clone(),
                priority: task.priority,
                author: reply.author,
                text: reply.text,
                at: reply.at,
                your_text: reply.your_text,
            })
        })
        .collect();
    Ok(Replies {
        items,
        unchecked: unchecked as u32,
    })
}

/// `comment_added`: an earlier try already saved this answer as a comment.
pub async fn answer(
    source: &BeadsDataSource,
    id: &str,
    answer: &str,
    then: AnswerThen,
    comment_added: bool,
) -> Result<AnswerOutcome, String> {
    if answer.trim().is_empty() {
        return Err("The answer is empty".into());
    }
    let issue = source.get_issue(id).await?;
    if !is_waiting(&issue) {
        return Ok(AnswerOutcome::NotWaiting {
            status: text(&issue, "status").to_owned(),
        });
    }
    if then == AnswerThen::HandBack {
        if !comment_added {
            comment_once(source, id, answer).await?;
        }
        return Ok(match hand_back(source, id, &issue).await {
            Ok(()) => AnswerOutcome::Done,
            Err(error) => AnswerOutcome::CommentOnly { error },
        });
    }

    let closed = if comment_added {
        write_issue(source, &["close", id, "--reason=Responded"]).await
    } else {
        let args = human_respond_args(id, answer);
        source.run_cli(&args.each_ref().map(String::as_str)).await
    };
    let Err(error) = closed else {
        return Ok(AnswerOutcome::Done);
    };
    if comment_added {
        return Ok(AnswerOutcome::CommentOnly { error });
    }
    // bd writes the comment first and closes then. See how far it got.
    let Ok(now) = source.get_issue(id).await else {
        return Err(error);
    };
    let response = format!("Response: {answer}");
    if count_comments(&now, &response) <= count_comments(&issue, &response) {
        Err(error)
    } else if text(&now, "status") == "closed" {
        Ok(AnswerOutcome::Done)
    } else {
        Ok(AnswerOutcome::CommentOnly { error })
    }
}

fn count_comments(issue: &Value, wanted: &str) -> usize {
    issue["comments"].as_array().map_or(0, |comments| {
        comments
            .iter()
            .filter(|comment| text(comment, "text").trim_end() == wanted.trim_end())
            .count()
    })
}

/// Adds a comment. When bd reports a failure, such as a timeout, the comment can be there all
/// the same. That counts as success, because trying again would write it twice.
pub async fn comment_once(source: &BeadsDataSource, id: &str, body: &str) -> Result<(), String> {
    if body.trim().is_empty() {
        return Err("The comment is empty".into());
    }
    let before = source.get_issue(id).await?;
    let Err(error) = write_issue(source, &["comment", id, "--", body]).await else {
        return Ok(());
    };
    match source.get_issue(id).await {
        Ok(now) if count_comments(&now, body) > count_comments(&before, body) => Ok(()),
        _ => Err(error),
    }
}

/// `bd human dismiss` closes any issue, also one that somebody answered in the meantime.
pub async fn close_unanswered(source: &BeadsDataSource, id: &str) -> Result<MoveOutcome, String> {
    let issue = source.get_issue(id).await?;
    if !is_waiting(&issue) {
        return Ok(changed(&issue));
    }
    source.run_cli(&["human", "dismiss", id]).await?;
    confirm(source, id, "closed").await?;
    Ok(MoveOutcome::Done {
        previous_assignee: assignee(&issue),
    })
}

fn assignee(issue: &Value) -> Option<String> {
    Some(text(issue, "assignee").to_owned()).filter(|name| !name.is_empty())
}

fn changed(issue: &Value) -> MoveOutcome {
    MoveOutcome::Changed {
        status: text(issue, "status").to_owned(),
    }
}

async fn confirm(source: &BeadsDataSource, id: &str, status: &str) -> Result<(), String> {
    let now = source.get_issue(id).await?;
    match text(&now, "status") {
        now if now == status => Ok(()),
        now => Err(format!(
            "bd accepted the change, but {id} is {now} instead of {status}"
        )),
    }
}

/// Changes the status of an issue that is still as it was shown. `assignee` also changes whose
/// it is: "" for nobody. bd keeps an issue from everybody else as long as it has a name on it.
pub async fn move_issue(
    source: &BeadsDataSource,
    id: &str,
    seen: &SeenAs,
    to: &str,
    new_assignee: Option<&str>,
) -> Result<MoveOutcome, String> {
    if !matches!(to, "open" | "in_progress" | "blocked" | "hooked" | "closed") {
        return Err(format!("An issue cannot be moved to '{to}' from here"));
    }
    let issue = source.get_issue(id).await?;
    if !seen.still_holds(&issue) {
        return Ok(changed(&issue));
    }
    match new_assignee {
        Some(name) => {
            // In one command, so that never only half of it happens. Without --force, bd leaves
            // work in progress to its holder. That it was given up is what the person says here.
            let status = format!("--status={to}");
            let name = format!("--assignee={name}");
            write_issue(source, &["update", id, &status, &name, "--force"]).await?;
            confirm(source, id, to).await?;
        }
        None => {
            set_issue_status(source, id, to, false).await?;
        }
    }
    Ok(MoveOutcome::Done {
        previous_assignee: assignee(&issue),
    })
}

async fn hand_back(source: &BeadsDataSource, id: &str, issue: &Value) -> Result<(), String> {
    // A question that was put off until a past date is still out of the list of ready work.
    if text(issue, "status") == "deferred" {
        set_issue_status(source, id, "open", false).await?;
    }
    write_issue(source, &["update", id, "--remove-label=human"]).await?;
    let now = source.get_issue(id).await?;
    if is_waiting(&now) {
        return Err(format!(
            "bd accepted the change, but {id} still waits for an answer"
        ));
    }
    Ok(())
}

/// `until` is a day in local time. bd would also defer a closed issue, and open it with that.
pub async fn put_off(
    source: &BeadsDataSource,
    id: &str,
    until: &str,
    today: NaiveDate,
    seen: &SeenAs,
) -> Result<PutOffOutcome, String> {
    let day = NaiveDate::parse_from_str(until, "%Y-%m-%d")
        .map_err(|_| format!("'{until}' is not a date"))?;
    if day <= today {
        return Err("Choose a day after today".into());
    }
    let issue = source.get_issue(id).await?;
    let previous_status = text(&issue, "status").to_owned();
    if previous_status == "closed" || !seen.still_holds(&issue) {
        return Ok(PutOffOutcome::Changed {
            status: previous_status,
        });
    }
    let until = format!("--until={}", day.format("%Y-%m-%d"));
    source.run_cli(&["defer", id, &until]).await?;
    let now = source.get_issue(id).await?;
    if text(&now, "status") != "deferred" {
        return Err(format!("bd accepted the change, but {id} was not put off"));
    }
    Ok(PutOffOutcome::Done {
        previous_status,
        previous_until: issue["defer_until"]
            .as_str()
            .filter(|date| !date.is_empty())
            .map(str::to_owned),
    })
}

/// Ends a deferral. `status` and `until` are what it had before, for an exact undo.
pub async fn bring_back(
    source: &BeadsDataSource,
    id: &str,
    status: &str,
    until: Option<&str>,
) -> Result<PutOffOutcome, String> {
    if !matches!(
        status,
        "open" | "in_progress" | "blocked" | "hooked" | "deferred"
    ) {
        return Err(format!("An issue cannot be brought back as '{status}'"));
    }
    let issue = source.get_issue(id).await?;
    let current = text(&issue, "status").to_owned();
    if current != "deferred" {
        return Ok(PutOffOutcome::Changed { status: current });
    }
    let status_flag = format!("--status={status}");
    let defer_flag = format!("--defer={}", until.unwrap_or(""));
    source
        .run_cli(&["update", id, &status_flag, &defer_flag])
        .await?;
    let now = source.get_issue(id).await?;
    if text(&now, "status") != status {
        return Err(format!(
            "bd accepted the change, but {id} is {} instead of {status}",
            text(&now, "status")
        ));
    }
    Ok(PutOffOutcome::Done {
        previous_status: current,
        previous_until: issue["defer_until"].as_str().map(str::to_owned),
    })
}

fn not_connected(project_path: &str) -> String {
    format!("Project not connected — call connect_project first for '{project_path}'")
}

/// `None` for a project without Beads.
async fn source_of(
    project_path: &str,
    registry: &ProjectRegistry,
) -> Result<Option<BeadsDataSource>, String> {
    match registry.get(project_path).await {
        Ok(source) => Ok(Some(source)),
        Err(_) if registry.is_open_without_beads(project_path).await => Ok(None),
        Err(_) => Err(not_connected(project_path)),
    }
}

async fn writable(
    project_path: &str,
    issue_id: &str,
    registry: &ProjectRegistry,
) -> Result<BeadsDataSource, String> {
    check_id(issue_id)?;
    registry
        .get(project_path)
        .await
        .map_err(|_| not_connected(project_path))
}

#[tauri::command]
#[specta::specta]
pub async fn get_needs_you(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<NeedsYou, String> {
    let Some(source) = source_of(&project_path, &registry).await? else {
        return Ok(NeedsYou {
            items: Vec::new(),
            put_off: Vec::new(),
            waiting_total: 0,
            revision: 0,
        });
    };
    let snapshot = source.snapshot().await?;
    Ok(needs_you(&snapshot, Utc::now().timestamp_millis() as f64))
}

#[tauri::command]
#[specta::specta]
pub async fn list_waiting_work(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<WaitingItem>, String> {
    match source_of(&project_path, &registry).await? {
        Some(source) => Ok(waiting_work(&*source.snapshot().await?)),
        None => Ok(Vec::new()),
    }
}

/// Comments by others after your own last one, on open issues.
#[tauri::command]
#[specta::specta]
pub async fn list_replies(
    project_path: String,
    registry: State<'_, Arc<ProjectRegistry>>,
    cache: State<'_, ReplyCache>,
) -> Result<Replies, String> {
    let Some(source) = source_of(&project_path, &registry).await? else {
        return Ok(Replies {
            items: Vec::new(),
            unchecked: 0,
        });
    };
    let mut known = {
        let cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
        cache.get(&project_path).cloned().unwrap_or_default()
    };
    let replies = load_replies(&source, &mut known).await?;
    let mut cache = cache.0.lock().unwrap_or_else(|e| e.into_inner());
    cache.insert(project_path, known);
    Ok(replies)
}

#[tauri::command]
#[specta::specta]
pub async fn answer_question(
    project_path: String,
    issue_id: String,
    text: String,
    then: AnswerThen,
    comment_added: bool,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<AnswerOutcome, String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    answer(&source, &issue_id, &text, then, comment_added).await
}

#[tauri::command]
#[specta::specta]
pub async fn put_off_issue(
    project_path: String,
    issue_id: String,
    until: String,
    seen: SeenAs,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<PutOffOutcome, String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    let today = Local::now().date_naive();
    put_off(&source, &issue_id, &until, today, &seen).await
}

#[tauri::command]
#[specta::specta]
pub async fn close_question(
    project_path: String,
    issue_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<MoveOutcome, String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    close_unanswered(&source, &issue_id).await
}

#[tauri::command]
#[specta::specta]
pub async fn move_seen_issue(
    project_path: String,
    issue_id: String,
    seen: SeenAs,
    to: String,
    assignee: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<MoveOutcome, String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    move_issue(&source, &issue_id, &seen, &to, assignee.as_deref()).await
}

#[tauri::command]
#[specta::specta]
pub async fn send_comment(
    project_path: String,
    issue_id: String,
    text: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<(), String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    comment_once(&source, &issue_id, &text).await
}

#[tauri::command]
#[specta::specta]
pub async fn bring_back_issue(
    project_path: String,
    issue_id: String,
    status: String,
    until: Option<String>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<PutOffOutcome, String> {
    let source = writable(&project_path, &issue_id, &registry).await?;
    bring_back(&source, &issue_id, &status, until.as_deref()).await
}

// The stand-in for bd is a shell script.
#[cfg(all(test, unix))]
#[path = "needs_you_tests.rs"]
mod tests;
