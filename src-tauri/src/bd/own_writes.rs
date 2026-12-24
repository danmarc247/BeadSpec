//! Which issues the app itself changed, and what about them.
//!
//! Every bd command of the app goes through `BeadsDataSource`, so it is noted there: no command
//! can be forgotten. `crate::seen` reads the notes, because an own change is no news. Agents that
//! use `beadspec-mcp` run in a process of their own, so their changes stay news.
use crate::commands::external::is_valid_issue_id;
use serde_json::Value;
use std::collections::{BTreeSet, VecDeque};
use std::sync::{Mutex, PoisonError};

/// More than the largest bulk change. The oldest notes go first.
const MAX_NOTES: usize = 10_000;
/// More than one workflow creates.
const MAX_CREATED: usize = 2_000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Aspects {
    pub created: bool,
    pub status: bool,
    pub text: bool,
    pub comment: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct OwnWrite {
    pub ids: BTreeSet<String>,
    pub aspects: Aspects,
    /// When the command started, in milliseconds.
    pub started_ms: f64,
    serial: u64,
    is_done: bool,
}

fn aspects_of(args: &[&str]) -> Aspects {
    const TEXT: [&str; 6] = [
        "--title",
        "--description",
        "--design",
        "--acceptance",
        "--notes",
        "--append-notes",
    ];
    let has = |names: &[&str]| {
        args.iter()
            .any(|arg| names.contains(&arg.split('=').next().unwrap_or("")))
    };
    let none = Aspects::default();
    match (args.first().copied(), args.get(1).copied()) {
        (Some("create"), _) | (Some("mol"), Some("pour")) => Aspects {
            created: true,
            ..none
        },
        (Some("update"), _) => Aspects {
            status: has(&["--status", "--claim", "--defer"]),
            text: has(&TEXT),
            ..none
        },
        (Some("close" | "reopen"), _) | (Some("human"), Some("dismiss")) => Aspects {
            status: true,
            ..none
        },
        (Some("comment"), _) | (Some("comments"), Some("add")) => Aspects {
            comment: true,
            ..none
        },
        (Some("human"), Some("respond")) => Aspects {
            status: true,
            comment: true,
            ..none
        },
        _ => none,
    }
}

/// The IDs in what bd prints after it created something: JSON, or a line with a check mark.
/// Other words can be among them, so the reader checks them against the list of issues.
fn created_ids(output: &str) -> BTreeSet<String> {
    if let Ok(value) = serde_json::from_str::<Value>(output) {
        if let Some(id) = value["id"].as_str() {
            return BTreeSet::from([id.to_owned()]);
        }
    }
    output
        .split(|c: char| !(c.is_alphanumeric() || matches!(c, '-' | '_' | '.')))
        .map(|word| word.trim_end_matches('.'))
        .filter(|word| word.contains('-') && is_valid_issue_id(word))
        .take(MAX_CREATED)
        .map(str::to_owned)
        .collect()
}

#[derive(Default)]
struct Notes {
    next: u64,
    writes: VecDeque<OwnWrite>,
}

#[derive(Default)]
pub struct OwnWrites(Mutex<Notes>);

impl OwnWrites {
    fn notes(&self) -> std::sync::MutexGuard<'_, Notes> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Notes a command before it starts, because its result can be on screen before it ends.
    pub fn begin(&self, args: &[&str]) -> Option<OwnWriteMark<'_>> {
        let aspects = aspects_of(args);
        if aspects == Aspects::default() {
            return None;
        }
        let ids = if aspects.created {
            BTreeSet::new()
        } else {
            // Text follows after "--" and could look like an ID.
            args[1..]
                .iter()
                .take_while(|arg| **arg != "--")
                .filter(|arg| is_valid_issue_id(arg))
                .map(|arg| (*arg).to_owned())
                .collect()
        };
        Some(self.note(ids, aspects))
    }

    /// Notes an action that can change all of these issues. `OwnWriteMark::changed` says later
    /// what it did to which one.
    pub fn begin_action(&self, ids: BTreeSet<String>) -> OwnWriteMark<'_> {
        let aspects = Aspects {
            status: true,
            text: true,
            ..Aspects::default()
        };
        self.note(ids, aspects)
    }

    fn note(&self, ids: BTreeSet<String>, aspects: Aspects) -> OwnWriteMark<'_> {
        let mut notes = self.notes();
        let serial = notes.next;
        notes.next += 1;
        notes.writes.push_back(OwnWrite {
            ids,
            aspects,
            started_ms: chrono::Utc::now().timestamp_millis() as f64,
            serial,
            is_done: false,
        });
        if notes.writes.len() > MAX_NOTES {
            notes.writes.pop_front();
        }
        OwnWriteMark {
            log: self,
            serial,
            is_done: false,
        }
    }

    /// The finished ones. A list of issues that is read after this call includes them.
    pub fn take_done(&self) -> Vec<OwnWrite> {
        let mut notes = self.notes();
        let (done, running) = std::mem::take(&mut notes.writes)
            .into_iter()
            .partition(|write| write.is_done);
        notes.writes = running;
        done.into()
    }

    /// Back into the log, because the list of issues could not be read.
    pub fn put_back(&self, writes: Vec<OwnWrite>) {
        let mut notes = self.notes();
        for write in writes.into_iter().rev() {
            notes.writes.push_front(write);
        }
    }

    /// Everything that runs or has ended since `take_done`.
    pub fn pending(&self) -> Vec<OwnWrite> {
        self.notes().writes.iter().cloned().collect()
    }
}

