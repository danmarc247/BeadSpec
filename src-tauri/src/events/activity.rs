use crate::db::pool::ProjectRegistry;
use crate::ruflo::{key_part, Ruflo};
use crate::settings::AppSettings;
use chrono::{DateTime, Utc};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter, Runtime, State};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ActivityEvent {
    pub id: String,
    pub ts: String,
    pub kind: String,
    pub source: String,
    pub summary: String,
    pub detail: String,
    pub correlation_id: Option<String>,
}

#[derive(Default)]
struct RingState {
    events: VecDeque<(Option<i64>, ActivityEvent)>,
    ids: HashSet<String>,
}

#[derive(Default)]
pub struct ActivityRingBuffer {
    state: Mutex<RingState>,
}

impl ActivityRingBuffer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push(&self, event: ActivityEvent) {
        let horizon_epoch = Utc::now().timestamp() - 7 * 24 * 60 * 60;
        let ts = parse_ts(&event.ts).map(|dt| dt.timestamp());
        if ts.is_some_and(|epoch| epoch < horizon_epoch) {
            return;
        }
        let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if !guard.ids.insert(event.id.clone()) {
            return;
        }
        guard.events.push_back((ts, event));
        while guard.events.len() > 5000 {
            if let Some((_, dropped)) = guard.events.pop_front() {
                guard.ids.remove(&dropped.id);
            }
        }
        while let Some((front_ts, _)) = guard.events.front() {
            if front_ts.is_some_and(|epoch| epoch < horizon_epoch) {
                if let Some((_, dropped)) = guard.events.pop_front() {
                    guard.ids.remove(&dropped.id);
                }
            } else {
                break;
            }
        }
    }

    pub fn since(&self, since_ts: Option<DateTime<Utc>>, limit: usize) -> Vec<ActivityEvent> {
        let horizon = Utc::now().timestamp() - 7 * 24 * 60 * 60;
        let since_epoch = since_ts.map(|dt| dt.timestamp());
        let guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let mut refs: Vec<&ActivityEvent> = guard
            .events
            .iter()
            .filter(|(epoch, _)| epoch.map(|e| e >= horizon).unwrap_or(true))
            .filter(|(epoch, event)| match (since_ts, since_epoch, epoch) {
                (Some(_), Some(se), Some(e)) if *e < se => false,
                (Some(_), Some(se), Some(e)) if *e > se => true,
                (Some(since), _, Some(_)) => {
                    parse_ts(&event.ts).map(|ts| ts > since).unwrap_or(false)
                }
                (Some(_), _, None) => false,
                (None, _, _) => true,
            })
            .map(|(_, event)| event)
            .collect();
        refs.sort_by(|a, b| b.ts.cmp(&a.ts));
        refs.truncate(limit);
        refs.into_iter().cloned().collect()
    }
}

static RING: OnceLock<ActivityRingBuffer> = OnceLock::new();
static STARTED_PROJECTS: OnceLock<Mutex<HashMap<String, tokio::task::AbortHandle>>> =
    OnceLock::new();

fn ring() -> &'static ActivityRingBuffer {
    RING.get_or_init(ActivityRingBuffer::new)
}

fn parse_ts(ts: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(ts)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}

fn merge_recent_events(
    live_events: Vec<ActivityEvent>,
    history_events: Vec<ActivityEvent>,
    since_ts: Option<DateTime<Utc>>,
    limit: usize,
) -> Vec<ActivityEvent> {
    let mut seen = HashSet::new();
    let mut merged = Vec::new();

    for event in live_events.into_iter().chain(history_events) {
        if since_ts
            .map(|since| parse_ts(&event.ts).map(|ts| ts <= since).unwrap_or(true))
            .unwrap_or(false)
        {
            continue;
        }
        if seen.insert(event.id.clone()) {
            merged.push(event);
        }
    }

    merged.sort_by(|a, b| b.ts.cmp(&a.ts));
    merged.truncate(limit);
    merged
}

static PROJECT_RINGS: OnceLock<Mutex<HashMap<String, Arc<ActivityRingBuffer>>>> = OnceLock::new();
fn project_ring(project: &str) -> Arc<ActivityRingBuffer> {
    PROJECT_RINGS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .entry(project.into())
        .or_insert_with(|| Arc::new(ActivityRingBuffer::new()))
        .clone()
}
fn activity_channel(project: &str) -> String {
    let identity: String = project
        .as_bytes()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("workflow:activity:{identity}")
}
pub fn emit_project_event<R: Runtime>(handle: &AppHandle<R>, project: &str, event: ActivityEvent) {
    project_ring(project).push(event.clone());
    handle.emit(&activity_channel(project), event).ok();
}
pub fn retain_project_event(project: &str, event: ActivityEvent) {
    project_ring(project).push(event);
}
pub fn emit_event(handle: &AppHandle, event: ActivityEvent) {
    if let Ok(detail) = serde_json::from_str::<Value>(&event.detail) {
        if let Some(project) = detail.get("project_dir").and_then(Value::as_str) {
            emit_project_event(handle, project, event);
            return;
        }
    }
    // Native global producers have no project identity; Beads journal events use the scoped emitter.
    ring().push(event.clone());
    handle.emit("workflow:activity", event).ok();
}

