//! Journal-driven Beads refresh, with periodic reconciliation for unjournaled changes.
use super::sse::{SseFrame, SseParser};
use crate::bd::api::{
    BeadsDataSource, EventsPage, FeedError, Follower, JournalCursor, JournalRecord, LiveUpdateMode,
};
use crate::bd::snapshot::IssueSnapshot;
use crate::commands::openspec::reconcile_tasks_checkboxes_from_snapshot;
use crate::events::activity::{emit_project_event, retain_project_event, ActivityEvent};
use crate::openspec_tasks::linked_change;
use crate::settings::read_settings;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::{watch, Notify};
use tokio::time::Instant;

#[derive(Clone, serde::Serialize)]
pub struct TasksChangedPayload {
    pub project: String,
    pub task_ids: Vec<String>,
}
#[derive(Clone, serde::Serialize)]
pub struct TaskListChangedPayload {
    pub project: String,
}
pub struct BeadsSync<R: Runtime> {
    source: BeadsDataSource,
    app: AppHandle<R>,
    ticks: PlanTicks,
    follower: Follower,
    /// How often everything is compared, for changes that the journal does not have.
    reconcile_every: Duration,
}

/// Ticks the tasks of OpenSpec plans whose issues are finished. Views ask for differences
/// themselves, with `list_plan_differences`. It works beside the poller, because the files can be
/// on a host that does not answer.
struct PlanTicks {
    project_path: String,
    data_dir: Option<PathBuf>,
    /// How long to wait after the first failure. Each further one doubles it.
    retry_after: Duration,
    due: Mutex<DuePlans>,
    wake: Notify,
}

const LONGEST_RETRY: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
struct DuePlans {
    /// The issues that the plans are compared with.
    snapshot: Option<Arc<IssueSnapshot>>,
    /// Plans whose issues changed and that were not compared since.
    changed: Plans,
    /// Plans that could not be compared or written, and when to try that again.
    failed: Plans,
    failures: u32,
    retry_at: Option<Instant>,
}

#[derive(Clone)]
enum Plans {
    All,
    Named(HashSet<String>),
}
impl Default for Plans {
    fn default() -> Self {
        Self::Named(HashSet::new())
    }
}
impl Plans {
    fn is_empty(&self) -> bool {
        matches!(self, Self::Named(names) if names.is_empty())
    }
    fn add(&mut self, others: Self) {
        match (&mut *self, others) {
            (Self::Named(names), Self::Named(others)) => names.extend(others),
            _ => *self = Self::All,
        }
    }
    fn names(&self) -> Option<&HashSet<String>> {
        match self {
            Self::All => None,
            Self::Named(names) => Some(names),
        }
    }
}

impl PlanTicks {
    fn new(project_path: String, data_dir: Option<PathBuf>) -> Self {
        Self {
            project_path,
            data_dir,
            retry_after: Duration::from_secs(30),
            due: Mutex::default(),
            wake: Notify::new(),
        }
    }

    fn due(&self) -> std::sync::MutexGuard<'_, DuePlans> {
        self.due.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// Takes note of new issues and returns at once. `only` names the plans of the issues that
    /// changed since the revision next to it. All plans are read when a change in between is
    /// missing.
    fn note(&self, snapshot: &Arc<IssueSnapshot>, only: Option<(Option<u32>, HashSet<String>)>) {
        let mut due = self.due();
        let known = due.snapshot.as_ref().map(|snapshot| snapshot.revision);
        if known != Some(snapshot.revision) {
            due.changed.add(match only {
                Some((previous, plans)) if known.is_some() && known == previous => {
                    Plans::Named(plans)
                }
                _ => Plans::All,
            });
            due.snapshot = Some(Arc::clone(snapshot));
        }
        if !due.changed.is_empty() {
            self.wake.notify_one();
        }
    }

    /// Works until it is dropped.
    async fn run(&self) {
        loop {
            let retry_at = self.due().retry_at;
            let retry = async {
                match retry_at {
                    Some(at) => tokio::time::sleep_until(at).await,
                    None => std::future::pending().await,
                }
            };
            tokio::select! {
                () = self.wake.notified() => {}
                () = retry => {}
            }
            self.tick().await;
        }
    }

