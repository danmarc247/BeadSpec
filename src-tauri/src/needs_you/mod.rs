//! What in a Beads project waits for a person, and what only waits for other work.
//!
//! Everything here is worked out from the shared `IssueSnapshot`; nothing is read again.

pub mod reminders;

use crate::bd::snapshot::{IssueRow, IssueSnapshot};
use crate::commands::issue_fields::is_overdue;
use crate::progress::states::{is_question, CauseKind, ItemState, Items, Role};
use crate::progress::{clean_item_title, parse_ts_ms, ItemRef, MS_PER_MINUTE, QUIET_MINUTES};
use reminders::Times;
use serde_json::Value;
use std::cmp::Reverse;
use std::collections::HashMap;

/// How many names a row lists. The rest is only counted.
const MAX_NAMES: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum NeedKind {
    /// Carries the `human` label.
    Question,
    /// Started, and unchanged for a week.
    Quiet,
    /// Marked as blocked, but nothing says by what.
    Blocked,
    /// Issues that wait for each other.
    Circle,
    /// Everything inside is done, the group itself is still open.
    Finished,
    /// Was put off until a date that has passed.
    Due,
    /// Its due date has passed.
    Overdue,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NeedsYouItem {
    pub kind: NeedKind,
    pub id: String,
    pub title: String,
    pub issue_type: String,
    pub status: String,
    pub assignee: Option<String>,
    pub priority: i32,
    pub due_at: Option<String>,
    /// When it last changed. For some kinds: when the last part was closed, or the date that
    /// has passed.
    pub since: String,
    /// How many other open issues cannot go on before this one.
    pub holds: u32,
    /// The full question. Only for questions; the rest is read when it is opened.
    pub text: Option<String>,
    /// Why somebody paused it, from its notes.
    pub reason: Option<String>,
    pub circle: Vec<ItemRef>,
    pub finished_children: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PutOffItem {
    pub id: String,
    pub title: String,
    pub until: Option<String>,
    pub is_question: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NeedsYou {
    pub items: Vec<NeedsYouItem>,
    pub put_off: Vec<PutOffItem>,
    pub waiting_total: u32,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct WaitingItem {
    pub id: String,
    pub title: String,
    pub priority: i32,
    pub waits_for: Vec<ItemRef>,
    pub waits_for_total: u32,
    /// The issue behind it all that a person has to act on, if there is one.
    pub needs_you: Option<String>,
}

pub(crate) fn item_ref(row: &IssueRow) -> ItemRef {
    ItemRef {
        id: row.task.id.clone(),
        title: clean_item_title(&row.task.title),
    }
}

fn is_open(row: &IssueRow) -> bool {
    row.task.status != "closed"
}

/// The open records that have to be finished before this one, its own or those of its groups.
pub(crate) fn open_blockers(items: &Items<'_>, i: usize) -> Vec<usize> {
    let mut found: Vec<usize> = items
        .with_groups(i)
        .take_while(|&at| at == i || is_open(items.rows[at]))
        .flat_map(|at| items.blockers[at].iter().copied())
        .collect();
    found.sort_unstable();
    found.dedup();
    found
}

/// Since when an issue that was put off can go on. `reminders` has those that bd has opened.
fn due_since<'a>(items: &Items<'a>, i: usize, reminders: &'a Times) -> Option<&'a str> {
    let row = items.rows[i];
    match row.task.status.as_str() {
        "deferred" if !items.put_off[i] => row.defer_until.as_deref(),
        "open" => reminders.get(&row.task.id).map(String::as_str),
        _ => None,
    }
}

fn overdue_since(row: &IssueRow, now_ms: f64) -> Option<&str> {
    let due_at = row.task.due_at.as_deref()?;
    is_overdue(due_at, now_ms).then_some(due_at)
}

/// Whether an item only waits for other work, so that no person has to do anything about it.
fn only_waits(items: &Items<'_>, i: usize, reminders: &Times, now_ms: f64) -> bool {
    let row = items.rows[i];
    match items.roles[i] {
        Role::Item(ItemState::Waiting | ItemState::Stuck) => {
            !is_question(row)
                && due_since(items, i, reminders).is_none()
                && overdue_since(row, now_ms).is_none()
                && !items.in_circle(i)
                && !open_blockers(items, i).is_empty()
        }
        _ => false,
    }
}

/// For each record: how many open ones wait for it. Counts like the Progress view, and at
/// least those that name it directly, also while somebody works on it.
fn count_held(items: &Items<'_>) -> Vec<u32> {
    let count = items.rows.len();
    let (mut through, mut direct) = (vec![0u32; count], vec![0u32; count]);
    for i in 0..count {
        for &blocker in &items.blockers[i] {
            direct[blocker] += 1;
        }
        if items.roles[i] != Role::Item(ItemState::Stuck) || items.in_circle(i) {
            continue;
        }
        if let Some((cause, _)) = items.cause(i).filter(|(cause, _)| *cause != i) {
            through[cause] += 1;
        }
    }
    (0..count)
        .map(|i| {
            if items.in_circle(i) {
                through[i]
            } else {
                through[i].max(direct[i])
            }
        })
        .collect()
}

#[derive(Clone, Default)]
struct Children<'a> {
    done: u32,
    open: bool,
    last_closed: Option<&'a str>,
}

fn count_children<'a>(items: &Items<'a>) -> Vec<Children<'a>> {
    let mut children = vec![Children::default(); items.rows.len()];
    for (i, row) in items.rows.iter().enumerate() {
        let Some(parent) = items.parents[i] else {
            continue;
        };
        let group = &mut children[parent];
        if row.is_deleted() || matches!(items.roles[i], Role::Dropped(_)) {
            continue;
        }
        if is_open(row) {
            group.open = true;
        } else if items.roles[i] != Role::System {
            group.done += 1;
            // Timestamps of one database have one format, so they sort as text.
            group.last_closed = group.last_closed.max(row.closed_at.as_deref());
        }
    }
    children
}

pub fn needs_you(snapshot: &IssueSnapshot, reminders: &Times, now_ms: f64) -> NeedsYou {
    let items = Items::new(snapshot.rows().collect(), now_ms);
    let holds = count_held(&items);
    let children = count_children(&items);
    let mut circles: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in (0..items.rows.len()).filter(|&i| items.in_circle(i)) {
        if let Some((first, _)) = items.cause(i) {
            circles.entry(first).or_default().push(i);
        }
    }

    let mut found = Vec::new();
    let mut put_off = Vec::new();
    let mut waiting_total = 0;
    for (i, row) in items.rows.iter().enumerate() {
        if !is_open(row) || items.roles[i] == Role::System {
            continue;
        }
        waiting_total += u32::from(only_waits(&items, i, reminders, now_ms));
        if items.put_off[i] {
            put_off.push(PutOffItem {
                id: row.task.id.clone(),
                title: clean_item_title(&row.task.title),
                until: row.defer_until.clone(),
                is_question: is_question(row),
            });
            continue;
        }
        let due = due_since(&items, i, reminders);
        let overdue = overdue_since(row, now_ms);
        let in_put_off_group = items
            .with_groups(i)
            .skip(1)
            .take_while(|&group| is_open(items.rows[group]))
            .any(|group| items.put_off[group]);
        let is_quiet = || {
            let since = now_ms - f64::from(QUIET_MINUTES) * MS_PER_MINUTE;
            items.roles[i] == Role::Item(ItemState::Active)
                && parse_ts_ms(&row.task.updated_at).is_some_and(|updated| updated <= since)
        };
        let kind = if is_question(row) {
            NeedKind::Question
        } else if due.is_some() {
            NeedKind::Due
        } else if in_put_off_group {
            continue;
        } else if circles.contains_key(&i) {
            NeedKind::Circle
        } else if items.in_circle(i) {
            continue;
        } else if children[i].done > 0 && !children[i].open {
            NeedKind::Finished
        } else if row.task.status == "blocked" && open_blockers(&items, i).is_empty() {
            NeedKind::Blocked
        } else if overdue.is_some() {
            NeedKind::Overdue
        } else if is_quiet() {
            NeedKind::Quiet
        } else {
            continue;
        };
        let since = match kind {
            NeedKind::Finished => children[i].last_closed.unwrap_or(&row.task.updated_at),
            NeedKind::Due => due.unwrap_or(&row.task.updated_at),
            NeedKind::Overdue => overdue.unwrap_or(&row.task.updated_at),
            _ => &row.task.updated_at,
        };
        found.push(NeedsYouItem {
            kind,
            id: row.task.id.clone(),
            title: clean_item_title(&row.task.title),
            issue_type: row.task.task_type.clone(),
            status: row.task.status.clone(),
            assignee: row.task.assignee.clone().filter(|name| !name.is_empty()),
            priority: row.task.priority,
            due_at: row.task.due_at.clone(),
            since: since.to_owned(),
            holds: holds[i],
            text: row.question.clone(),
            reason: row.paused_note.clone(),
            circle: circles
                .get(&i)
                .filter(|_| kind == NeedKind::Circle)
                .into_iter()
                .flatten()
                .map(|&at| item_ref(items.rows[at]))
                .collect(),
            finished_children: if kind == NeedKind::Finished {
                children[i].done
            } else {
                0
            },
        });
    }
    // Next to come back first, then those without a date.
    put_off.sort_by(|a, b| {
        (a.until.is_none(), &a.until, &a.id).cmp(&(b.until.is_none(), &b.until, &b.id))
    });
    NeedsYou {
        items: found,
        put_off,
        waiting_total,
        revision: snapshot.revision(),
    }
}

/// Everything behind `waiting_total`, in the order of the issue list.
pub fn waiting_work(snapshot: &IssueSnapshot, reminders: &Times, now_ms: f64) -> Vec<WaitingItem> {
    let items = Items::new(snapshot.rows().collect(), now_ms);
    (0..items.rows.len())
        .filter(|&i| only_waits(&items, i, reminders, now_ms))
        .map(|i| {
            let blockers = open_blockers(&items, i);
            let row = items.rows[i];
            WaitingItem {
                id: row.task.id.clone(),
                title: clean_item_title(&row.task.title),
                priority: row.task.priority,
                waits_for_total: blockers.len() as u32,
                waits_for: blockers
                    .iter()
                    .take(MAX_NAMES)
                    .map(|&at| item_ref(items.rows[at]))
                    .collect(),
                needs_you: items
                    .cause(i)
                    .filter(|&(cause, kind)| cause != i && kind != CauseKind::Postponed)
                    .map(|(cause, _)| items.rows[cause].task.id.clone()),
            }
        })
        .collect()
}

/// What somebody else wrote after your last comment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub author: String,
    pub text: String,
    pub at: String,
    pub your_text: String,
}