pub fn start_all_sources(handle: AppHandle, project_dir: String) {
    let project_dir = crate::db::pool::canonical_path(&project_dir).unwrap_or(project_dir);
    let started = STARTED_PROJECTS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = started.lock().unwrap_or_else(|e| e.into_inner());
    if guard.contains_key(&project_dir) {
        return;
    }

    let dir = project_dir.clone();
    let task = tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(2)).await;
        start_gitnexus_source(handle, PathBuf::from(dir)).await;
    });
    guard.insert(project_dir, task.abort_handle());
}

pub fn stop_project_sources(project_dir: &str) {
    let canonical =
        crate::db::pool::canonical_path(project_dir).unwrap_or_else(|_| project_dir.to_string());
    if let Some(started) = STARTED_PROJECTS.get() {
        let mut guard = started.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(handle) = guard.remove(&canonical) {
            handle.abort();
        }
        if canonical != project_dir {
            if let Some(handle) = guard.remove(project_dir) {
                handle.abort();
            }
        }
    }
    if let Some(rings) = PROJECT_RINGS.get() {
        let mut guard = rings.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(project_dir);
        if canonical != project_dir {
            guard.remove(&canonical);
        }
    }
    if let Some(seen) = SEEN.get() {
        let mut guard = seen.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(project_dir);
        if canonical != project_dir {
            guard.remove(&canonical);
        }
    }
}

/// Report index builds, including those started in a terminal.
async fn start_gitnexus_source(handle: AppHandle, project_dir: PathBuf) {
    let text = project_dir.to_string_lossy();
    if text.starts_with("ssh://") || crate::wsl::WslWorkspace::is_wsl_path(&text) {
        return;
    }
    let mut seen = None::<SystemTime>;
    let mut interval = tokio::time::interval(Duration::from_secs(10));
    loop {
        interval.tick().await;
        let Some((modified, indexed_at)) = crate::gitnexus::index::last_indexed(&project_dir, seen)
        else {
            continue;
        };
        seen = Some(modified);
        emit_event(
            &handle,
            ActivityEvent {
                id: format!("gitnexus:index_refreshed:{indexed_at}"),
                ts: indexed_at,
                kind: "gitnexus.index_refreshed".into(),
                source: "gitnexus".into(),
                summary: "GitNexus index refreshed".into(),
                detail: json!({ "project_dir": project_dir }).to_string(),
                correlation_id: None,
            },
        );
    }
}

/// Events that were read before, per project. The lock also keeps two reads from overlapping.
type SeenEvents = Arc<tokio::sync::Mutex<HashSet<String>>>;

static SEEN: OnceLock<Mutex<HashMap<String, SeenEvents>>> = OnceLock::new();

fn seen_events(project: &str) -> SeenEvents {
    let mut projects = SEEN
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    projects.entry(project.into()).or_default().clone()
}

/// The kind and the time in seconds, if the key belongs to an event.
fn event_key(key: &str) -> Option<(&str, i64)> {
    if key_part(key, "type").is_some_and(|name| name != "event") {
        return None;
    }
    Some((key_part(key, "kind")?, key_part(key, "ts")?.parse().ok()?))
}

/// Events of the last week that hooks stored as notes since the last call.
async fn new_ruflo_events(ruflo: &Ruflo, seen: &SeenEvents) -> Result<Vec<ActivityEvent>, String> {
    let Ok(mut seen) = seen.try_lock() else {
        return Ok(Vec::new());
    };
    let horizon = Utc::now().timestamp() - 7 * 24 * 60 * 60;
    let notes = ruflo
        .notes_with_text(500, |entry| {
            !seen.contains(&entry.key) && event_key(&entry.key).is_some_and(|(_, ts)| ts >= horizon)
        })
        .await?;
    let mut events = Vec::new();
    for (entry, text) in notes {
        events.extend(parse_memory_event(&entry.key, &text));
        seen.insert(entry.key);
    }
    events.sort_by_key(|(ts, _)| *ts);
    Ok(events.into_iter().map(|(_, event)| event).collect())
}

