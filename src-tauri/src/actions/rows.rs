//! Issues as rows of `bd export`, saved before an action and put back afterwards.
//!
//! Proven with bd 1.4.1 and 1.4.2 in `tests/actions.rs`: ID, times, texts, comments, links,
//! labels and metadata return. Only the audit log does not.
use crate::bd::api::BeadsDataSource;
use crate::bd::own_writes::OwnChanges;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;

/// Reading or writing 10,000 issues took up to 18 seconds.
const ALL_ISSUES: Duration = Duration::from_secs(180);

pub type Rows = BTreeMap<String, Value>;

/// The issues that an action can change, before and after it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Memento {
    pub before: Rows,
    /// Without the ones that are gone. `None` until the action has finished.
    pub after: Option<Rows>,
}

pub async fn read(source: &BeadsDataSource) -> Result<Rows, String> {
    let text = source
        .run_cli_with(&["export", "--all"], None, ALL_ISSUES)
        .await?;
    parse(&text)
}

fn parse(text: &str) -> Result<Rows, String> {
    let mut rows = Rows::new();
    for line in text.lines().filter(|line| line.starts_with('{')) {
        let mut row: Value =
            serde_json::from_str(line).map_err(|error| format!("Invalid Beads JSON: {error}"))?;
        let Some(id) = row["id"].as_str().map(str::to_owned) else {
            continue; // A memory note.
        };
        if let Some(row) = row.as_object_mut() {
            // Counted by bd, and not the same in every kind of export.
            for count in ["dependency_count", "dependent_count", "comment_count"] {
                row.remove(count);
            }
        }
        rows.insert(id, row);
    }
    Ok(rows)
}

fn links(row: &Value) -> impl Iterator<Item = (&str, &str)> {
    let links = row["dependencies"].as_array().into_iter().flatten();
    links.filter_map(|link| Some((link["depends_on_id"].as_str()?, link["type"].as_str()?)))
}

fn labels(row: &Value) -> impl Iterator<Item = &str> {
    let labels = row["labels"].as_array().into_iter().flatten();
    labels.filter_map(Value::as_str)
}

/// Whether nothing but the time of the last change is different. It is when a later change was
/// undone, and an undo of the older action loses nothing then.
fn is_same_state(a: Option<&Value>, b: Option<&Value>) -> bool {
    let fields = |row: &Value| {
        let mut row = row.clone();
        if let Some(row) = row.as_object_mut() {
            row.remove("updated_at");
        }
        row
    };
    a.map(fields) == b.map(fields)
}

/// What is different about the issues that are there both times.
pub fn changes(from: &Rows, to: &Rows) -> OwnChanges {
    const TEXTS: [&str; 5] = [
        "title",
        "description",
        "design",
        "acceptance_criteria",
        "notes",
    ];
    let different = |fields: &[&str]| {
        let rows = from
            .iter()
            .filter_map(|(id, row)| Some((id, row, to.get(id)?)));
        rows.filter(|(_, a, b)| fields.iter().any(|field| a[*field] != b[*field]))
            .map(|(id, ..)| id.clone())
            .collect()
    };
    OwnChanges {
        status: different(&["status"]),
        text: different(&TEXTS),
    }
}

fn is_closed(row: &Value) -> bool {
    row["status"] == "closed"
}

/// Whether there is a link between two issues, in either direction.
pub fn are_linked(rows: &Rows, a: &str, b: &str) -> bool {
    let to = |from: &str, to: &str| {
        let row = rows.get(from);
        row.is_some_and(|row| links(row).any(|(id, _)| id == to))
    };
    to(a, b) || to(b, a)
}

/// These issues and everything that is linked with them: all that bd changes when it deletes
/// or links them.
pub fn around(rows: &Rows, ids: &[&str]) -> Rows {
    let ids: BTreeSet<&str> = ids.iter().copied().collect();
    let linked = |id: &str, row: &Value| {
        links(row).any(|(to, _)| ids.contains(to))
            || ids
                .iter()
                .filter_map(|own| rows.get(*own))
                .any(|own| links(own).any(|(to, _)| to == id))
    };
    rows.iter()
        .filter(|(id, row)| ids.contains(id.as_str()) || linked(id, row))
        .map(|(id, row)| (id.clone(), row.clone()))
        .collect()
}

impl Memento {
    /// Note what the action left behind. Issues that it did not change are dropped, so that
    /// they do not stand in the way of the undo.
    pub fn finish(&mut self, now: &Rows) {
        self.before.retain(|id, row| now.get(id) != Some(row));
        let left = self.before.keys().filter_map(|id| now.get_key_value(id));
        self.after = Some(left.map(|(id, row)| (id.clone(), row.clone())).collect());
    }

    pub fn is_empty(&self) -> bool {
        self.before.is_empty()
    }

    /// The size it can have in the end, in bytes.
    pub fn largest_size(&self) -> u64 {
        let row = |row: &Value| row.to_string().len() as u64;
        self.before.values().map(row).sum::<u64>() * 2 + 1000
    }

