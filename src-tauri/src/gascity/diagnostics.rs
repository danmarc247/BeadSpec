//! Finds out what is wrong with a city: the checks of `gc doctor` and the trace of its controller.
//! Both also work while the city is off.
use super::read::{flag, list, number, text, MAX_ROWS};
use super::{Answer, City, GasCity, Gather, SectionInfo};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::BTreeMap;
use std::time::Duration;

/// Each check may take a minute, and a city has about a hundred quick ones.
const DOCTOR_TIMEOUT: Duration = Duration::from_secs(300);
const TRACE_TIMEOUT: Duration = Duration::from_secs(60);
/// A busy city writes about ten megabytes of trace in an hour.
const MAX_TRACE: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Type)]
pub struct CityDoctor {
    pub info: SectionInfo,
    pub passed: u32,
    pub checks: Vec<DoctorCheck>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DoctorStatus {
    Error,
    Warning,
    Unknown,
    Ok,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct DoctorCheck {
    pub name: String,
    pub status: DoctorStatus,
    pub message: Option<String>,
    pub hint: Option<String>,
    pub details: Vec<String>,
}

/// What to show of the trace. An empty field shows everything.
#[derive(Debug, Clone, Default, Deserialize, Type)]
pub struct TraceFilter {
    /// Such as `15m` or `24h`.
    pub since: String,
    pub agent: Option<String>,
    pub kind: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct CityTrace {
    pub info: SectionInfo,
    /// Agents whose decisions are recorded in detail, until a set time.
    pub traced: Vec<TracedAgent>,
    /// The newest first.
    pub records: Vec<TraceRecord>,
    /// How many match the filter, also those that are left out.
    pub total: u32,
    /// What there is to choose from in this time, with how often it occurs.
    pub kinds: Vec<TraceCount>,
    pub reasons: Vec<TraceCount>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct TracedAgent {
    pub agent: String,
    /// Gas City started it because the agent started.
    pub is_automatic: bool,
    pub level: Option<String>,
    pub ends_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct TraceRecord {
    pub at: Option<String>,
    pub kind: String,
    pub agent: Option<String>,
    pub session: Option<String>,
    pub reason: Option<String>,
    pub outcome: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
pub struct TraceCount {
    pub name: String,
    pub count: u32,
}

fn is_selector(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('-')
        && value.len() <= 256
        && !value.contains(',')
        && !value.chars().any(char::is_control)
}

fn doctor_check(row: &Value) -> Option<DoctorCheck> {
    let status = match text(row, "status")?.as_str() {
        "ok" => DoctorStatus::Ok,
        "warning" => DoctorStatus::Warning,
        "error" => DoctorStatus::Error,
        _ => DoctorStatus::Unknown,
    };
    Some(DoctorCheck {
        name: text(row, "name")?,
        status,
        message: text(row, "message"),
        hint: text(row, "fix_hint"),
        details: list(row, "details")
            .iter()
            .filter_map(Value::as_str)
            .take(50)
            .map(str::to_owned)
            .collect(),
    })
}

fn counts(records: &[Value], key: &str) -> Vec<TraceCount> {
    let mut found: BTreeMap<&str, u32> = BTreeMap::new();
    for name in records
        .iter()
        .filter_map(|record| record.get(key)?.as_str())
    {
        *found.entry(name).or_default() += 1;
    }
    let mut found: Vec<_> = found
        .into_iter()
        .map(|(name, count)| TraceCount {
            name: name.to_owned(),
            count,
        })
        .collect();
    found.sort_by_key(|entry| std::cmp::Reverse(entry.count));
    found.truncate(100);
    found
}

fn traced(status: &Value) -> Vec<TracedAgent> {
    list(status, "active_arms")
        .iter()
        .filter_map(|arm| {
            Some(TracedAgent {
                agent: text(arm, "scope_value")?,
                is_automatic: text(arm, "source").as_deref() == Some("auto"),
                level: text(arm, "level"),
                ends_at: text(arm, "expires_at"),
            })
        })
        .take(MAX_ROWS)
        .collect()
}

fn records(all: &[Value], filter: &TraceFilter) -> (Vec<TraceRecord>, u32) {
    let is = |record: &Value, key: &str, wanted: &Option<String>| {
        wanted.is_none() || record.get(key).and_then(Value::as_str) == wanted.as_deref()
    };
    let found: Vec<_> = all
        .iter()
        .filter(|record| {
            is(record, "record_type", &filter.kind) && is(record, "reason_code", &filter.reason)
        })
        .collect();
    let rows = found.iter().rev().take(MAX_ROWS).map(|record| TraceRecord {
        at: text(record, "ts"),
        kind: text(record, "record_type").unwrap_or_else(|| "unknown".into()),
        agent: text(record, "template"),
        session: text(record, "session_name"),
        reason: text(record, "reason_code"),
        outcome: text(record, "outcome_code"),
    });
    (rows.collect(), super::count(found.len()))
}

impl City {
    /// JSON of a command that also works while the city is off.
    async fn ask(&self, args: &[&str], timeout: Duration, limit: usize) -> Result<Value, String> {
        let path = self.files.path.as_str();
        if !self.files.exists {
            return Err(format!("{path} has no city.toml"));
        }
        let full = [&["--city", path], args].concat();
        let output = self
            .host
            .gc_output_up_to(limit, self.gc.as_deref(), Some(path), &full, timeout)
            .await
            .map_err(|failure| failure.message)?;
        if output.truncated {
            return Err("The answer is too long to show. Choose a shorter time.".into());
        }
        serde_json::from_slice(&output.stdout).map_err(|_| {
            let reason = String::from_utf8_lossy(&output.stderr);
            let reason = reason.lines().rfind(|line| !line.trim().is_empty());
            reason.unwrap_or("Gas City gave no answer.").to_owned()
        })
    }
}

impl GasCity {
    /// Runs all checks, or only those named. Packs can bring checks of their own, which are
    /// scripts, so this only happens when the user asks for it.
    pub async fn check_city(&self, path: &str, only: &[String]) -> Result<CityDoctor, String> {
        if only.iter().any(|name| !is_selector(name)) {
            return Err("Choose a check from the list.".into());
        }
        let city = self.open(path).await?;
        let mut args = vec!["doctor".to_owned(), "--json".into()];
        args.extend(only.iter().map(|name| format!("--check={name}")));
        let args: Vec<_> = args.iter().map(String::as_str).collect();
        // A check that fails is an answer too, with ok=false.
        let answer = city.ask(&args, DOCTOR_TIMEOUT, MAX_TRACE).await?;
        let mut checks: Vec<_> = list(&answer, "results")
            .iter()
            .filter_map(doctor_check)
            .collect();
        if checks.is_empty() {
            let reason = answer.get("error").and_then(|error| text(error, "message"));
            return Err(reason.unwrap_or_else(|| "The doctor ran no check.".into()));
        }
        checks.sort_by_key(|check| check.status);
        let mut gather = Gather::new(&city);
        gather.take(Answer::Cli(Value::Null));
        Ok(CityDoctor {
            info: gather.finish(&city),
            passed: number(&answer, "passed").unwrap_or(0),
            checks,
        })
    }

    pub async fn trace(&self, path: &str, filter: &TraceFilter) -> Result<CityTrace, String> {
        let digits = filter.since.trim_end_matches(['m', 'h']);
        let is_time = filter.since.len() == digits.len() + 1
            && digits.len() <= 4
            && digits.parse::<u16>().is_ok();
        if !is_time || !filter.agent.as_deref().is_none_or(is_selector) {
            return Err("Choose a time and an agent for the trace.".into());
        }
        let city = self.open(path).await?;
        let since = format!("--since={}", filter.since);
        let agent = filter
            .agent
            .as_ref()
            .map(|name| format!("--template={name}"));
        let mut show = vec!["trace", "show", "--json", since.as_str()];
        show.extend(agent.as_deref());
        let (status, shown) = tokio::join!(
            city.ask(&["trace", "status", "--json"], TRACE_TIMEOUT, MAX_TRACE),
            city.ask(&show, TRACE_TIMEOUT, MAX_TRACE),
        );
        let (status, shown) = (status?, shown?);
        for answer in [&status, &shown] {
            if answer.get("ok").is_some() && !flag(answer, "ok") {
                let reason = answer.get("error").and_then(|error| text(error, "message"));
                return Err(reason.unwrap_or_else(|| "The trace could not be read.".into()));
            }
        }
        let all = list(&shown, "records");
        let (records, total) = records(all, filter);
        let mut gather = Gather::new(&city);
        gather.take(Answer::Cli(Value::Null));
        Ok(CityTrace {
            info: gather.finish(&city),
            traced: traced(&status),
            records,
            total,
            kinds: counts(all, "record_type"),
            reasons: counts(all, "reason_code"),
        })
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::gascity::LocalTools;
    use std::os::unix::fs::PermissionsExt;

    /// Answers of gc 1.5.3, shortened, and a log of what was asked.
    const GC: &str = r#"#!/bin/sh
case "$*" in version*) echo '{"ok":true,"version":"1.5.3"}'; exit;; supervisor*) echo '{"ok":true,"running":false}'; exit;; esac
echo "$*" >> "$(dirname "$0")/asked"
case "$*" in
*--check=nothing*) echo '{"ok":false,"error":{"message":"unknown check \"nothing\""}}'; exit 1;;
*doctor*) echo '{"ok":false,"passed":1,"failed":1,"results":[{"name":"city-structure","status":"ok","message":"fine"},{"name":"packv2-import-state","status":"warning","message":"old","fix_hint":"run gc import install"},{"name":"dolt-identity","status":"error","severity":"blocking","message":"no name","details":["user.name"]},{"name":"new","status":"skipped"}]}'; exit 1;;
*"trace status"*) echo '{"ok":true,"active_arms":[{"scope_type":"template","scope_value":"mayor","source":"manual","level":"detail","expires_at":"2026-12-24T18:53:06Z"}]}';;
*"trace show"*) echo '{"ok":true,"count":3,"records":[{"record_type":"cycle_start","ts":"2026-12-24T18:10:00Z"},{"record_type":"decision","ts":"2026-12-24T18:10:01Z","template":"mayor","reason_code":"wake","outcome_code":"applied"},{"record_type":"decision","ts":"2026-12-24T18:10:02Z","template":"mayor","reason_code":"no_demand","outcome_code":"skipped"}]}';;
esac
"#;

    fn city() -> (tempfile::TempDir, GasCity, String) {
        let temp = tempfile::tempdir().unwrap();
        let at = |name: &str| temp.path().join(name);
        std::fs::create_dir(at("city")).unwrap();
        std::fs::create_dir(at("home")).unwrap();
        std::fs::write(at("home/supervisor.toml"), "[supervisor]\nport = 1\n").unwrap();
        std::fs::write(at("city/city.toml"), "[workspace]\nname = \"c\"\n").unwrap();
        std::fs::write(at("gc"), GC).unwrap();
        std::fs::set_permissions(at("gc"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let gas = GasCity::new(LocalTools {
            gc_home: Some(at("home")),
            gc: Some(at("gc")),
        });
        let path = at("city").to_string_lossy().into_owned();
        (temp, gas, path)
    }

    #[tokio::test]
    async fn the_doctor_works_for_a_city_that_is_off_and_lists_problems_first() {
        let (temp, gas, path) = city();
        let found = gas.check_city(&path, &[]).await.unwrap();
        let names: Vec<_> = found
            .checks
            .iter()
            .map(|check| check.name.as_str())
            .collect();
        let order = [
            "dolt-identity",
            "packv2-import-state",
            "new",
            "city-structure",
        ];
        assert_eq!(names, order);
        assert_eq!(found.checks[0].details, ["user.name"]);
        assert_eq!(
            found.checks[1].hint.as_deref(),
            Some("run gc import install")
        );
        assert_eq!(found.passed, 1);

        let only = ["dolt-identity".to_owned()];
        gas.check_city(&path, &only).await.unwrap();
        let asked = std::fs::read_to_string(temp.path().join("asked")).unwrap();
        assert!(
            asked.ends_with("doctor --json --check=dolt-identity\n"),
            "{asked}"
        );
        let unknown = gas.check_city(&path, &["nothing".into()]).await;
        assert!(unknown.unwrap_err().contains("unknown check"));
        assert!(gas.check_city(&path, &["a,b".into()]).await.is_err());
    }

    #[tokio::test]
    async fn a_trace_is_filtered_and_says_until_when_it_is_recorded() {
        let (temp, gas, path) = city();
        let mut filter = TraceFilter {
            since: "15m".into(),
            agent: Some("mayor".into()),
            ..TraceFilter::default()
        };
        let trace = gas.trace(&path, &filter).await.unwrap();
        assert_eq!(trace.total, 3);
        assert_eq!(trace.records[0].reason.as_deref(), Some("no_demand"));
        assert_eq!(
            (trace.kinds[0].name.as_str(), trace.kinds[0].count),
            ("decision", 2)
        );
        assert!(trace.traced[0].ends_at.is_some() && !trace.traced[0].is_automatic);
        let asked = std::fs::read_to_string(temp.path().join("asked")).unwrap();
        assert!(asked.contains("trace show --json --since=15m --template=mayor"));

        filter.reason = Some("wake".into());
        let trace = gas.trace(&path, &filter).await.unwrap();
        // The other reasons stay to choose from.
        assert_eq!((trace.total, trace.reasons.len()), (1, 2));
        for since in ["", "m", "1d", "-1h", "1h --city=/x"] {
            filter.since = since.into();
            assert!(gas.trace(&path, &filter).await.is_err(), "{since}");
        }
    }
}