/// `None` unless you wrote something and the last word is not yours. Beads knows people only
/// by the name a comment was written under, so an agent that uses your name counts as you.
pub fn latest_reply(comments: &[Value], you: &str) -> Option<Reply> {
    let text = |comment: &Value, key: &str| comment[key].as_str().unwrap_or("").to_owned();
    let last = comments.last()?;
    if last["author"] == you {
        return None;
    }
    let yours = comments.iter().rev().find(|c| c["author"] == you)?;
    Some(Reply {
        author: text(last, "author"),
        text: text(last, "text"),
        at: text(last, "created_at"),
        your_text: text(yours, "text"),
    })
}

/// The open issues whose comments can hold a reply, with their number of comments, the most
/// recently changed first; and how many more there are than `limit`.
pub fn reply_candidates(
    snapshot: &IssueSnapshot,
    limit: usize,
) -> (Vec<(String, Option<i64>)>, usize) {
    let mut rows: Vec<&IssueRow> = snapshot
        .rows()
        .filter(|row| is_open(row) && !row.is_deleted() && !row.task.is_system)
        // Unknown after a comment that came in through the journal.
        .filter(|row| row.comment_count().is_none_or(|count| count >= 2))
        .collect();
    rows.sort_by_key(|row| Reverse(&row.task.updated_at));
    let unchecked = rows.len().saturating_sub(limit);
    let ids = rows
        .into_iter()
        .take(limit)
        .map(|row| (row.task.id.clone(), row.comment_count()))
        .collect();
    (ids, unchecked)
}

#[cfg(test)]
mod tests;
