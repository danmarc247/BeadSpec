//! What was put off with BeadSpec on this computer, and until when.
//!
//! The date in the issue is not enough to list it again: at the first question for ready work
//! after that time, bd opens the issue and removes the date. It then looks like any other open
//! issue. The times are kept in a file, which all windows share and which outlasts a restart.
//! Nothing of this is written to the project, so other people only see the date.

use super::is_question;
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::issue_changes::{ChangeOutcome, ChangeResult, IssueChange, UndoOutcome};
use crate::progress::parse_ts_ms;
use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

const FILE: &str = "put-off.json";
/// More changes than can be undone.
const MAX_UNDO: usize = 5_000;

/// Issue IDs with the time from which they need a person again.
pub type Times = BTreeMap<String, String>;

#[derive(Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
struct Stored {
    projects: BTreeMap<String, Times>,
}

/// The time an issue had before a change, for undo.
struct Before {
    project: String,
    id: String,
    until: Option<String>,
}

pub struct Reminders {
    /// `None` when there is no folder for the data of the app: then nothing is remembered.
    file: Option<PathBuf>,
    changes: Mutex<Vec<Before>>,
}

impl Reminders {
    pub fn new(data_dir: Option<&Path>) -> Self {
        Self {
            file: data_dir.map(|folder| folder.join(FILE)),
            changes: Mutex::default(),
        }
    }

    /// What is stored before a change, for `after_change`. The change takes seconds, and `due`
    /// can forget an issue meanwhile, because it is closed already.
    pub fn times(&self, project: &str) -> Times {
        self.update(project, |times, _| times.clone())
    }

    /// Remembers what was put off, and forgets what the user decided about.
    pub fn after_change(
        &self,
        project: &str,
        change: &IssueChange,
        before: &Times,
        results: &[ChangeResult],
    ) {
        if !decides(change) {
            return;
        }
        self.update(project, |times, changes| {
            for ChangeResult { id, outcome } in results {
                let until = match outcome {
                    // A question comes back because it is one, until it is answered.
                    ChangeOutcome::Changed { after, .. }
                        if matches!(change, IssueChange::PutOff { .. })
                            && !after.labels.iter().any(|label| label == "human") =>
                    {
                        after.defer_until.clone()
                    }
                    ChangeOutcome::Changed { .. } | ChangeOutcome::Unchanged => None,
                    ChangeOutcome::Conflict { .. } | ChangeOutcome::Failed { .. } => continue,
                };
                set(times, id, until);
                if matches!(outcome, ChangeOutcome::Changed { .. }) {
                    changes.push(Before {
                        project: project.to_owned(),
                        id: id.clone(),
                        until: before.get(id).cloned(),
                    });
                }
            }
            let surplus = changes.len().saturating_sub(MAX_UNDO);
            changes.drain(..surplus);
        });
    }

    pub fn after_undo(&self, project: &str, change: &IssueChange, outcome: &UndoOutcome) {
        let UndoOutcome::Undone { now } = outcome else {
            return;
        };
        if !decides(change) {
            return;
        }
        self.update(project, |times, changes| {
            let last = changes
                .iter()
                .rposition(|before| before.project == project && before.id == now.id);
            let until = last.and_then(|at| changes.remove(at).until);
            set(times, &now.id, until);
        });
    }

    /// The open issues whose time has come. Forgets those that somebody has taken up, changed
    /// or closed since then.
    pub fn due(&self, project: &str, snapshot: &IssueSnapshot, now_ms: f64) -> Times {
        self.update(project, |times, _| {
            times.retain(|id, until| still_put_off(id, until, snapshot, now_ms));
            times
                .iter()
                .filter(|(_, until)| has_come(until, now_ms))
                .map(|(id, until)| (id.clone(), until.clone()))
                .collect()
        })
    }

    /// Reads the file first, because another BeadSpec may have written to it.
    fn update<T>(
        &self,
        project: &str,
        change: impl FnOnce(&mut Times, &mut Vec<Before>) -> T,
    ) -> T {
        let mut changes = self.changes.lock().unwrap_or_else(PoisonError::into_inner);
        let mut stored = self.load();
        let mut times = stored.projects.remove(project).unwrap_or_default();
        let before = times.clone();
        let result = change(&mut times, &mut changes);
        if times != before {
            if !times.is_empty() {
                stored.projects.insert(project.to_owned(), times);
            }
            if let Err(error) = self.save(&stored) {
                eprintln!("[warn] What was put off cannot be saved: {error}");
            }
        }
        result
    }

