//! The fields of an issue that a person edits, how Beads names them, and when two values of
//! one are the same.
//!
//! A value is always text, as it is stored, or `None` for an empty field. Recorded with bd
//! 1.4.2: every field except the parent moves the revision of the issue; `--notes` refuses to
//! replace a text without `--force` and to clear it at all; an estimate cannot be removed,
//! only set to 0.
use super::external::is_valid_issue_id;
use crate::progress::parse_ts_ms;
use chrono::{Local, NaiveDate, SecondsFormat, TimeZone};
use serde_json::Value;

/// The longest title bd accepts.
pub const MAX_TITLE: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum IssueField {
    Title,
    Description,
    Design,
    AcceptanceCriteria,
    Notes,
    /// A day in local time, as YYYY-MM-DD, or a moment, as an RFC 3339 timestamp.
    Due,
    /// Whole minutes.
    Estimate,
    ExternalRef,
    Parent,
}

/// An edit as options of `bd update` and, where the HTTP API has the field, as its patch.
pub struct FieldWrite {
    pub args: Vec<String>,
    pub patch: Option<(&'static str, String)>,
}

impl IssueField {
    pub fn read(self, issue: &Value) -> Option<String> {
        let text = |key: &str| {
            let value = issue[key].as_str().filter(|value| !value.is_empty());
            value.map(str::to_owned)
        };
        match self {
            Self::Title => text("title"),
            Self::Description => text("description"),
            Self::Design => text("design"),
            Self::AcceptanceCriteria => text("acceptance_criteria"),
            Self::Notes => text("notes"),
            Self::Due => text("due_at"),
            Self::Estimate => issue["estimated_minutes"]
                .as_i64()
                .filter(|minutes| *minutes > 0)
                .map(|minutes| minutes.to_string()),
            Self::ExternalRef => text("external_ref"),
            Self::Parent => text("parent").or_else(|| {
                let links = issue["dependencies"].as_array().into_iter().flatten();
                links
                    .filter(|link| link["dependency_type"] == "parent-child")
                    .find_map(|link| link["id"].as_str().map(str::to_owned))
            }),
        }
    }

    /// Whether bd compares the revision when it writes this field.
    pub fn is_guarded(self) -> bool {
        self != Self::Parent
    }

    pub fn is_same(self, a: Option<&str>, b: Option<&str>) -> bool {
        let filled = |value: Option<&str>| value.filter(|text| !text.is_empty()).map(str::to_owned);
        match (self, filled(a), filled(b)) {
            // bd stores seconds, and always in UTC.
            (Self::Due, Some(a), Some(b)) => {
                let second = |text: &str| moment(text).map(|ms| (ms / 1000.0).floor());
                a == b || second(&a).is_some_and(|a| second(&b) == Some(a))
            }
            (_, a, b) => a == b,
        }
    }

    pub fn check(self, id: &str, value: Option<&str>) -> Result<(), String> {
        let Some(value) = value.filter(|value| !value.is_empty()) else {
            return match self {
                Self::Title => Err("Enter a title".into()),
                _ => Ok(()),
            };
        };
        match self {
            Self::Title if value.trim().is_empty() => Err("Enter a title".into()),
            Self::Title if value.chars().count() > MAX_TITLE => {
                Err(format!("The title is longer than {MAX_TITLE} characters"))
            }
            Self::Due if moment(value).is_none() => Err(format!("'{value}' is not a date")),
            Self::Estimate if !value.parse::<u32>().is_ok_and(|n| n > 0 && n < 1 << 31) => {
                Err(format!("'{value}' is not a number of minutes"))
            }
            Self::ExternalRef if value.trim() != value || value.contains(char::is_control) => {
                Err("The reference has to be one line without spaces around it".into())
            }
            Self::Parent if !is_valid_issue_id(value) => {
                Err(format!("'{value}' is not an issue ID"))
            }
            Self::Parent if value == id => Err("An issue cannot be a part of itself".into()),
            _ => Ok(()),
        }
    }