/// Adds new events from Ruflo notes to the activity of a project. The Activity view calls this
/// while it is on screen, so nothing runs for hidden windows and closed projects.
#[tauri::command]
pub async fn read_ruflo_events(
    handle: AppHandle,
    project_path: String,
    settings: State<'_, Arc<Mutex<AppSettings>>>,
) -> Result<(), String> {
    let ruflo = Ruflo::for_project(&project_path, &settings)?;
    for event in new_ruflo_events(&ruflo, &seen_events(&project_path)).await? {
        emit_project_event(&handle, &project_path, event);
    }
    Ok(())
}

fn parse_memory_event(key: &str, value: &str) -> Option<(i64, ActivityEvent)> {
    let (kind, ts) = event_key(key)?;
    let kind = kind.to_owned();
    let value_json = serde_json::from_str::<Value>(value).ok()?;
    let summary = value_json
        .get("summary")
        .and_then(Value::as_str)
        .unwrap_or(&kind)
        .to_string();
    let detail = value_json
        .get("detail")
        .cloned()
        .unwrap_or(Value::Null)
        .to_string();
    let correlation_id = value_json
        .get("correlation_id")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let dt = DateTime::<Utc>::from_timestamp(ts, 0)?;
    Some((
        ts,
        ActivityEvent {
            id: format!("ruflo:{kind}:{ts}"),
            ts: dt.to_rfc3339(),
            kind,
            source: "hook".into(),
            summary,
            detail,
            correlation_id,
        },
    ))
}