    fn load(&self) -> Stored {
        let Some(bytes) = self.file.as_ref().and_then(|file| std::fs::read(file).ok()) else {
            return Stored::default();
        };
        serde_json::from_slice(&bytes).unwrap_or_else(|error| {
            eprintln!("[warn] {FILE} cannot be read: {error}");
            Stored::default()
        })
    }

    fn save(&self, stored: &Stored) -> std::io::Result<()> {
        let Some(file) = &self.file else {
            return Ok(());
        };
        let folder = file.parent().unwrap_or(Path::new("."));
        std::fs::create_dir_all(folder)?;
        let mut new = tempfile::NamedTempFile::new_in(folder)?;
        new.write_all(&serde_json::to_vec_pretty(stored)?)?;
        new.persist(file).map_err(|error| error.error)?;
        Ok(())
    }
}

/// Whether a change settles what happens to an issue. A label or a priority does not.
fn decides(change: &IssueChange) -> bool {
    matches!(
        change,
        IssueChange::Status { .. }
            | IssueChange::Release
            | IssueChange::PutOff { .. }
            | IssueChange::Close { .. }
    )
}

fn set(times: &mut Times, id: &str, until: Option<String>) {
    match until {
        Some(until) => times.insert(id.to_owned(), until),
        None => times.remove(id),
    };
}

fn has_come(until: &str, now_ms: f64) -> bool {
    parse_ts_ms(until).is_none_or(|until| until <= now_ms)
}

