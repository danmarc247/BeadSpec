//! Journal-driven Beads refresh, with periodic reconciliation for unjournaled changes.
use super::sse::SseParser;
use crate::bd::api::{
    BeadsDataSource, EventsPage, FeedError, JournalCursor, JournalRecord, LiveUpdateMode,
};
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::openspec::reconcile_tasks_checkboxes_from_snapshot;
use crate::events::activity::{emit_project_event, retain_project_event, ActivityEvent};
use crate::openspec_tasks::linked_change;
use crate::settings::read_settings;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, serde::Serialize)]
pub struct TasksChangedPayload {
    pub project: String,
    pub task_ids: Vec<String>,
}
#[derive(Clone, serde::Serialize)]
pub struct TaskListChangedPayload {
    pub project: String,
}
pub struct BeadsSync {
    source: BeadsDataSource,
    app: AppHandle,
    ticks: PlanTicks,
}

/// Ticks the tasks of OpenSpec plans whose issues are finished. Views ask for differences
/// themselves, with `list_plan_differences`.
struct PlanTicks {
    data_dir: Option<PathBuf>,
    /// The revision of the issues that all plans agree with.
    done: Mutex<Option<u32>>,
}

impl PlanTicks {
    fn new(data_dir: Option<PathBuf>) -> Self {
        Self {
            data_dir,
            done: Mutex::new(None),
        }
    }