#[tauri::command]
pub async fn list_recent_events(
    handle: AppHandle,
    project_path: String,
    limit: u32,
    since_ts: Option<String>,
    _registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<ActivityEvent>, String> {
    start_all_sources(handle, project_path.clone());
    let since = match since_ts {
        Some(ts) if !ts.is_empty() => Some(
            DateTime::parse_from_rfc3339(&ts)
                .map_err(|e| format!("invalid since_ts: {e}"))?
                .with_timezone(&Utc),
        ),
        _ => None,
    };
    let limit = limit.min(1000) as usize;
    let live_events = ring().since(since, limit);
    let history_events = project_ring(&project_path).since(since, limit);
    Ok(merge_recent_events(
        live_events,
        history_events,
        since,
        limit,
    ))
}

#[cfg(test)]
fn format_ts(epoch: i64) -> String {
    let st = std::time::UNIX_EPOCH + std::time::Duration::from_secs(epoch.max(0) as u64);
    let dt: DateTime<Utc> = st.into();
    dt.to_rfc3339()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quiet_buffer_expires_events_on_reads() {
        let buffer = ActivityRingBuffer::new();
        let old = event(1, Utc::now() - Duration::from_secs(8 * 24 * 60 * 60));
        let ts = parse_ts(&old.ts).map(|dt| dt.timestamp());
        let mut guard = buffer.state.lock().unwrap();
        guard.ids.insert(old.id.clone());
        guard.events.push_back((ts, old));
        drop(guard);
        assert!(buffer.since(None, 10).is_empty());
    }
    #[test]
    fn scoped_channels_encode_paths_without_invalid_event_characters() {
        assert_eq!(activity_channel("/one"), "workflow:activity:2f6f6e65");
        assert!(activity_channel("/my project/.worktrees/é")
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_:/-".contains(c)));
        assert_ne!(activity_channel("/one"), activity_channel("/two"));
    }
    fn event(id: usize, ts: DateTime<Utc>) -> ActivityEvent {
        ActivityEvent {
            id: id.to_string(),
            ts: ts.to_rfc3339(),
            kind: "test".into(),
            source: "hook".into(),
            summary: "summary".into(),
            detail: json!({}).to_string(),
            correlation_id: None,
        }
    }

    #[test]
    fn ring_horizon_and_since() {
        let ring = ActivityRingBuffer::new();
        let now = Utc::now();
        ring.push(event(
            1,
            DateTime::parse_from_rfc3339(&format_ts(now.timestamp() - 8 * 24 * 60 * 60))
                .unwrap()
                .with_timezone(&Utc),
        ));
        ring.push(event(2, now));
        assert_eq!(ring.since(None, 10).len(), 1);
        assert!(ring
            .since(
                Some(
                    DateTime::parse_from_rfc3339(&format_ts(now.timestamp() + 1))
                        .unwrap()
                        .with_timezone(&Utc)
                ),
                10
            )
            .is_empty());
    }

    #[test]
    fn ring_cap() {
        let ring = ActivityRingBuffer::new();
        let now = Utc::now();
        for i in 0..5001 {
            ring.push(event(i, now));
        }
        assert_eq!(ring.since(None, 6000).len(), 5000);
    }

    #[test]
    fn merge_recent_events_adds_history_backfill_and_dedupes() {
        let now = Utc::now();
        let live = event(1, now);
        let duplicate = event(1, now);
        let older_history = ActivityEvent {
            id: "bd:comment:2".into(),
            ts: DateTime::parse_from_rfc3339(&format_ts(now.timestamp() - 60))
                .unwrap()
                .with_timezone(&Utc)
                .to_rfc3339(),
            kind: "bd.comment".into(),
            source: "bd".into(),
            summary: "Comment on BEADSPEC-1".into(),
            detail: json!({ "issue_id": "BEADSPEC-1" }).to_string(),
            correlation_id: Some("BEADSPEC-1".into()),
        };

        let merged = merge_recent_events(vec![live], vec![duplicate, older_history], None, 10);

        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].id, "1");
        assert_eq!(merged[1].id, "bd:comment:2");
    }

    #[test]
    fn memory_event_parses_and_malformed_skips() {
        let parsed = parse_memory_event(
            "branch:test|type:event|kind:hook.demo|ts:10",
            r#"{"summary":"demo","detail":{"ok":true},"correlation_id":"BEADSPEC-1"}"#,
        )
        .unwrap()
        .1;
        assert_eq!(parsed.kind, "hook.demo");
        assert_eq!(parsed.summary, "demo");
        assert_eq!(parsed.correlation_id.as_deref(), Some("BEADSPEC-1"));
        assert!(parse_memory_event("type:event|kind:hook.demo|ts:10", "{not-json").is_none());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn new_events_are_read_once_and_never_twice_at_a_time() {
        let fake = crate::ruflo::fake::FakeRuflo::new();
        let now = Utc::now().timestamp();
        let recent = format!("branch:main,type:event,kind:hook.demo,ts:{now}");
        let broken = format!("type:event|kind:hook.broken|ts:{now}");
        fake.notes(&[
            (&recent, r#"{"summary":"Demo"}"#),
            (&broken, "not json"),
            ("type:event|kind:hook.old|ts:10", "{}"),
            ("type:note", "A note"),
        ]);
        let seen = SeenEvents::default();
        let events = new_ruflo_events(&fake.ruflo, &seen).await.unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].summary, "Demo");

        // Nothing new: one call for the list, none for texts.
        let before = fake.calls().len();
        assert!(new_ruflo_events(&fake.ruflo, &seen)
            .await
            .unwrap()
            .is_empty());
        assert_eq!(fake.calls().len(), before + 1);

        let _running = seen.lock().await;
        assert!(new_ruflo_events(&fake.ruflo, &seen)
            .await
            .unwrap()
            .is_empty());
        assert_eq!(fake.calls().len(), before + 1);
    }

    #[test]
    fn since_uses_precomputed_epoch_and_preserves_subsecond_ordering() {
        let ring = ActivityRingBuffer::new();
        let base = Utc::now();
        let sec = DateTime::<Utc>::from_timestamp(base.timestamp(), 200_000_000).unwrap();
        let earlier_sec = DateTime::<Utc>::from_timestamp(base.timestamp() - 5, 0).unwrap();
        let same_sec_after =
            DateTime::<Utc>::from_timestamp(base.timestamp(), 800_000_000).unwrap();
        let later_sec = DateTime::<Utc>::from_timestamp(base.timestamp() + 2, 0).unwrap();

        ring.push(event(1, earlier_sec));
        ring.push(event(2, sec));
        ring.push(event(3, same_sec_after));
        ring.push(event(4, later_sec));

        let got = ring.since(Some(sec), 10);
        let ids: Vec<&str> = got.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["4", "3"]);
    }

    #[test]
    fn stop_project_sources_evicts_rings_and_seen_sets() {
        let project = format!(
            "/beadspec-test-evict-{}",
            Utc::now().timestamp_nanos_opt().unwrap_or_default()
        );
        retain_project_event(&project, event(1, Utc::now()));
        let _ = seen_events(&project);
        assert!(PROJECT_RINGS
            .get()
            .unwrap()
            .lock()
            .unwrap()
            .contains_key(&project));
        assert!(SEEN.get().unwrap().lock().unwrap().contains_key(&project));

        stop_project_sources(&project);

        assert!(!PROJECT_RINGS
            .get()
            .unwrap()
            .lock()
            .unwrap()
            .contains_key(&project));
        assert!(!SEEN.get().unwrap().lock().unwrap().contains_key(&project));
    }
}