fn still_put_off(id: &str, until: &mut String, snapshot: &IssueSnapshot, now_ms: f64) -> bool {
    // The list of issues can be older than the change, so nothing is concluded from it before.
    if !has_come(until, now_ms) {
        return true;
    }
    let Some(row) = snapshot.get(id).filter(|row| !is_question(row)) else {
        return false;
    };
    match (row.task.status.as_str(), &row.defer_until) {
        ("open", _) => true,
        // Somebody may have chosen a later time.
        ("deferred", Some(other)) => {
            other.clone_into(until);
            true
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::needs_you::{needs_you, NeedKind};
    use serde_json::{json, Value};

    const P: &str = "/p";
    const UNTIL: &str = "2026-01-02T15:00:00Z";
    const LATER: &str = "2026-01-09T09:00:00Z";
    const AFTER: &str = "2026-01-02T15:00:01Z";

    fn state(status: &str, until: Option<&str>, labels: &[&str]) -> Value {
        json!({"id": "a", "issue_type": "task", "status": status, "priority": 2, "assignee": null,
            "labels": labels, "defer_until": until, "close_reason": null, "revision": "1"})
    }
    fn changed(after: Value) -> Vec<ChangeResult> {
        let outcome =
            json!({"kind": "changed", "before": state("blocked", None, &[]), "after": after});
        vec![serde_json::from_value(json!({"id": "a", "outcome": outcome})).unwrap()]
    }
    fn put_off(reminders: &Reminders, until: &str) {
        let change = IssueChange::PutOff {
            until: until.into(),
        };
        let results = changed(state("deferred", Some(until), &[]));
        reminders.after_change(P, &change, &reminders.times(P), &results);
    }
    fn undo(reminders: &Reminders, change: &IssueChange) {
        let now = serde_json::from_value(state("open", None, &[])).unwrap();
        reminders.after_undo(P, change, &UndoOutcome::Undone { now });
    }
    fn to_open() -> IssueChange {
        IssueChange::Status {
            status: "open".into(),
        }
    }
    /// The time at which "Needs you" says that `a` is due, with `a` as it is in bd.
    fn listed(
        reminders: &Reminders,
        now: &str,
        status: &str,
        until: Option<&str>,
    ) -> Option<String> {
        let issue = json!({"id": "a", "title": "a", "status": status, "issue_type": "task", "priority": 2,
            "created_at": "2026-01-01T00:00:00Z", "updated_at": now, "defer_until": until});
        let snapshot = IssueSnapshot::from_values(&[issue]);
        let now_ms = parse_ts_ms(now).unwrap();
        let found = needs_you(&snapshot, &reminders.due(P, &snapshot, now_ms), now_ms);
        let due = found
            .items
            .into_iter()
            .find(|item| item.kind == NeedKind::Due);
        due.map(|item| item.since)
    }
    fn new() -> (tempfile::TempDir, Reminders) {
        let folder = tempfile::tempdir().unwrap();
        let reminders = Reminders::new(Some(&folder.path().join("data")));
        (folder, reminders)
    }

    #[test]
    fn an_issue_that_bd_opened_comes_back_until_the_user_takes_it_up() {
        let (folder, reminders) = new();
        put_off(&reminders, UNTIL);
        // Not before its time, whatever the list of issues still says.
        assert_eq!(
            listed(&reminders, "2026-01-02T14:59:59Z", "blocked", None),
            None
        );
        assert_eq!(
            listed(&reminders, AFTER, "open", None).as_deref(),
            Some(UNTIL)
        );

        // After a restart, and in the project it belongs to.
        let restarted = Reminders::new(Some(&folder.path().join("data")));
        assert_eq!(
            listed(&restarted, AFTER, "open", None).as_deref(),
            Some(UNTIL)
        );
        let snapshot = IssueSnapshot::from_values(&[]);
        assert!(restarted.due("/other", &snapshot, f64::MAX).is_empty());

        let mut unchanged = changed(state("open", None, &[]));
        unchanged[0].outcome = ChangeOutcome::Conflict { now: None };
        restarted.after_change(P, &to_open(), &Times::new(), &unchanged);
        assert!(listed(&restarted, AFTER, "open", None).is_some());
        unchanged[0].outcome = ChangeOutcome::Unchanged;
        restarted.after_change(
            P,
            &IssueChange::Priority { priority: 1 },
            &Times::new(),
            &unchanged,
        );
        assert!(listed(&restarted, AFTER, "open", None).is_some());
        restarted.after_change(P, &to_open(), &Times::new(), &unchanged);
        // Also for the window that was open before.
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
    }

    #[test]
    fn work_that_went_on_without_the_user_is_not_listed_again() {
        for status in ["in_progress", "closed", "blocked", "deferred"] {
            let (_folder, reminders) = new();
            put_off(&reminders, UNTIL);
            assert_eq!(listed(&reminders, AFTER, status, None), None, "{status}");
            assert_eq!(listed(&reminders, AFTER, "open", None), None, "{status}");
        }
        let (_folder, reminders) = new();
        put_off(&reminders, UNTIL);
        assert!(reminders
            .due(P, &IssueSnapshot::from_values(&[]), f64::MAX)
            .is_empty());
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
    }

    #[test]
    fn a_later_time_replaces_the_first_whoever_chose_it() {
        let (_folder, reminders) = new();
        put_off(&reminders, UNTIL);
        assert_eq!(listed(&reminders, AFTER, "deferred", Some(LATER)), None);
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
        assert_eq!(
            listed(&reminders, LATER, "open", None).as_deref(),
            Some(LATER)
        );
    }

    #[test]
    fn undo_brings_back_the_time_from_before() {
        let (_folder, reminders) = new();
        let again = IssueChange::PutOff {
            until: LATER.into(),
        };
        put_off(&reminders, UNTIL);
        put_off(&reminders, LATER);
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
        undo(&reminders, &again);
        assert_eq!(
            listed(&reminders, AFTER, "open", None).as_deref(),
            Some(UNTIL)
        );
        undo(&reminders, &again);
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
    }

    #[test]
    fn undo_works_after_the_list_was_read_during_the_change() {
        let (_folder, reminders) = new();
        put_off(&reminders, UNTIL);
        let close = IssueChange::Close {
            reason: None,
            force: false,
        };
        let before = reminders.times(P);
        // Closing several issues takes seconds, and "Needs you" is read meanwhile.
        assert_eq!(listed(&reminders, AFTER, "closed", None), None);
        reminders.after_change(P, &close, &before, &changed(state("closed", None, &[])));
        undo(&reminders, &close);
        assert_eq!(
            listed(&reminders, AFTER, "open", None).as_deref(),
            Some(UNTIL)
        );
    }

    #[test]
    fn a_question_is_not_remembered() {
        let (_folder, reminders) = new();
        let change = IssueChange::PutOff {
            until: UNTIL.into(),
        };
        let results = changed(state("deferred", Some(UNTIL), &["human"]));
        reminders.after_change(P, &change, &Times::new(), &results);
        // Answered and handed back: nothing is left to decide.
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
    }

    #[test]
    fn a_damaged_file_does_not_get_in_the_way() {
        let (folder, reminders) = new();
        std::fs::create_dir(folder.path().join("data")).unwrap();
        std::fs::write(folder.path().join("data").join(FILE), "{").unwrap();
        assert_eq!(listed(&reminders, AFTER, "open", None), None);
        put_off(&reminders, UNTIL);
        assert_eq!(
            listed(&reminders, AFTER, "open", None).as_deref(),
            Some(UNTIL)
        );
    }
}
