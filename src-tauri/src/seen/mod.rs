//! What the user has looked at, so that the app can mark what changed since then.
//!
//! For every issue and plan, a few short marks are kept of how it was when the user last
//! looked: its status, its number of comments and a hash of its texts. The difference to the
//! marks of today is what is new. Changes made with this app are taken over into the marks.
//!
//! The marks belong to the Beads workspace, so all worktrees of a repository share them. They
//! are kept in the data folder of the app and nothing of them is written to the project.

pub mod plans;
mod store;

use crate::bd::own_writes::OwnWrite;
use crate::bd::snapshot::{IssueRow, IssueSnapshot};
use crate::progress::states::{ItemState, Items, Role};
use crate::progress::{clean_item_title, parse_ts_ms, ItemRef, MS_PER_MINUTE};
use plans::PlanState;
use std::collections::{BTreeMap, BTreeSet, HashMap};
pub use store::Seen;
use store::{Memory, Visit};

/// Issues with marks in one workspace. The ones that changed last are kept.
const MAX_ISSUES: usize = 20_000;
/// Plans with marks in one workspace.
const MAX_PLANS: usize = 5_000;
/// Texts of a plan that count as read. Worktrees can each have their own version of it.
const MAX_TEXTS: usize = 4;
/// Without a sign of the user for this long, the next one begins a new visit.
const VISIT_GAP_MINUTES: f64 = 30.0;
/// Own changes that are kept for the numbers of a visit.
const MAX_OWN: usize = 5_000;
/// Items listed in each group of a visit. The rest is only counted.
const MAX_LISTED: usize = 50;
/// The clocks of the app and of a remote computer may differ by this much.
const CLOCK_DRIFT_MS: f64 = 60_000.0;

/// An issue when the user last looked at it: status, hash of its texts, number of comments.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
struct Mark(String, u64, i64);

impl Mark {
    fn of(row: &IssueRow) -> Self {
        Self(
            row.task.status.clone(),
            row.text_mark(),
            row.comments_so_far(),
        )
    }
}

#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
struct PlanMark {
    texts: Vec<u64>,
    done: u32,
    closed: bool,
}

/// What is new about an issue.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct UnseenIssue {
    pub id: String,
    /// The user has never looked at it. Then nothing else is set.
    pub is_new: bool,
    /// The status it had before, if that changed.
    pub status_before: Option<String>,
    pub text: bool,
    pub comments: u32,
}

/// What is new about a plan.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct UnseenPlan {
    pub slug: String,
    pub is_new: bool,
    pub closed: bool,
    pub text: bool,
    /// More tasks are ticked. Zero for a plan whose tasks are issues, which have marks of their own.
    pub tasks_done: u32,
}

#[derive(
    Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct VisitGroup {
    pub total: u32,
    pub items: Vec<ItemRef>,
}

/// What happened between the last visit and now. Counts the same items as the Progress view.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SinceVisit {
    /// When the user was last here, in milliseconds.
    pub since_ms: f64,
    pub finished: VisitGroup,
    pub started: VisitGroup,
    pub added: VisitGroup,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct UnseenIssues {
    pub issues: Vec<UnseenIssue>,
    /// `None` during the first visit.
    pub visit: Option<SinceVisit>,
}

/// What the app did to an issue during this visit, so that it is not counted as news.
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
struct OwnChange {
    created: bool,
    status: Option<String>,
}

/// Whether an issue can have news. Records that Beads keeps for itself never do.
fn is_watched(row: &IssueRow) -> bool {
    !row.task.is_system && !row.is_deleted()
}

fn created_ms(row: &IssueRow) -> f64 {
    parse_ts_ms(&row.task.created_at).unwrap_or(0.0)
}

impl Memory {
    /// The marks of the issues. The first time, everything there is counts as seen.
    fn issue_marks(
        &mut self,
        snapshot: &IssueSnapshot,
        now_ms: f64,
    ) -> &mut BTreeMap<String, Mark> {
        if self.issues.is_none() {
            self.see_all_issues(snapshot, now_ms);
        }
        self.issues.get_or_insert_default()
    }