    pub fn write(self, value: Option<&str>) -> FieldWrite {
        let text = value.unwrap_or("");
        let one = |arg: String| vec![arg];
        let (args, key) = match self {
            Self::Title => (one(format!("--title={text}")), Some("title")),
            Self::Description => (one(format!("--description={text}")), Some("description")),
            Self::Design => (one(format!("--design={text}")), Some("design")),
            Self::AcceptanceCriteria => (
                one(format!("--acceptance={text}")),
                Some("acceptance_criteria"),
            ),
            Self::Notes if text.is_empty() => (one("--clear-notes".into()), Some("notes")),
            // That it replaces the text is what an edit is. The revision guards it.
            Self::Notes => (
                vec![format!("--notes={text}"), "--force".into()],
                Some("notes"),
            ),
            Self::Due => (one(format!("--due={}", with_time(text))), None),
            Self::Estimate => {
                let minutes = if text.is_empty() { "0" } else { text };
                (one(format!("--estimate={minutes}")), None)
            }
            Self::ExternalRef => (one(format!("--external-ref={text}")), None),
            Self::Parent => (one(format!("--parent={text}")), None),
        };
        FieldWrite {
            args,
            patch: key.map(|key| (key, text.to_owned())),
        }
    }
}

/// The first moment of a day on the clock of this computer.
fn day_start(text: &str) -> Option<chrono::DateTime<Local>> {
    let day = NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()?;
    // Where the clocks change at midnight, the day starts an hour later.
    (0..3).find_map(|hour| {
        Local
            .from_local_datetime(&day.and_hms_opt(hour, 0, 0)?)
            .earliest()
    })
}

fn moment(text: &str) -> Option<f64> {
    parse_ts_ms(text).or_else(|| Some(day_start(text)?.timestamp_millis() as f64))
}

/// bd can run on a machine with another time zone, as in WSL or over SSH, so it gets the moment
/// and not the day.
fn with_time(text: &str) -> String {
    match day_start(text) {
        Some(start) => start.to_rfc3339_opts(SecondsFormat::Secs, false),
        None => text.to_owned(),
    }
}

/// The end of the time for work that is due at `due_at`, in milliseconds since 1970. A day has
/// no time of its own in Beads: it is stored as its first moment, and is over a day later.
pub fn due_end_ms(due_at: &str) -> Option<f64> {
    let ms = parse_ts_ms(due_at)?;
    let local = Local.timestamp_millis_opt(ms as i64).single()?;
    let day = local.date_naive().to_string();
    if day_start(&day).is_some_and(|start| start.timestamp_millis() == local.timestamp_millis()) {
        let next = local.date_naive().succ_opt()?.to_string();
        return day_start(&next).map(|next| next.timestamp_millis() as f64);
    }
    Some(ms)
}

pub fn is_overdue(due_at: &str, now_ms: f64) -> bool {
    due_end_ms(due_at).is_some_and(|end| end <= now_ms)
}

/// How many days from today the work is due, by the calendar of this computer.
pub fn days_until(due_at: &str, now_ms: f64) -> Option<i64> {
    let day = |ms: f64| Some(Local.timestamp_millis_opt(ms as i64).single()?.date_naive());
    Some((day(parse_ts_ms(due_at)?)? - day(now_ms)?).num_days())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use IssueField::*;

    const ALL: [IssueField; 9] = [
        Title,
        Description,
        Design,
        AcceptanceCriteria,
        Notes,
        Due,
        Estimate,
        ExternalRef,
        Parent,
    ];

    #[test]
    fn reads_what_bd_shows() {
        // From `bd show --json` of bd 1.4.2.
        let issue = json!({"title": "A", "design": "D1\nline", "notes": "N2",
            "due_at": "2027-01-03T23:00:00Z", "estimated_minutes": 90, "external_ref": "gh-9",
            "dependencies": [{"id": "B-2", "dependency_type": "blocks"},
                {"id": "B-3", "dependency_type": "parent-child"}]});
        let read = ALL.map(|field| field.read(&issue));
        let read = read.each_ref().map(Option::as_deref);
        assert_eq!(
            read,
            [
                Some("A"),
                None,
                Some("D1\nline"),
                None,
                Some("N2"),
                Some("2027-01-03T23:00:00Z"),
                Some("90"),
                Some("gh-9"),
                Some("B-3"),
            ]
        );
        // bd cannot take an estimate away, so 0 is none.
        assert_eq!(Estimate.read(&json!({"estimated_minutes": 0})), None);
        assert_eq!(Parent.read(&json!({"parent": "B-9"})), Some("B-9".into()));
    }

    #[test]
    fn writes_what_bd_accepts() {
        let args = |field: IssueField, value| field.write(value).args.join(" ");
        assert_eq!(args(Notes, Some("--x\ny")), "--notes=--x\ny --force");
        assert_eq!(args(Notes, None), "--clear-notes");
        assert_eq!(args(Design, None), "--design=");
        assert_eq!(args(Estimate, None), "--estimate=0");
        assert_eq!(args(Due, None), "--due=");
        assert_eq!(args(Parent, Some("B-3")), "--parent=B-3");
        let day = args(Due, Some("2027-01-04"));
        assert!(day.starts_with("--due=2027-01-04T0"), "{day}");
        assert!(Due.is_same(day.strip_prefix("--due="), Some("2027-01-04")));
        let patched = ALL.map(|field| field.write(None).patch.map(|(key, _)| key));
        assert_eq!(
            patched[..5],
            [
                Some("title"),
                Some("description"),
                Some("design"),
                Some("acceptance_criteria"),
                Some("notes"),
            ]
        );
        assert_eq!(patched[5..], [None; 4]);
    }

    #[test]
    fn the_same_moment_is_the_same_date() {
        assert!(Due.is_same(
            Some("2027-01-04T15:00:00+01:00"),
            Some("2027-01-04T14:00:00Z")
        ));
        assert!(!Due.is_same(Some("2027-01-04T14:00:00Z"), Some("2027-01-04T14:01:00Z")));
        assert!(!Due.is_same(None, Some("2027-01-04")));
        for field in ALL {
            assert!(field.is_same(None, Some("")));
        }
        assert!(!Notes.is_same(Some("a"), Some("a ")));
    }

    #[test]
    fn refuses_values_that_are_none() {
        for (field, value) in [
            (Title, ""),
            (Title, "  "),
            (Due, "tomorrow"),
            (Due, "2027-02-31"),
            (Estimate, "-5"),
            (Estimate, "0"),
            (Estimate, "1.5"),
            (Estimate, "4000000000"),
            (ExternalRef, "gh-9 "),
            (ExternalRef, "a\nb"),
            (Parent, "--force"),
            (Parent, "B-1"),
        ] {
            assert!(
                field.check("B-1", Some(value)).is_err(),
                "{field:?} {value}"
            );
        }
        assert!(Title.check("B-1", Some(&"ä".repeat(501))).is_err());
        assert!(Title.check("B-1", None).is_err());
        for field in &ALL[1..] {
            assert!(field.check("B-1", None).is_ok(), "{field:?}");
        }
        assert!(Due.check("B-1", Some("2020-01-01")).is_ok());
    }

    #[test]
    fn a_day_is_over_at_its_end_and_a_time_at_once() {
        let start = day_start("2027-01-04").unwrap();
        let next = day_start("2027-01-05").unwrap().timestamp_millis() as f64;
        assert_eq!(due_end_ms(&start.to_rfc3339()), Some(next));
        let noon = (start + chrono::Duration::hours(12)).to_rfc3339();
        assert_eq!(due_end_ms(&noon), parse_ts_ms(&noon));
        assert_eq!(due_end_ms("no date"), None);

        let due = start.to_rfc3339();
        assert!(!is_overdue(&due, next - 1.0));
        assert!(is_overdue(&due, next));
        assert_eq!(days_until(&due, next - 1.0), Some(0));
        assert_eq!(days_until(&due, next), Some(-1));
        assert_eq!(days_until("no date", next), None);
    }
}