    /// Issues that are not as the action left them, or that are needed and gone.
    pub fn changed_since(&self, now: &Rows) -> Vec<String> {
        let mut changed = BTreeSet::new();
        for (id, row) in &self.before {
            if let Some(after) = &self.after {
                if !is_same_state(after.get(id), now.get(id)) {
                    changed.insert(id.clone());
                }
            }
            for (to, _) in links(row) {
                let known = self.before.contains_key(to) || now.contains_key(to);
                // Links to other projects and to issues that were missing before stay as they are.
                if !known && !to.starts_with("external:") {
                    changed.insert(to.to_owned());
                }
            }
        }
        changed.into_iter().collect()
    }

    /// Put the issues back. Returns the ones that are still different.
    pub async fn restore(&self, source: &BeadsDataSource) -> Result<Vec<String>, String> {
        let now = read(source).await?;
        for (id, row) in &self.before {
            // An import opens the issue as well, but leaves the ones it blocks as they are.
            if !is_closed(row) && now.get(id).is_some_and(is_closed) {
                source.run_cli(&["reopen", id]).await?;
            }
        }
        import(source, self.before.values()).await?;

        // An import adds labels and links. The ones that were not there before remain.
        let now = read(source).await?;
        for (id, row) in &self.before {
            let Some(now) = now.get(id) else { continue };
            for label in labels(now).filter(|label| !labels(row).any(|own| own == *label)) {
                source.run_cli(&["label", "remove", id, label]).await?;
            }
            for (to, _) in links(now).filter(|link| !links(row).any(|own| own == *link)) {
                // A link in both directions is gone after the first of the two. Whether all is
                // well is decided by the comparison at the end.
                let _ = source.run_cli(&["dep", "remove", id, to]).await;
            }
        }
        let now = read(source).await?;
        if self.different(&now).is_empty() {
            return Ok(Vec::new());
        }
        // The steps above set new times.
        let rows = self.different(&now);
        import(source, rows.iter().map(|id| &self.before[*id])).await?;
        let now = read(source).await?;
        Ok(self.different(&now).into_iter().cloned().collect())
    }

    fn different(&self, now: &Rows) -> Vec<&String> {
        let other = |(id, row): &(&String, &Value)| now.get(*id) != Some(*row);
        self.before.iter().filter(other).map(|(id, _)| id).collect()
    }
}

async fn import(
    source: &BeadsDataSource,
    rows: impl Iterator<Item = &Value>,
) -> Result<(), String> {
    let lines: String = rows.map(|row| format!("{row}\n")).collect();
    // Without --allow-stale, bd keeps the row with the newer time.
    let args = ["import", "-", "--allow-stale"];
    source.run_cli_with(&args, Some(&lines), ALL_ISSUES).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows() -> Rows {
        parse(
            r#"{"_type":"issue","id":"a","title":"A","dependent_count":1,"dependencies":[{"depends_on_id":"b","type":"blocks"},{"depends_on_id":"external:x:y","type":"blocks"}]}
{"_type":"issue","id":"b","title":"B"}
{"_type":"issue","id":"c","title":"C","dependencies":[{"depends_on_id":"a","type":"parent-child"}]}
{"_type":"issue","id":"d","title":"D"}
{"_type":"memory","key":"k","value":"v"}
"#,
        )
        .unwrap()
    }
    fn ids(rows: &Rows) -> Vec<&str> {
        rows.keys().map(String::as_str).collect()
    }

    #[test]
    fn takes_the_issues_and_their_neighbours_in_both_directions() {
        let rows = rows();
        assert_eq!(ids(&rows), ["a", "b", "c", "d"]);
        assert_eq!(ids(&around(&rows, &["a"])), ["a", "b", "c"]);
        assert_eq!(ids(&around(&rows, &["b", "d"])), ["a", "b", "d"]);
        assert!(are_linked(&rows, "a", "b") && are_linked(&rows, "a", "c"));
        assert!(!are_linked(&rows, "b", "c"));
    }

    #[test]
    fn notices_what_changed_since_then() {
        let before = rows();
        let mut memento = Memento {
            before: around(&before, &["a"]),
            after: None,
        };
        let mut now = before.clone();
        now.remove("a");
        now.get_mut("c").unwrap()["dependencies"] = serde_json::json!([]);
        memento.finish(&now);
        // b was not changed, so it is not part of it.
        assert_eq!(ids(&memento.before), ["a", "c"]);
        assert!(memento.changed_since(&now).is_empty());

        // A later change that was undone leaves only a new time.
        let mut later = now.clone();
        later.get_mut("c").unwrap()["updated_at"] = "2026-12-24T00:00:00Z".into();
        assert!(memento.changed_since(&later).is_empty());

        let mut later = now.clone();
        later.get_mut("d").unwrap()["title"] = "other".into();
        assert!(memento.changed_since(&later).is_empty());
        later.get_mut("c").unwrap()["title"] = "other".into();
        assert_eq!(memento.changed_since(&later), ["c"]);
        // a cannot return with its link when b is gone.
        now.remove("b");
        assert_eq!(memento.changed_since(&now), ["b"]);
    }
}