    fn see_all_issues(&mut self, snapshot: &IssueSnapshot, now_ms: f64) {
        let mut rows: Vec<&IssueRow> = snapshot.rows().filter(|row| is_watched(row)).collect();
        self.trimmed = rows.len() > MAX_ISSUES;
        if self.trimmed {
            rows.sort_by(|a, b| b.task.updated_at.cmp(&a.task.updated_at));
            rows.truncate(MAX_ISSUES);
        }
        self.since_ms = now_ms;
        self.issues = Some(
            rows.into_iter()
                .map(|row| (row.task.id.clone(), Mark::of(row)))
                .collect(),
        );
    }

    /// Takes over what the app itself wrote. Other people's changes to the same issue stay news.
    fn take_over(&mut self, own: &[OwnWrite], snapshot: &IssueSnapshot, visit: &mut Visit) {
        let marks = self.issues.get_or_insert_default();
        for write in own {
            for id in &write.ids {
                let Some(row) = snapshot.get(id) else {
                    continue;
                };
                let aspects = write.aspects;
                if aspects.created {
                    if created_ms(row) + CLOCK_DRIFT_MS < write.started_ms {
                        continue; // An older issue that the answer of bd only mentions.
                    }
                    marks.insert(id.clone(), Mark::of(row));
                } else if let Some(mark) = marks.get_mut(id) {
                    if aspects.status {
                        mark.0.clone_from(&row.task.status);
                    }
                    if aspects.text {
                        mark.1 = row.text_mark();
                    }
                    if aspects.comment {
                        mark.2 += 1;
                    }
                } else {
                    // The user cannot have changed an issue without seeing it.
                    marks.insert(id.clone(), Mark::of(row));
                }
                if aspects.created || aspects.status {
                    let change = visit.own.entry(id.clone()).or_default();
                    change.created |= aspects.created;
                    if aspects.status {
                        change.status = Some(row.task.status.clone());
                    }
                }
            }
        }
        while visit.own.len() > MAX_OWN {
            visit.own.pop_first();
        }
    }

    /// `pending`: own changes that may be in the list already, and are taken over next time.
    fn unseen_issues(
        &mut self,
        snapshot: &IssueSnapshot,
        pending: &[OwnWrite],
    ) -> Vec<UnseenIssue> {
        let (trimmed, since_ms) = (self.trimmed, self.since_ms);
        let marks = self.issues.get_or_insert_default();
        let creating = pending.iter().any(|write| write.aspects.created);
        let mut found = Vec::new();
        for row in snapshot.rows().filter(|row| is_watched(row)) {
            let id = &row.task.id;
            let Some(mark) = marks.get_mut(id) else {
                let is_new = !trimmed || created_ms(row) > since_ms;
                let is_own = creating
                    && pending.iter().any(|write| {
                        write.aspects.created
                            && (write.ids.contains(id) || write.ids.is_empty())
                            && created_ms(row) + CLOCK_DRIFT_MS >= write.started_ms
                    });
                if is_new && !is_own {
                    found.push(UnseenIssue {
                        id: id.clone(),
                        is_new: true,
                        status_before: None,
                        text: false,
                        comments: 0,
                    });
                }
                continue;
            };
            let comments = row.comments_so_far();
            // Comments can be deleted. Without this, the next new one would not be noticed.
            mark.2 = mark.2.min(comments);
            let mut news = UnseenIssue {
                id: id.clone(),
                is_new: false,
                status_before: (mark.0 != row.task.status).then(|| mark.0.clone()),
                text: mark.1 != row.text_mark(),
                comments: u32::try_from(comments - mark.2).unwrap_or(0),
            };
            for write in pending.iter().filter(|write| write.ids.contains(id)) {
                if write.aspects.status {
                    news.status_before = None;
                }
                news.text &= !write.aspects.text;
                if write.aspects.comment {
                    news.comments = news.comments.saturating_sub(1);
                }
            }
            if news.status_before.is_some() || news.text || news.comments > 0 {
                found.push(news);
            }
        }
        found
    }