    /// While OpenSpec is off, or when the settings cannot be read, nothing is written and
    /// everything stays due.
    async fn tick(&self) {
        let is_on = self
            .data_dir
            .as_deref()
            .and_then(read_settings)
            .is_some_and(|settings| settings.openspec_is_on());
        let (snapshot, plans) = {
            let mut due = self.due();
            let is_time = due.retry_at.is_some_and(|at| at <= Instant::now());
            if !is_on {
                if is_time {
                    due.retry_at = Some(Instant::now() + self.retry_after);
                }
                return;
            }
            let mut plans = std::mem::take(&mut due.changed);
            if is_time || matches!(plans, Plans::All) {
                plans.add(std::mem::take(&mut due.failed));
                due.retry_at = None;
            }
            match &due.snapshot {
                Some(snapshot) if !plans.is_empty() => (Arc::clone(snapshot), plans),
                _ => return,
            }
        };
        let project = &self.project_path;
        let report =
            reconcile_tasks_checkboxes_from_snapshot(project, &snapshot, plans.names()).await;
        for error in &report.errors {
            crate::app_log::warn(&format!("OpenSpec task sync ({project}): {error}"));
        }
        let mut due = self.due();
        if !report.errors.is_empty() {
            due.failed.add(plans);
            let wait = self.retry_after * 2u32.saturating_pow(due.failures.min(10));
            due.failures += 1;
            due.retry_at = Some(Instant::now() + wait.min(LONGEST_RETRY));
        } else if due.failed.is_empty() {
            due.failures = 0;
        }
    }
}
pub struct PollHandle {
    stopped: watch::Sender<bool>,
}
impl PollHandle {
    pub fn stop(&self) {
        self.stopped.send_replace(true);
    }
}
impl<R: Runtime> BeadsSync<R> {
    pub fn new(source: BeadsDataSource, app: AppHandle<R>) -> Self {
        let data_dir = app.path().app_data_dir().ok();
        Self {
            ticks: PlanTicks::new(source.project_path.clone(), data_dir),
            source,
            app,
            follower: Follower::unique(),
            reconcile_every: Duration::from_secs(30),
        }
    }
    pub fn start(self) -> PollHandle {
        let (sender, stopped) = watch::channel(false);
        tauri::async_runtime::spawn(async move {
            let mut closed = stopped.clone();
            let closed = async move {
                let _ = closed.wait_for(|stopped| *stopped).await;
            };
            let ticks = async {
                tokio::select! {
                    () = self.ticks.run() => {}
                    () = closed => {}
                }
            };
            tokio::join!(self.follow(&stopped), ticks);
            self.source.stop_following_journal(self.follower);
        });
        PollHandle { stopped: sender }
    }