/// Takes the note back when it is dropped before `done`: the command failed.
pub struct OwnWriteMark<'a> {
    log: &'a OwnWrites,
    serial: u64,
    is_done: bool,
}

impl OwnWriteMark<'_> {
    pub fn done(mut self, output: &str) {
        self.is_done = true;
        let mut notes = self.log.notes();
        let write = notes.writes.iter_mut().find(|w| w.serial == self.serial);
        if let Some(write) = write {
            write.is_done = true;
            if write.aspects.created {
                write.ids = created_ids(output);
            }
        }
    }
}

impl OwnWriteMark<'_> {
    /// Ends `begin_action`. Changes of others to the same issues stay news.
    pub fn changed(mut self, changes: OwnChanges) {
        self.is_done = true;
        let mut notes = self.log.notes();
        let Some(at) = notes.writes.iter().position(|w| w.serial == self.serial) else {
            return;
        };
        let Some(begun) = notes.writes.remove(at) else {
            return;
        };
        let none = Aspects::default();
        let status = Aspects {
            status: true,
            ..none
        };
        let text = Aspects { text: true, ..none };
        for (ids, aspects) in [
            // Only makes an issue known that has no marks, such as one that was brought back.
            (begun.ids, none),
            (changes.status, status),
            (changes.text, text),
        ] {
            notes.writes.push_back(OwnWrite {
                ids,
                aspects,
                started_ms: begun.started_ms,
                serial: begun.serial,
                is_done: true,
            });
        }
    }
}

/// The issues that got another status, and those that got another text.
#[derive(Debug, Default, PartialEq)]
pub struct OwnChanges {
    pub status: BTreeSet<String>,
    pub text: BTreeSet<String>,
}

impl Drop for OwnWriteMark<'_> {
    fn drop(&mut self) {
        if !self.is_done {
            let mut notes = self.log.notes();
            notes.writes.retain(|write| write.serial != self.serial);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(write: &OwnWrite) -> Vec<&str> {
        write.ids.iter().map(String::as_str).collect()
    }

    #[test]
    fn notes_the_issue_and_what_changes_about_it() {
        let status = Aspects {
            status: true,
            ..Default::default()
        };
        let text = Aspects {
            text: true,
            ..Default::default()
        };
        let comment = Aspects {
            comment: true,
            ..Default::default()
        };
        for (args, expected) in [
            (&["update", "B-1", "--status=blocked"][..], status),
            (&["update", "B-1", "--claim"], status),
            (&["close", "B-1", "--reason=done"], status),
            (&["update", "B-1", "--description=See B-2"], text),
            (&["comment", "B-1", "--", "B-2"], comment),
            (
                &["human", "respond", "B-1", "--response=yes"],
                Aspects {
                    status: true,
                    ..comment
                },
            ),
        ] {
            let log = OwnWrites::default();
            log.begin(args).unwrap().done("");
            let done = log.take_done();
            assert_eq!(done[0].aspects, expected, "{args:?}");
            assert!(done[0].ids.contains("B-1"), "{args:?}");
            assert!(!done[0].ids.contains("B-2"), "{args:?}");
        }
        for args in [
            &["update", "B-1", "--priority=1"][..],
            &["tag", "B-1", "x"],
            &["list", "--json"],
        ] {
            assert!(OwnWrites::default().begin(args).is_none(), "{args:?}");
        }
    }

    #[test]
    fn reads_the_new_ids_from_every_kind_of_answer() {
        for output in [
            r#"{"id":"B-7","title":"Fix B-1"}"#,
            "Created issue: B-7",
            "✓ Created issue: B-7 — Fix it\n  Priority: P2",
            r#"{"ids":{"1":"B-7"},"schema_version":1}"#,
        ] {
            let log = OwnWrites::default();
            log.begin(&["create", "--title=x"]).unwrap().done(output);
            assert_eq!(ids(&log.take_done()[0]), ["B-7"], "{output}");
        }
    }

    #[test]
    fn an_action_says_in_the_end_what_it_changed() {
        let log = OwnWrites::default();
        let all = BTreeSet::from(["B-1".to_owned(), "B-2".to_owned()]);
        let mark = log.begin_action(all.clone());
        assert_eq!(log.pending()[0].ids, all);
        mark.changed(OwnChanges {
            text: BTreeSet::from(["B-2".to_owned()]),
            ..OwnChanges::default()
        });
        let done = log.take_done();
        assert!(log.pending().is_empty());
        let with = |aspect: fn(&Aspects) -> bool| {
            let writes = done.iter().filter(|write| aspect(&write.aspects));
            writes.flat_map(ids).collect::<Vec<_>>()
        };
        assert!(with(|aspects| aspects.status).is_empty());
        assert_eq!(with(|aspects| aspects.text), ["B-2"]);

        drop(log.begin_action(all));
        assert!(log.pending().is_empty());
    }

    #[test]
    fn a_running_write_stays_pending_and_a_failed_one_leaves_no_note() {
        let log = OwnWrites::default();
        let running = log.begin(&["close", "B-1"]).unwrap();
        assert!(log.take_done().is_empty());
        assert_eq!(log.pending().len(), 1);
        drop(running);
        assert!(log.pending().is_empty());

        log.begin(&["close", "B-1"]).unwrap().done("");
        let done = log.take_done();
        assert!(log.pending().is_empty());
        log.put_back(done);
        assert_eq!(log.take_done().len(), 1);
    }
}