    fn see_issues(&mut self, ids: &[String], snapshot: &IssueSnapshot) {
        let marks = self.issues.get_or_insert_default();
        for row in ids.iter().filter_map(|id| snapshot.get(id)) {
            marks.insert(row.task.id.clone(), Mark::of(row));
        }
        if marks.len() > MAX_ISSUES {
            // Room for the new ones: first what no longer exists, then what changed longest ago.
            marks.retain(|id, _| snapshot.get(id).is_some());
            let mut by_age: Vec<(String, String)> = marks
                .keys()
                .filter_map(|id| Some((snapshot.get(id)?.task.updated_at.clone(), id.clone())))
                .collect();
            by_age.sort();
            let surplus = marks.len().saturating_sub(MAX_ISSUES);
            for (_, id) in by_age.into_iter().take(surplus) {
                marks.remove(&id);
                self.trimmed = true;
            }
        }
    }

    fn unseen_plans(&mut self, plans: &BTreeMap<String, PlanState>) -> Vec<UnseenPlan> {
        let Some(marks) = &self.plans else {
            self.see_plans(plans.iter());
            return Vec::new();
        };
        let news = plans.iter().filter_map(|(slug, plan)| {
            let Some(mark) = marks.get(slug) else {
                return Some(UnseenPlan {
                    slug: slug.clone(),
                    is_new: true,
                    closed: false,
                    text: false,
                    tasks_done: 0,
                });
            };
            let closed = plan.closed && !mark.closed;
            let news = UnseenPlan {
                slug: slug.clone(),
                is_new: false,
                closed,
                text: plan.text.is_some_and(|text| !mark.texts.contains(&text)),
                tasks_done: plan.done.unwrap_or(0).saturating_sub(mark.done),
            };
            (closed || news.text || news.tasks_done > 0).then_some(news)
        });
        news.collect()
    }

    fn see_plans<'a>(&mut self, plans: impl Iterator<Item = (&'a String, &'a PlanState)>) {
        let marks = self.plans.get_or_insert_default();
        for (slug, plan) in plans {
            let mark = marks.entry(slug.clone()).or_default();
            if let Some(text) = plan.text {
                mark.texts.retain(|known| *known != text);
                mark.texts.push(text);
                let surplus = mark.texts.len().saturating_sub(MAX_TEXTS);
                mark.texts.drain(..surplus);
            }
            mark.done = plan.done.unwrap_or(mark.done);
            mark.closed |= plan.closed;
        }
        while marks.len() > MAX_PLANS {
            marks.pop_first();
        }
    }
}

impl Visit {
    /// A sign of the user. True when it begins a new visit.
    fn sign(&mut self, now_ms: f64) -> bool {
        let is_new =
            self.last_ms > 0.0 && now_ms - self.last_ms > VISIT_GAP_MINUTES * MS_PER_MINUTE;
        if is_new {
            self.since_ms = Some(self.last_ms);
            self.own.clear();
        }
        self.last_ms = self.last_ms.max(now_ms);
        is_new
    }