    async fn follow(&self, stopped: &watch::Receiver<bool>) {
        // Everything up to here was reported. `None` before the first time, and after the
        // journal turned out to be another one.
        let mut position: Option<JournalCursor> = None;
        let mut last_revision: Option<u32> = None;
        let mut next_reconcile = Instant::now();
        while !*stopped.borrow() {
            if !self.source.status().await.journal_enabled {
                self.start_over(&mut position);
                self.mode(LiveUpdateMode::Disabled, None).await;
                if Instant::now() >= next_reconcile {
                    let _ = self.source.refresh_journal_status().await;
                    self.reconcile(&mut last_revision).await;
                    next_reconcile = Instant::now() + self.reconcile_every;
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
                continue;
            }
            let cursor = match &mut position {
                Some(cursor) => cursor,
                None => match self.bootstrap(&mut last_revision).await {
                    Ok(cursor) => {
                        next_reconcile = Instant::now() + self.reconcile_every;
                        position.insert(cursor)
                    }
                    Err(error) => {
                        self.mode(LiveUpdateMode::Reconnecting, Some(error)).await;
                        self.reconcile(&mut last_revision).await;
                        tokio::time::sleep(Duration::from_secs(2)).await;
                        continue;
                    }
                },
            };
            if Instant::now() >= next_reconcile {
                let _ = self.source.refresh_journal_status().await;
                self.reconcile(&mut last_revision).await;
                next_reconcile = Instant::now() + self.reconcile_every;
                if !self.source.status().await.journal_enabled
                    || (self.source.is_http() && !self.http_checkpoint_valid(cursor).await)
                {
                    self.start_over(&mut position);
                    continue;
                }
            }
            let result = if self.source.is_http() {
                match self.source.open_event_stream(cursor.seq).await {
                    Ok(response) => {
                        self.mode(LiveUpdateMode::Streaming, None).await;
                        self.stream(
                            response,
                            cursor,
                            stopped,
                            &mut last_revision,
                            &mut next_reconcile,
                        )
                        .await
                    }
                    Err(error @ (FeedError::Truncated { .. } | FeedError::Disabled)) => Err(error),
                    Err(error) => {
                        self.mode(LiveUpdateMode::Polling, Some(error.to_string()))
                            .await;
                        self.drain(cursor, &mut last_revision).await
                    }
                }
            } else {
                let result = self.drain(cursor, &mut last_revision).await;
                if result.is_ok() {
                    self.mode(LiveUpdateMode::Polling, None).await;
                }
                result
            };
            match result {
                Ok(()) => {}
                Err(FeedError::Truncated { .. }) => self.start_over(&mut position),
                Err(FeedError::Disabled) => {
                    self.start_over(&mut position);
                    self.source.set_journal_enabled(false).await;
                }
                // That says nothing about the journal, so go on from the same position.
                Err(error) => {
                    self.mode(LiveUpdateMode::Reconnecting, Some(error.to_string()))
                        .await;
                    self.reconcile(&mut last_revision).await;
                }
            }
            let pause = if self.source.is_http() { 1 } else { 2 };
            tokio::time::sleep(Duration::from_secs(pause)).await;
        }
    }

    fn start_over(&self, position: &mut Option<JournalCursor>) {
        self.source.stop_following_journal(self.follower);
        *position = None;
    }

    /// The snapshot stops following when a read of the journal fails.
    async fn keep_following(&self, cursor: &JournalCursor) {
        if !self.source.follows_journal(self.follower) {
            self.source.follow_journal(self.follower, cursor).await;
        }
    }

    /// Reports what is new after `cursor` and moves it on.
    async fn drain(
        &self,
        cursor: &mut JournalCursor,
        last_revision: &mut Option<u32>,
    ) -> Result<(), FeedError> {
        let records = self.source.journal_since(cursor).await?;
        self.report(&records, cursor, last_revision).await;
        Ok(())
    }

    async fn report(
        &self,
        records: &[JournalRecord],
        cursor: &mut JournalCursor,
        last_revision: &mut Option<u32>,
    ) {
        if records.is_empty() {
            self.source.journal_is_quiet(cursor);
        } else {
            cursor.advance(records);
            self.process_live_batch(records, last_revision).await;
        }
        self.keep_following(cursor).await;
    }

    /// Reports records as they arrive, until the stream ends or the project is closed.
    async fn stream(
        &self,
        mut response: reqwest::Response,
        cursor: &mut JournalCursor,
        stopped: &watch::Receiver<bool>,
        last_revision: &mut Option<u32>,
        next_reconcile: &mut Instant,
    ) -> Result<(), FeedError> {
        let mut parser = SseParser::default();
        while !*stopped.borrow() {
            let chunk = tokio::select! {
                chunk = response.chunk() => chunk,
                () = tokio::time::sleep_until(*next_reconcile) => {
                    self.reconcile(last_revision).await;
                    *next_reconcile = Instant::now() + self.reconcile_every;
                    if !self.http_checkpoint_valid(cursor).await {
                        return Err(UNUSABLE);
                    }
                    continue;
                }
                () = tokio::time::sleep(Duration::from_millis(250)) => {
                    self.keep_following(cursor).await;
                    continue;
                }
            };
            let chunk = match chunk {
                Ok(Some(chunk)) => chunk,
                Ok(None) => break,
                Err(error) => return Err(FeedError::Other(error.to_string())),
            };
            let (records, is_usable) = match parser.push(&chunk) {
                Ok(frames) => new_records(&frames, cursor.seq),
                Err(_) => (Vec::new(), false),
            };
            if is_usable || !records.is_empty() {
                self.report(&records, cursor, last_revision).await;
            }
            if !is_usable {
                return Err(UNUSABLE);
            }
        }
        Ok(())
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
        self.ticks.note(&snapshot, None);
        *last_revision = Some(snapshot.revision);
        if changed || initial_changed {
            self.emit_list_changed();
        }
    }
    /// Reads the journal for the list of activities and says where it ends.
    async fn bootstrap(&self, last_revision: &mut Option<u32>) -> Result<JournalCursor, String> {
        let cursor = if self.source.is_http() {
            let (head, records) =
                load_http_history(|since, limit| self.source.events_page(since, limit)).await?;
            for record in &records {
                self.retain_record(record);
            }
            JournalCursor {
                seq: head,
                last: records.last().cloned(),
            }
        } else {
            self.cli_history().await?
        };
        let snapshot = self.source.snapshot().await?;
        self.source.follow_journal(self.follower, &cursor).await;
        let changed = last_revision.is_some_and(|prev| prev != snapshot.revision);
        *last_revision = Some(snapshot.revision);
        if changed {
            self.emit_list_changed();
        }
        Ok(cursor)
    }
    /// bd does not say where the journal ends, so read all of it. It keeps 100,000 records.
    async fn cli_history(&self) -> Result<JournalCursor, String> {
        const PAGE: u32 = 1000;
        let mut cursor = JournalCursor::default();
        loop {
            let records = match self.source.journal_page(cursor.seq, PAGE).await {
                Ok(records) => records,
                Err(FeedError::Truncated { floor, .. }) if floor - 1 > cursor.seq => {
                    cursor.seq = floor - 1;
                    continue;
                }
                Err(error) => return Err(error.to_string()),
            };
            for record in &records {
                self.retain_record(record);
            }
            let before = cursor.seq;
            cursor.advance(&records);
            if records.len() < PAGE as usize || cursor.seq == before {
                return Ok(cursor);
            }
        }
    }
    /// Whether the journal still has the record at `cursor`. An error does not say no.
    async fn http_checkpoint_valid(&self, cursor: &JournalCursor) -> bool {
        if let Ok(page) = self.source.events_page(i64::MAX, 1).await {
            if page.head < cursor.seq {
                return false;
            }
        }
        if let Some(last) = &cursor.last {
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
            self.ticks.note(&snapshot, Some((previous, changes)));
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

/// The feed ends here, and following goes on from a new position.
const UNUSABLE: FeedError = FeedError::Truncated { floor: 0, head: 0 };

/// The records after `since`, and whether what follows them can be used too.
fn new_records(frames: &[SseFrame], since: i64) -> (Vec<JournalRecord>, bool) {
    let mut records: Vec<JournalRecord> = Vec::new();
    for frame in frames {
        if frame.event.as_deref() == Some("truncated") {
            return (records, false);
        }
        let Ok(record) = serde_json::from_str::<JournalRecord>(&frame.data) else {
            return (records, false);
        };
        if record.seq > records.last().map_or(since, |last| last.seq) {
            records.push(record);
        }
    }
    (records, true)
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

#[cfg(all(test, unix))]
#[path = "poller_loop_tests.rs"]
mod loop_tests;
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
            Arc::new(snapshot)
        };
        let project = folder.path().to_str().unwrap().to_owned();
        let ticks = PlanTicks::new(project, Some(folder.path().to_owned()));
        let only = |previous, plan: &str| Some((Some(previous), HashSet::from([plan.to_owned()])));

        for off in [
            r#"{"modules":{"enableOpenSpec":false}}"#,
            r#"{"settings":{"features":{"openspec":false}}}"#,
            // While the app writes the file.
            r#"{"modules":{"enab"#,
        ] {
            settings(off);
            ticks.note(&snapshot(1, "open"), None);
            ticks.tick().await;
            ticks.note(&snapshot(2, "open"), only(1, "add-greeting"));
            ticks.tick().await;
            assert_eq!(ticked(), [false, false], "{off}");
        }

        // The change that was missed is made up for, although this one belongs to another plan.
        settings("{}");
        ticks.note(&snapshot(3, "open"), only(2, "add-parting"));
        ticks.tick().await;
        assert_eq!(ticked(), [true, false]);

        // From then on, only the plans of the changed issues are read.
        ticks.note(&snapshot(4, "closed"), only(3, "add-greeting"));
        ticks.tick().await;
        assert_eq!(ticked(), [true, false]);
        ticks.note(&snapshot(5, "closed"), only(4, "add-parting"));
        ticks.tick().await;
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
}