    /// `only` names the plans of the issues that changed since `previous`. All plans are read when
    /// earlier changes are missing, for example because OpenSpec was off. While it is off, or
    /// when the settings cannot be read, nothing is written.
    async fn follow(
        &self,
        project_path: &str,
        snapshot: &IssueSnapshot,
        only: Option<(Option<u32>, &HashSet<String>)>,
    ) {
        let done = *self.done.lock().unwrap_or_else(|error| error.into_inner());
        if done == Some(snapshot.revision) {
            return;
        }
        let is_on = self
            .data_dir
            .as_deref()
            .and_then(read_settings)
            .is_some_and(|settings| settings.openspec_is_on());
        if !is_on {
            return;
        }
        let only = only
            .filter(|(previous, _)| done.is_some() && done == *previous)
            .map(|(_, changes)| changes);
        if only.is_none_or(|changes| !changes.is_empty()) {
            let report =
                reconcile_tasks_checkboxes_from_snapshot(project_path, snapshot, only).await;
            for error in &report.errors {
                crate::app_log::warn(&format!("OpenSpec task sync ({project_path}): {error}"));
            }
        }
        *self.done.lock().unwrap_or_else(|error| error.into_inner()) = Some(snapshot.revision);
    }
}
pub struct PollHandle {
    running: Arc<AtomicBool>,
}
impl PollHandle {
    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }
}
impl BeadsSync {
    pub fn new(source: BeadsDataSource, app: AppHandle) -> Self {
        let ticks = PlanTicks::new(app.path().app_data_dir().ok());
        Self { source, app, ticks }
    }
    pub fn start(self) -> PollHandle {
        let running = Arc::new(AtomicBool::new(true));
        let handle = PollHandle {
            running: running.clone(),
        };
        tauri::async_runtime::spawn(async move {
            let mut checkpoint = 0;
            let mut anchor = None;
            let mut baseline = false;
            let mut last_revision: Option<u32> = None;
            let mut next_reconcile = tokio::time::Instant::now();
            while running.load(Ordering::SeqCst) {
                let enabled = self.source.status().await.journal_enabled;
                if !enabled {
                    self.source.stop_following_journal();
                    self.mode(LiveUpdateMode::Disabled, None).await;
                    if tokio::time::Instant::now() >= next_reconcile {
                        let _ = self.source.refresh_journal_status().await;
                        self.reconcile(&mut last_revision).await;
                        next_reconcile = tokio::time::Instant::now() + Duration::from_secs(30);
                    }
                    tokio::time::sleep(Duration::from_secs(1)).await;
                    continue;
                }
                if !baseline {
                    self.source.stop_following_journal();
                    match self.bootstrap(&mut last_revision).await {
                        Ok((head, last)) => {
                            checkpoint = head;
                            anchor = last;
                            baseline = true;
                            next_reconcile = tokio::time::Instant::now() + Duration::from_secs(30);
                        }
                        Err(error) => {
                            self.mode(LiveUpdateMode::Reconnecting, Some(error)).await;
                            self.reconcile(&mut last_revision).await;
                            tokio::time::sleep(Duration::from_secs(2)).await;
                            continue;
                        }
                    }
                }
                if tokio::time::Instant::now() >= next_reconcile {
                    let _ = self.source.refresh_journal_status().await;
                    self.reconcile(&mut last_revision).await;
                    next_reconcile = tokio::time::Instant::now() + Duration::from_secs(30);
                    if !self.source.status().await.journal_enabled {
                        self.source.stop_following_journal();
                        baseline = false;
                        continue;
                    }
                    if self.source.is_http()
                        && !self
                            .http_checkpoint_valid(checkpoint, anchor.as_ref())
                            .await
                    {
                        self.source.stop_following_journal();
                        baseline = false;
                        continue;
                    }
                    if !self.source.follows_journal() {
                        let cursor = JournalCursor {
                            seq: checkpoint,
                            last: anchor.clone(),
                        };
                        self.source.follow_journal(&cursor).await;
                    }
                }
                if self.source.is_http() {
                    match self.source.open_event_stream(checkpoint).await {
                        Ok(mut response) => {
                            self.mode(LiveUpdateMode::Streaming, None).await;
                            let mut parser = SseParser::default();
                            loop {
                                if !running.load(Ordering::SeqCst) {
                                    break;
                                }
                                let chunk = tokio::select! {
                                    chunk=response.chunk()=>chunk,
                                    _=tokio::time::sleep_until(next_reconcile)=>{
                                        self.reconcile(&mut last_revision).await;
                                        next_reconcile=tokio::time::Instant::now()+Duration::from_secs(30);
                                        if !self.http_checkpoint_valid(checkpoint,anchor.as_ref()).await {
                                            self.source.stop_following_journal();
                                            baseline=false;
                                            break;
                                        }
                                        continue;
                                    },
                                    _=tokio::time::sleep(Duration::from_millis(250))=>{continue;}
                                };
                                let frames = match chunk {
                                    Ok(Some(chunk)) => parser.push(&chunk),
                                    Ok(None) => break,
                                    Err(error) => Err(error.to_string()),
                                };
                                let frames = match frames {
                                    Ok(frames) => frames,
                                    Err(error) => {
                                        self.mode(LiveUpdateMode::Reconnecting, Some(error)).await;
                                        self.source.stop_following_journal();
                                        baseline = false;
                                        break;
                                    }
                                };
                                let mut malformed = false;
                                let mut batch = Vec::new();
                                for frame in frames {
                                    if frame.event.as_deref() == Some("truncated") {
                                        self.source.stop_following_journal();
                                        baseline = false;
                                        malformed = true;
                                        break;
                                    }
                                    match serde_json::from_str::<JournalRecord>(&frame.data) {
                                        Ok(record) if record.seq > checkpoint => {
                                            checkpoint = record.seq;
                                            anchor = Some(record.clone());
                                            batch.push(record);
                                        }
                                        Ok(_) => {}
                                        Err(_) => {
                                            self.source.stop_following_journal();
                                            baseline = false;
                                            malformed = true;
                                            break;
                                        }
                                    }
                                }
                                if !batch.is_empty() {
                                    self.process_live_batch(&batch, &mut last_revision).await;
                                } else if !malformed {
                                    let cursor = JournalCursor {
                                        seq: checkpoint,
                                        last: anchor.clone(),
                                    };
                                    self.source.journal_is_quiet(&cursor);
                                }
                                if malformed {
                                    break;
                                }
                            }
                        }
                        Err(FeedError::Truncated { .. }) => {
                            self.source.stop_following_journal();
                            baseline = false;
                        }
                        Err(FeedError::Disabled) => {
                            self.source.stop_following_journal();
                            self.source.set_journal_enabled(false).await;
                            baseline = false;
                        }
                        Err(error) => {
                            self.mode(LiveUpdateMode::Polling, Some(error.to_string()))
                                .await;
                            match self.http_drain(checkpoint, true, &mut last_revision).await {
                                Ok((head, last)) => {
                                    checkpoint = head;
                                    if last.is_some() {
                                        anchor = last;
                                    } else {
                                        let cursor = JournalCursor {
                                            seq: checkpoint,
                                            last: anchor.clone(),
                                        };
                                        self.source.journal_is_quiet(&cursor);
                                    }
                                }
                                Err(FeedError::Truncated { .. }) => {
                                    self.source.stop_following_journal();
                                    baseline = false;
                                }
                                Err(FeedError::Disabled) => {
                                    self.source.stop_following_journal();
                                    self.source.set_journal_enabled(false).await;
                                    baseline = false;
                                }
                                Err(_) => {
                                    self.reconcile(&mut last_revision).await;
                                }
                            }
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(1)).await;
                } else {
                    self.mode(LiveUpdateMode::Polling, None).await;
                    // A CLI tail above a reset head is silently empty. Verify the retained anchor.
                    if let Some(last) = &anchor {
                        match self.cli_records(last.seq.saturating_sub(1), 1).await {
                            Ok(records)
                                if records
                                    .first()
                                    .map(|record| serde_json::to_value(record).ok())
                                    == Some(serde_json::to_value(last).ok()) => {}
                            _ => {
                                self.source.stop_following_journal();
                                baseline = false;
                                continue;
                            }
                        }
                    }
                    match self.cli_drain(checkpoint, true, &mut last_revision).await {
                        Ok((head, last)) => {
                            checkpoint = head;
                            if last.is_some() {
                                anchor = last;
                            } else {
                                let cursor = JournalCursor {
                                    seq: checkpoint,
                                    last: anchor.clone(),
                                };
                                self.source.journal_is_quiet(&cursor);
                            }
                        }
                        Err(error) => {
                            self.mode(LiveUpdateMode::Reconnecting, Some(error)).await;
                            self.source.stop_following_journal();
                            baseline = false;
                            self.reconcile(&mut last_revision).await;
                        }
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
            self.source.stop_following_journal();
        });
        handle
    }
    async fn mode(&self, mode: LiveUpdateMode, reason: Option<String>) {
        self.source.set_sync_mode(mode, reason).await;
        self.app
            .emit("project_backend_status_changed", self.source.status().await)
            .ok();
    }
    fn emit_list_changed(&self) {
        self.app
            .emit(
                "task_list_changed",
                TaskListChangedPayload {
                    project: self.source.project_path.clone(),
                },
            )
            .ok();
    }
    async fn reconcile(&self, last_revision: &mut Option<u32>) {
        self.app
            .emit("project_backend_status_changed", self.source.status().await)
            .ok();
        let Ok(snapshot) = self.source.check_for_changes().await else {
            return;
        };
        let changed = last_revision.is_some_and(|prev| prev != snapshot.revision);
        let initial_changed = last_revision.is_none()
            && self
                .source
                .first_revision()
                .is_some_and(|first| first != snapshot.revision);
        self.ticks
            .follow(&self.source.project_path, &snapshot, None)
            .await;
        *last_revision = Some(snapshot.revision);
        if changed || initial_changed {
            self.emit_list_changed();
        }
    }
    async fn bootstrap(
        &self,
        last_revision: &mut Option<u32>,
    ) -> Result<(i64, Option<JournalRecord>), String> {
        let (head, anchor) = if self.source.is_http() {
            let (head, records) =
                load_http_history(|since, limit| self.source.events_page(since, limit)).await?;
            for record in &records {
                self.retain_record(record);
            }
            (head, records.last().cloned())
        } else {
            self.cli_drain(0, false, last_revision).await?
        };
        let snapshot = self.source.snapshot().await?;
        let cursor = JournalCursor {
            seq: head,
            last: anchor.clone(),
        };
        self.source.follow_journal(&cursor).await;
        let changed = last_revision.is_some_and(|prev| prev != snapshot.revision);
        *last_revision = Some(snapshot.revision);
        if changed {
            self.emit_list_changed();
        }
        Ok((head, anchor))
    }
    async fn http_checkpoint_valid(&self, checkpoint: i64, anchor: Option<&JournalRecord>) -> bool {
        if let Ok(page) = self.source.events_page(i64::MAX, 1).await {
            if page.head < checkpoint {
                return false;
            }
        }
        if let Some(last) = anchor {
            match self.source.events_page(last.seq.saturating_sub(1), 1).await {
                Ok(page) => {
                    if page.records.first() != Some(last) {
                        return false;
                    }
                }
                Err(FeedError::Truncated { .. }) => return false,
                _ => {}
            }
        }
        true
    }
    async fn http_drain(
        &self,
        mut since: i64,
        live: bool,
        last_revision: &mut Option<u32>,
    ) -> Result<(i64, Option<JournalRecord>), FeedError> {
        let mut last = None;
        let mut live_batch = Vec::new();
        for _ in 0..100 {
            let page = self.source.events_page(since, 1000).await?;
            if page.head < since {
                return Err(FeedError::Truncated {
                    floor: 0,
                    head: page.head,
                });
            }
            if page.records.is_empty() {
                break;
            }
            for record in page.records {
                if record.seq > since {
                    since = record.seq;
                    last = Some(record.clone());
                    if live {
                        live_batch.push(record);
                    } else {
                        self.retain_record(&record);
                    }
                }
            }
        }
        if !live_batch.is_empty() {
            self.process_live_batch(&live_batch, last_revision).await;
        }
        Ok((since, last))
    }
    async fn cli_records(&self, since: i64, limit: u32) -> Result<Vec<JournalRecord>, String> {
        let since = since.to_string();
        let limit = limit.to_string();
        let output = self
            .source
            .run_cli(&[
                "events", "tail", "--since", &since, "--limit", &limit, "--json",
            ])
            .await?;
        output
            .lines()
            .filter(|line| !line.trim().is_empty())
            .map(|line| {
                serde_json::from_str(line).map_err(|e| format!("Invalid journal record: {e}"))
            })
            .collect()
    }
    async fn cli_drain(
        &self,
        mut since: i64,
        live: bool,
        last_revision: &mut Option<u32>,
    ) -> Result<(i64, Option<JournalRecord>), String> {
        let mut last = None;
        let mut live_batch = Vec::new();
        for _ in 0..100 {
            let records = match self.cli_records(since, 1000).await {
                Ok(records) => records,
                Err(error) if !live => {
                    if let Some(window) = truncated_window(&error) {
                        since = window.0.saturating_sub(1);
                        continue;
                    }
                    return Err(error);
                }
                Err(error) => return Err(error),
            };
            if records.is_empty() {
                break;
            }
            for record in records {
                if record.seq > since {
                    since = record.seq;
                    last = Some(record.clone());
                    if live {
                        live_batch.push(record);
                    } else {
                        self.retain_record(&record);
                    }
                }
            }
        }
        if !live_batch.is_empty() {
            self.process_live_batch(&live_batch, last_revision).await;
        }
        Ok((since, last))
    }
    fn activity_event(record: &JournalRecord) -> ActivityEvent {
        ActivityEvent {
            id: format!("bd:journal:{}:{}:{}", record.seq, record.ts, record.op),
            ts: record.ts.clone(),
            kind: format!("bd.{}", record.op),
            source: "bd".into(),
            summary: format!("Issue {}: {}", record.issue_id, record.op),
            detail: serde_json::to_string(record).unwrap_or_default(),
            correlation_id: Some(record.issue_id.clone()),
        }
    }
    fn retain_record(&self, record: &JournalRecord) {
        retain_project_event(&self.source.project_path, Self::activity_event(record));
    }
    async fn process_live_batch(&self, records: &[JournalRecord], last_revision: &mut Option<u32>) {
        let mut task_ids = Vec::new();
        let mut seen = HashSet::new();
        for record in records {
            emit_project_event(
                &self.app,
                &self.source.project_path,
                Self::activity_event(record),
            );
            if !record.issue_id.is_empty() && seen.insert(record.issue_id.clone()) {
                task_ids.push(record.issue_id.clone());
            }
        }
        if let Ok(snapshot) = self.source.absorb_journal(records).await {
            let previous = last_revision.replace(snapshot.revision);
            let changes = affected_changes_for_batch(&snapshot, records);
            self.ticks
                .follow(
                    &self.source.project_path,
                    &snapshot,
                    Some((previous, &changes)),
                )
                .await;
        }
        if !task_ids.is_empty() {
            self.app
                .emit(
                    "tasks_changed",
                    TasksChangedPayload {
                        project: self.source.project_path.clone(),
                        task_ids,
                    },
                )
                .ok();
        }
    }
}

fn affected_changes_for_batch(
    snapshot: &IssueSnapshot,
    records: &[JournalRecord],
) -> HashSet<String> {
    let mut changes = HashSet::new();
    for record in records {
        if let Some(row) = snapshot.get(&record.issue_id) {
            for slug in row.change_slugs() {
                changes.insert(slug.to_owned());
            }
            if let Some(change) = &row.openspec_change {
                changes.insert(change.clone());
            }
            let linked = row.spec_id.as_deref().and_then(linked_change);
            changes.extend(linked.map(str::to_owned));
        }
    }
    changes
}

async fn load_http_history<F, Fut>(mut events_page: F) -> Result<(i64, Vec<JournalRecord>), String>
where
    F: FnMut(i64, u32) -> Fut,
    Fut: std::future::Future<Output = Result<EventsPage, FeedError>>,
{
    let head = events_page(i64::MAX, 1)
        .await
        .map_err(|e| e.to_string())?
        .head;
    let mut records = Vec::new();
    // The activity buffer retains 5000 records. Start near the captured head so
    // large journals cannot exhaust the backfill budget on obsolete history.
    let mut since = head.saturating_sub(5000).max(0);
    for _ in 0..100 {
        if since >= head {
            return Ok((head, records));
        }
        match events_page(since, 1000).await {
            Ok(page) => {
                if page.head < head {
                    return Err("Journal reset during history bootstrap".into());
                }
                let previous = since;
                for record in page.records {
                    if record.seq > since && record.seq <= head {
                        since = record.seq;
                        records.push(record);
                    }
                }
                if since == previous {
                    return Err("Journal history did not reach the captured head".into());
                }
            }
            Err(FeedError::Truncated {
                floor,
                head: current_head,
            }) if floor > since && floor <= head && current_head >= head => {
                since = floor.saturating_sub(1);
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    if since >= head {
        Ok((head, records))
    } else {
        Err("Journal history bootstrap exceeded its page budget".into())
    }
}

fn truncated_window(error: &str) -> Option<(i64, i64)> {
    let start = error.find('{')?;
    let end = error[start..].rfind('}')? + start;
    let value: serde_json::Value = serde_json::from_str(&error[start..=end]).ok()?;
    if value["code"] != "events_journal_truncated" {
        return None;
    }
    Some((value["floor"].as_i64()?, value["head"].as_i64()?))
}
#[cfg(test)]
mod tests {
    use super::*;

    fn record(seq: i64) -> JournalRecord {
        serde_json::from_value(serde_json::json!({
            "seq": seq, "ts": "2026-10-16T00:00:00Z", "op": "update", "issue_id": "B-1"
        }))
        .unwrap()
    }

    #[tokio::test]
    async fn plans_are_ticked_only_while_openspec_is_on_and_catch_up_afterwards() {
        let folder = tempfile::tempdir().unwrap();
        let tasks = |change: &str| {
            let plan = folder.path().join("openspec/changes").join(change);
            std::fs::create_dir_all(&plan).unwrap();
            plan.join("tasks.md")
        };
        let plans = ["add-greeting", "add-parting"].map(tasks);
        for plan in &plans {
            std::fs::write(plan, "- [ ] 1.1 First\n").unwrap();
        }
        let ticked = || {
            plans
                .each_ref()
                .map(|plan| std::fs::read_to_string(plan).unwrap().contains("[x]"))
        };
        let settings = |text: &str| {
            std::fs::write(folder.path().join("settings.json"), text).unwrap();
        };
        let snapshot = |revision, second: &str| {
            let issue = |id: &str, status: &str, change: &str| {
                serde_json::json!({"id": id, "title": "1.1 First", "status": status,
                    "issue_type": "task", "labels": [format!("openspec:{change}")]})
            };
            let mut snapshot = IssueSnapshot::from_values(&[
                issue("b-1", "closed", "add-greeting"),
                issue("b-2", second, "add-parting"),
            ]);
            snapshot.revision = revision;
            snapshot
        };
        let ticks = PlanTicks::new(Some(folder.path().to_owned()));
        let project = folder.path().to_str().unwrap();
        let greeting = HashSet::from(["add-greeting".to_owned()]);
        let changed = Some((Some(1), &greeting));

        for off in [
            r#"{"modules":{"enableOpenSpec":false}}"#,
            r#"{"settings":{"features":{"openspec":false}}}"#,
            // While the app writes the file.
            r#"{"modules":{"enab"#,
        ] {
            settings(off);
            ticks.follow(project, &snapshot(1, "open"), None).await;
            ticks.follow(project, &snapshot(2, "open"), changed).await;
            assert_eq!(ticked(), [false, false], "{off}");
        }

        // The change that was missed is made up for, although this one belongs to another plan.
        settings("{}");
        let parting = HashSet::from(["add-parting".to_owned()]);
        let snapshot_3 = snapshot(3, "open");
        ticks
            .follow(project, &snapshot_3, Some((Some(2), &parting)))
            .await;
        assert_eq!(ticked(), [true, false]);

        // From then on, only the plans of the changed issues are read.
        let snapshot_4 = snapshot(4, "closed");
        ticks
            .follow(project, &snapshot_4, Some((Some(3), &greeting)))
            .await;
        assert_eq!(ticked(), [true, false]);
        let snapshot_5 = snapshot(5, "closed");
        ticks
            .follow(project, &snapshot_5, Some((Some(4), &parting)))
            .await;
        assert_eq!(ticked(), [true, true]);
    }

    #[tokio::test]
    async fn bootstrap_loads_recent_window_even_with_over_100_batches_of_history() {
        let (head, records) = load_http_history(|since, limit| {
            std::future::ready(Ok(EventsPage {
                head: 200_000,
                records: if since == i64::MAX {
                    vec![]
                } else {
                    ((since + 1)..=200_000)
                        .take(limit as usize)
                        .map(record)
                        .collect()
                },
            }))
        })
        .await
        .unwrap();
        assert_eq!(head, 200_000);
        assert_eq!(records.len(), 5000);
        assert_eq!(records.first().unwrap().seq, 195_001);
        assert_eq!(records.last().unwrap().seq, head);
    }

    #[tokio::test]
    async fn bootstrap_does_not_accept_partial_history_after_page_failure() {
        let result = load_http_history(|since, _| {
            std::future::ready(match since {
                i64::MAX => Ok(EventsPage {
                    head: 2,
                    records: vec![],
                }),
                0 => Ok(EventsPage {
                    head: 2,
                    records: vec![record(1)],
                }),
                _ => Err(FeedError::Other("temporary failure".into())),
            })
        })
        .await;
        assert_eq!(result.unwrap_err(), "temporary failure");
    }

    #[tokio::test]
    async fn bootstrap_does_not_accept_partial_history_at_batch_limit() {
        let result = load_http_history(|since, _| {
            std::future::ready(Ok(EventsPage {
                head: 5000,
                records: if since == i64::MAX {
                    vec![]
                } else {
                    vec![record(since + 1)]
                },
            }))
        })
        .await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn bootstrap_rejects_empty_or_reset_pages_before_captured_head() {
        for current_head in [0, 2] {
            let result = load_http_history(|since, _| {
                std::future::ready(Ok(EventsPage {
                    head: if since == i64::MAX { 2 } else { current_head },
                    records: vec![],
                }))
            })
            .await;
            assert!(result.is_err());
        }
    }

    #[tokio::test]
    async fn bootstrap_recovers_retention_and_stops_at_initial_head() {
        let (head, records) = load_http_history(|since, _| {
            std::future::ready(match since {
                i64::MAX => Ok(EventsPage {
                    head: 20,
                    records: vec![],
                }),
                0 => Err(FeedError::Truncated {
                    floor: 19,
                    head: 20,
                }),
                18 => Ok(EventsPage {
                    head: 21,
                    records: vec![record(19), record(20), record(21)],
                }),
                _ => Ok(EventsPage {
                    head: 21,
                    records: vec![],
                }),
            })
        })
        .await
        .unwrap();
        assert_eq!(head, 20);
        assert_eq!(records.iter().map(|r| r.seq).collect::<Vec<_>>(), [19, 20]);
    }
    #[test]
    fn native_truncation_envelope_retains_window() {
        assert_eq!(
            truncated_window(
                "bd failed: {\"code\":\"events_journal_truncated\",\"floor\":5,\"head\":20}"
            ),
            Some((5, 20))
        );
        assert_eq!(truncated_window("invalid journal"), None);
    }
}