    fn happened(&self, snapshot: &IssueSnapshot, now_ms: f64) -> Option<SinceVisit> {
        let since_ms = self.since_ms?;
        let is_after = |at: &Option<String>| {
            at.as_deref()
                .and_then(parse_ts_ms)
                .is_some_and(|at| at > since_ms)
        };
        let items = Items::new(snapshot.rows().collect(), now_ms);
        let mut happened = SinceVisit {
            since_ms,
            finished: VisitGroup::default(),
            started: VisitGroup::default(),
            added: VisitGroup::default(),
        };
        let mut newest: HashMap<&str, f64> = HashMap::new();
        for (row, role) in items.rows.iter().zip(&items.roles) {
            let Role::Item(state) = role else { continue };
            let own = self.own.get(&row.task.id);
            let is_own_status =
                own.is_some_and(|own| own.status.as_ref() == Some(&row.task.status));
            let (group, at) = match state {
                ItemState::Done if is_after(&row.closed_at) && !is_own_status => {
                    (&mut happened.finished, &row.closed_at)
                }
                ItemState::Active if is_after(&row.started_at) && !is_own_status => {
                    (&mut happened.started, &row.started_at)
                }
                // An issue is in one group only: what became of it says more than that it is new.
                ItemState::Done | ItemState::Active => continue,
                _ if created_ms(row) > since_ms && !own.is_some_and(|own| own.created) => {
                    (&mut happened.added, &None)
                }
                _ => continue,
            };
            let at = at.as_deref().and_then(parse_ts_ms);
            newest.insert(&row.task.id, at.unwrap_or_else(|| created_ms(row)));
            group.total += 1;
            group.items.push(ItemRef {
                id: row.task.id.clone(),
                title: clean_item_title(&row.task.title),
            });
        }
        for group in [
            &mut happened.finished,
            &mut happened.started,
            &mut happened.added,
        ] {
            group
                .items
                .sort_by(|a, b| newest[b.id.as_str()].total_cmp(&newest[a.id.as_str()]));
            group.items.truncate(MAX_LISTED);
        }
        Some(happened)
    }
}

impl Seen {
    /// What is new in the list of issues, and what happened since the last visit. `own` are the
    /// writes of the app that `snapshot` is known to include.
    pub fn issues(
        &self,
        workspace: &str,
        snapshot: &IssueSnapshot,
        own: &[OwnWrite],
        pending: &[OwnWrite],
        now_ms: f64,
    ) -> UnseenIssues {
        self.update(workspace, |memory, visit| {
            memory.issue_marks(snapshot, now_ms);
            memory.take_over(own, snapshot, visit);
            UnseenIssues {
                issues: memory.unseen_issues(snapshot, pending),
                visit: visit.happened(snapshot, now_ms),
            }
        })
    }

    pub fn plans(&self, workspace: &str, plans: &BTreeMap<String, PlanState>) -> Vec<UnseenPlan> {
        self.update(workspace, |memory, _| memory.unseen_plans(plans))
    }

    /// The user looked at these issues.
    pub fn see_issues(
        &self,
        workspace: &str,
        ids: &[String],
        snapshot: &IssueSnapshot,
        now_ms: f64,
    ) {
        self.update(workspace, |memory, _| {
            memory.issue_marks(snapshot, now_ms);
            memory.see_issues(ids, snapshot);
        });
    }

    pub fn see_plans(
        &self,
        workspace: &str,
        slugs: &BTreeSet<String>,
        plans: &BTreeMap<String, PlanState>,
    ) {
        self.update(workspace, |memory, _| {
            memory.see_plans(plans.iter().filter(|(slug, _)| slugs.contains(*slug)));
        });
    }

    /// Marks everything as seen. `undo_see_all` takes that back.
    pub fn see_all(
        &self,
        workspace: &str,
        snapshot: Option<&IssueSnapshot>,
        plans: Option<&BTreeMap<String, PlanState>>,
        now_ms: f64,
    ) {
        self.keep_for_undo(workspace);
        self.update(workspace, |memory, _| {
            if let Some(snapshot) = snapshot {
                memory.see_all_issues(snapshot, now_ms);
            }
            if let Some(plans) = plans {
                memory.see_plans(plans.iter());
            }
        });
    }

    /// A sign of the user, such as a key or a moved mouse. True when a new visit began.
    pub fn sign_of_user(&self, workspace: &str, now_ms: f64) -> bool {
        self.update_visit(workspace, |visit| visit.sign(now_ms))
    }
}

#[cfg(test)]
mod tests;
