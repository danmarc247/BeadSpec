//! The one owner of a workspace's issue snapshot.
//!
//! Every reader goes through [`BeadsDataSource::snapshot`]. Readers that arrive together
//! share one refresh, and a refresh does the least that is certain to be correct:
//!
//! - Following the journal: apply the records since the last refresh.
//! - Otherwise: compare a fingerprint of the database, and read everything if it moved.
//! - After an own write without a journal record, a journal that was truncated or reset, or
//!   every few minutes regardless: read everything.
//!
//! Two cheaper checks are wrong and must not be used. `updated_after` misses label and
//! dependency edits, which leave `updated_at` alone. The Dolt manifest file does not change
//! on writes in server mode, and changes on reads in embedded mode. The last commit alone is
//! not enough either, see [`Fingerprint::Commit`].
use super::*;
use crate::bd::snapshot::{attach_links, links_missing_from_rows, IssueSnapshot, ListedRow};
use serde::de::DeserializeOwned;
use tokio::time::Instant;

/// How long a snapshot is used without looking, so that one action in the UI is one read.
const READ_WINDOW: Duration = Duration::from_secs(5);
/// The same while the poller keeps applying the journal. It renews this every 2 seconds.
const JOURNAL_LEASE: Duration = Duration::from_secs(15);
/// Nothing above notices every kind of change, for example raw SQL writes that were not
/// committed, so everything is read again after this long.
const FULL_RELOAD_EVERY: Duration = Duration::from_secs(300);

/// Whether a bd command can change issues, and if so whether the journal records it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Effect {
    None,
    Journaled,
    Unjournaled,
}

/// Commands that are not listed count as unjournaled writes: a needless reload is cheaper
/// than showing old data.
pub(super) fn effect_of(args: &[&str]) -> Effect {
    let command = args.first().copied().unwrap_or("");
    let sub = args.get(1).copied().unwrap_or("");
    match (command, sub) {
        (
            "list" | "show" | "ready" | "blocked" | "query" | "search" | "count" | "status"
            | "statuses" | "types" | "history" | "diff" | "version" | "context" | "info" | "where"
            | "preflight" | "lint" | "stale" | "orphans" | "export",
            _,
        )
        | ("config", "get" | "show" | "list")
        | ("dep", "list" | "tree" | "cycles")
        | ("events", "tail" | "export")
        | ("human", "list" | "stats")
        | ("formula", "list" | "show")
        | ("vc", "status") => Effect::None,
        ("doctor", _) if !args.contains(&"--fix") => Effect::None,
        ("cook", _) if !args.contains(&"--persist") => Effect::None,
        ("mol", "pour") if args.contains(&"--dry-run") => Effect::None,
        ("comments", sub) if sub != "add" => Effect::None,
        ("sql", _) if args.contains(&DATABASE_HASH) => Effect::None,
        (
            "create" | "update" | "close" | "reopen" | "delete" | "tag" | "label" | "comment"
            | "comments",
            _,
        )
        | ("dep", "add" | "remove")
        | ("human", "respond" | "dismiss") => Effect::Journaled,
        _ => Effect::Unjournaled,
    }
}

const DATABASE_HASH: &str = "select dolt_hashof_db() as hash";

/// Something cheap to read that moves with every change to the database.
#[derive(Clone, PartialEq, Eq, Debug)]
enum Fingerprint {
    /// Hash of the whole working set, from a Dolt server.
    Database(String),
    /// The embedded engine only reports its last commit. While `dolt.auto-commit` is on, that
    /// moves with every write, except for issues that bd keeps out of the history.
    Commit(String),
}

#[derive(Default)]
struct State {
    current: Option<Arc<IssueSnapshot>>,
    first_revision: Option<u32>,
    /// Writes the app has made, and how many of them `current` is known to include.
    writes: u64,
    covers: u64,
    /// The next refresh has to read everything.
    reload: bool,
    fresh_until: Option<Instant>,
    loaded_at: Option<Instant>,
    /// Taken just before `current` was last read in full.
    fingerprint: Option<Fingerprint>,
    /// False once this workspace turned out not to have a fingerprint. A command that failed for
    /// another reason says nothing about that.
    fingerprint_works: Option<bool>,
    following: Option<Following>,
    /// Where the journal was when the last of the writes that `current` may miss began.
    written_at: i64,
    refreshes: u64,
    last_refresh: LastRefresh,
}

/// Names one poller. Worktrees that share a database share its snapshot, and each has a poller.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Follower(u64);

impl Follower {
    pub fn unique() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        Self(NEXT.fetch_add(1, Ordering::Relaxed))
    }
}

/// There while pollers follow the journal: `current` includes everything up to `cursor`.
struct Following {
    cursor: JournalCursor,
    followers: HashSet<Follower>,
}

/// How the last refresh went, for the readers that waited for it.
#[derive(Default)]
struct LastRefresh {
    covers: u64,
    checked: bool,
    error: Option<String>,
}

impl State {
    /// Nothing is known that `current` is missing, although it may have grown old.
    fn is_complete(&self) -> bool {
        !self.reload && self.covers == self.writes && self.current.is_some()
    }
    fn fresh(&self) -> Option<Arc<IssueSnapshot>> {
        let young = self.fresh_until.is_some_and(|until| Instant::now() < until);
        self.current.clone().filter(|_| young && self.is_complete())
    }
    fn renew(&mut self) {
        let window = if self.following.is_some() {
            JOURNAL_LEASE
        } else {
            READ_WINDOW
        };
        self.fresh_until = Some(Instant::now() + window);
    }
    /// Apply journal records. False means the snapshot has to be read again.
    fn patch(&mut self, records: &[JournalRecord]) -> bool {
        let (Some(following), Some(current)) = (&mut self.following, &self.current) else {
            return false;
        };
        let cursor = &mut following.cursor;
        let known = records.partition_point(|record| record.seq <= cursor.seq);
        let records = &records[known..];
        let Some(first) = records.first() else {
            return true;
        };
        let next = if first.seq == cursor.seq + 1 {
            current.with_records(records)
        } else {
            None
        };
        cursor.advance(records);
        self.reload |= next.is_none();
        match next {
            Some(next) => {
                self.current = Some(Arc::new(next));
                true
            }
            None => false,
        }
    }
}

#[derive(Default)]
pub(super) struct SnapshotStore {
    state: std::sync::Mutex<State>,
    pub own_writes: OwnWrites,
    /// Held during a refresh, so there is never more than one.
    refreshing: Mutex<()>,
}

impl SnapshotStore {
    /// Worktrees of one repository share their database, so they share its snapshot too:
    /// a write in one then shows up in the other.
    pub fn for_workspace(beads: PathBuf, database: &str) -> Arc<Self> {
        type Stores = HashMap<(PathBuf, String), Weak<SnapshotStore>>;
        static STORES: OnceLock<std::sync::Mutex<Stores>> = OnceLock::new();
        let mut stores = STORES
            .get_or_init(Default::default)
            .lock()
            .expect("snapshot stores poisoned");
        stores.retain(|_, store| store.strong_count() > 0);
        let key = (beads, database.to_owned());
        let store = stores.get(&key).and_then(Weak::upgrade).unwrap_or_default();
        stores.insert(key, Arc::downgrade(&store));
        store
    }
    fn state(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().expect("snapshot state poisoned")
    }
    /// Free the memory, unless another open project uses the same database. Without this it
    /// would stay until the last clone of a closed source is gone.
    pub fn close(self: &Arc<Self>) {
        if Arc::strong_count(self) == 1 {
            *self.state() = State::default();
        }
    }
    /// Marks the snapshot stale when dropped, so also when the write failed half way.
    pub fn writing(&self, effect: Effect) -> Option<WriteMark<'_>> {
        (effect != Effect::None).then(|| WriteMark {
            store: self,
            effect,
            // Without a cursor nothing can show later that the journal has the write.
            began_at: self
                .state()
                .following
                .as_ref()
                .map_or(i64::MAX, |following| following.cursor.seq),
        })
    }
}

pub(super) struct WriteMark<'a> {
    store: &'a SnapshotStore,
    effect: Effect,
    began_at: i64,
}
impl Drop for WriteMark<'_> {
    fn drop(&mut self) {
        let mut state = self.store.state();
        state.written_at = if state.covers == state.writes {
            self.began_at
        } else {
            state.written_at.max(self.began_at)
        };
        state.writes += 1;
        state.reload |= self.effect == Effect::Unjournaled;
    }
}

/// One page of issues: a plain array from the CLI, an envelope over HTTP.
#[derive(Deserialize)]
struct Page<T> {
    #[serde(alias = "issues", alias = "results")]
    items: Vec<T>,
    #[serde(default)]
    has_more: bool,
    #[serde(default)]
    next_cursor: Option<String>,
}
fn parse_page<T: DeserializeOwned>(text: &str) -> Result<Page<T>, String> {
    let page = if text.trim_start().starts_with('[') {
        serde_json::from_str(text).map(|items| Page {
            items,
            has_more: false,
            next_cursor: None,
        })
    } else {
        serde_json::from_str(text)
    };
    page.map_err(|e| format!("Invalid Beads issue list: {e}"))
}

/// Whether bd or its database does not know what was asked, and never will.
fn lacks_command(error: &str) -> bool {
    error.contains("unknown command")
        || error.contains("not yet supported")
        || (error.contains("dolt_hashof_db") && error.contains("not found"))
}

impl BeadsDataSource {
    /// Every issue in the project, at most a few seconds old and never older than the app's
    /// own last write. An error means the issues are unknown, not that there are none.
    pub async fn snapshot(&self) -> Result<Arc<IssueSnapshot>, String> {
        self.refresh(false).await
    }
    /// Like `snapshot`, but looks at the database even if it was read a moment ago.
    pub async fn check_for_changes(&self) -> Result<Arc<IssueSnapshot>, String> {
        self.refresh(true).await
    }
    /// The revision that was read first, before any change was announced.
    pub(crate) fn first_revision(&self) -> Option<u32> {
        self.inner.store.state().first_revision
    }

    async fn refresh(&self, check: bool) -> Result<Arc<IssueSnapshot>, String> {
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        let store = &self.inner.store;
        let (writes, refreshes) = {
            let state = store.state();
            if let Some(snapshot) = state.fresh().filter(|_| !check) {
                return Ok(snapshot);
            }
            (state.writes, state.refreshes)
        };
        let _refreshing = store.refreshing.lock().await;
        let started = {
            let state = store.state();
            // Someone else refreshed while we waited. Take the result, good or bad, if it
            // is as thorough as we want and includes the writes made before we asked.
            let last = &state.last_refresh;
            if state.refreshes > refreshes && last.covers >= writes && (last.checked || !check) {
                if let Some(error) = &last.error {
                    return Err(error.clone());
                }
                if let Some(snapshot) = &state.current {
                    return Ok(snapshot.clone());
                }
            }
            state.writes
        };
        let result = self.refresh_now(started, check).await;
        let mut state = store.state();
        state.refreshes += 1;
        state.last_refresh = LastRefresh {
            covers: started,
            checked: check,
            error: result.as_ref().err().cloned(),
        };
        if let Ok(snapshot) = &result {
            state.first_revision.get_or_insert(snapshot.revision);
        }
        result
    }

    /// `writes` is the number of own writes that finished before this refresh began.
    async fn refresh_now(&self, writes: u64, check: bool) -> Result<Arc<IssueSnapshot>, String> {
        let store = &self.inner.store;
        let (cursor, written, written_at, usable) = {
            let mut state = store.state();
            if state
                .loaded_at
                .is_none_or(|at| at.elapsed() > FULL_RELOAD_EVERY)
            {
                state.reload = true;
                state.fingerprint_works = None;
            }
            (
                state.following.as_ref().map(|f| f.cursor.clone()),
                state.covers != writes,
                state.written_at,
                !state.reload && state.current.is_some(),
            )
        };
        // Whatever is read below includes at least the records found here.
        let records = match &cursor {
            Some(cursor) => self.journal_since(cursor).await.ok(),
            None => None,
        };
        let patched = usable
            && match (&records, &cursor) {
                // An own write that left no record was not journaled after all. The poller may
                // have applied its record already.
                (Some(records), Some(cursor)) => {
                    let has_record = !records.is_empty() || cursor.seq > written_at;
                    (!written || has_record) && store.state().patch(records)
                }
                _ => !written && cursor.is_none(),
            };
        // A successful journal patch suffices for ordinary readers. Otherwise
        // take one fingerprint *before* listing. A changed commit both triggers
        // a reload and serves as its baseline without opening the database twice.
        let journal_suffices = patched && records.is_some() && !check;
        let fingerprint = if journal_suffices {
            None
        } else {
            self.fingerprint().await
        };
        if journal_suffices || (patched && self.fingerprint_unchanged(fingerprint.as_ref()).await) {
            let mut state = store.state();
            state.covers = writes;
            state.renew();
            return state.current.clone().ok_or("Project was closed".into());
        }

        let rows = self.listed_rows().await?;
        let mut next = tokio::task::spawn_blocking(move || {
            IssueSnapshot::new(rows.into_iter().map(|l| l.row))
        })
        .await
        .map_err(|error| format!("Cannot index Beads issues: {error}"))?;
        if self.inner.closed.load(Ordering::Acquire) {
            return Err("Project is disconnected".into());
        }
        let mut state = store.state();
        match (&mut state.following, records) {
            (Some(following), Some(records)) => following.cursor.advance(&records),
            // The journal could not be read. The pollers start following it again.
            _ => state.following = None,
        }
        if let Some(current) = state.current.as_ref().filter(|old| old.same_rows(&next)) {
            next.revision = current.revision;
        }
        let next = Arc::new(next);
        state.current = Some(next.clone());
        state.covers = writes;
        state.reload = false;
        state.loaded_at = Some(Instant::now());
        state.fingerprint = fingerprint;
        state.renew();
        Ok(next)
    }

    async fn listed_rows(&self) -> Result<Vec<ListedRow>, String> {
        let mut rows: Vec<ListedRow> = self.list_rows().await?;
        if links_missing_from_rows(&rows) {
            let ids: Vec<_> = rows
                .iter()
                .filter(|listed| listed.may_have_outgoing)
                .map(|listed| listed.row.task.id.clone())
                .collect();
            attach_links(&mut rows, &self.dependencies(&ids).await?);
        }
        Ok(rows)
    }

    /// Every issue as bd returns it, without any caching.
    pub async fn list_issues(&self) -> Result<Vec<Value>, String> {
        self.list_rows().await
    }
    async fn list_rows<T: DeserializeOwned + Send + 'static>(&self) -> Result<Vec<T>, String> {
        if !self.is_http() || !self.has_capability("issues.list").await {
            let text = self
                .run_query(&[
                    "list",
                    "--json",
                    "--all",
                    "--limit",
                    "0",
                    "--include-templates",
                    "--include-gates",
                    "--include-infra",
                ])
                .await?;
            // The CLI returns the entire database in a single JSON document.
            return tokio::task::spawn_blocking(move || parse_page(&text).map(|page| page.items))
                .await
                .map_err(|error| format!("Cannot parse Beads issues: {error}"))?;
        }
        let mut result = Vec::new();
        let mut cursor = String::new();
        loop {
            let mut query = vec![
                ("all", "true".into()),
                ("include_templates", "true".into()),
                ("include_gates", "true".into()),
                ("include_infra", "true".into()),
                ("include_ephemeral", "true".into()),
                ("limit", "0".into()),
            ];
            if !cursor.is_empty() {
                query.push(("cursor", cursor.clone()));
            }
            let response = self.request("GET", "/issues", &query, None).await?;
            let page: Page<T> = parse_page(&Self::success_text(response).await?)?;
            result.extend(page.items);
            if !page.has_more {
                return Ok(result);
            }
            let next = page.next_cursor.unwrap_or_default();
            if next.is_empty() || next == cursor {
                return Err("Beads returned an invalid paging cursor".into());
            }
            cursor = next;
        }
    }

    async fn fingerprint(&self) -> Option<Fingerprint> {
        let known = self.inner.store.state().fingerprint_works;
        let works = match known {
            Some(works) => works,
            None => {
                let works = self.has_fingerprint().await?;
                self.inner.store.state().fingerprint_works = Some(works);
                works
            }
        };
        if !works {
            return None;
        }
        let is_embedded = self.is_embedded();
        let answer = if is_embedded {
            self.run_query(&["vc", "status", "--json"]).await
        } else {
            self.run_cli(&["sql", "--json", DATABASE_HASH]).await
        };
        let fingerprint = match answer {
            Ok(text) => {
                let answer = parse_json(&text).ok()?;
                if is_embedded {
                    let commit = answer["commit"].as_str();
                    commit.map(|commit| Fingerprint::Commit(commit.into()))
                } else {
                    let hash = answer[0]["hash"].as_str();
                    hash.map(|hash| Fingerprint::Database(hash.into()))
                }
            }
            Err(error) if lacks_command(&error) => None,
            // It may work the next time.
            Err(_) => return None,
        };
        if fingerprint.is_none() {
            self.inner.store.state().fingerprint_works = Some(false);
        }
        fingerprint
    }
    /// `None` when that could not be found out.
    async fn has_fingerprint(&self) -> Option<bool> {
        if self.is_embedded() {
            let auto_commit = self.config_value("dolt.auto-commit", None).await?;
            return Some(auto_commit == "on");
        }
        Some(!self.is_joined())
    }
    pub(super) fn is_embedded(&self) -> bool {
        field(&self.inner.context, "dolt_mode") == "embedded"
    }
    async fn cli_value(&self, args: &[&str]) -> Option<Value> {
        parse_json(&self.run_cli(args).await.ok()?).ok()
    }
    /// Whether nothing at all changed since the current snapshot was read in full. After a change
    /// with a journal record the answer is no, although the snapshot has it: a pull or `bd sql`
    /// leaves no record, and could be a part of the difference.
    async fn fingerprint_unchanged(&self, now: Option<&Fingerprint>) -> bool {
        let Some(before) = self.inner.store.state().fingerprint.clone() else {
            return false;
        };
        if now != Some(&before) {
            return false;
        }
        if matches!(before, Fingerprint::Database(_)) {
            return true;
        }
        // Issues outside the history: there must have been none, and there must be none now.
        let Some(current) = self.inner.store.state().current.clone() else {
            return false;
        };
        current.is_fully_committed()
            && self
                .cli_value(&["count", "--include-ephemeral", "--json"])
                .await
                .is_some_and(|count| count["count"].as_u64() == Some(current.len() as u64))
    }

    // ── For the poller ───────────────────────────────────────────────────────────────

    /// Keep the snapshot current with journal records from `cursor` on. The poller must know that
    /// the journal still has the record there: if the database is the one the snapshot was read
    /// from, the snapshot includes everything before it.
    pub(crate) async fn follow_journal(&self, follower: Follower, cursor: &JournalCursor) {
        let store = &self.inner.store;
        let _refreshing = store.refreshing.lock().await;
        let shared = store.state().following.as_ref().map(|f| f.cursor.clone());
        if let Some(shared) = shared {
            // Another poller follows it already. Join it, unless the journal started over.
            if let Ok(records) = self.journal_since(&shared).await {
                let mut state = store.state();
                state.patch(&records);
                if let Some(following) = &mut state.following {
                    following.followers.insert(follower);
                    return;
                }
            }
        }
        let usable = store.state().is_complete();
        let included = usable
            && self
                .fingerprint_unchanged(self.fingerprint().await.as_ref())
                .await;
        let mut state = store.state();
        state.following = Some(Following {
            cursor: cursor.clone(),
            followers: HashSet::from([follower]),
        });
        state.reload |= !included;
    }
    pub(crate) fn follows_journal(&self, follower: Follower) -> bool {
        let state = self.inner.store.state();
        let following = state.following.as_ref();
        following.is_some_and(|following| following.followers.contains(&follower))
    }
    /// The next reader looks at the journal or the database, also when others still follow.
    pub(crate) fn stop_following_journal(&self, follower: Follower) {
        let mut state = self.inner.store.state();
        let Some(following) = &mut state.following else {
            return;
        };
        if following.followers.remove(&follower) {
            if following.followers.is_empty() {
                state.following = None;
            }
            state.fresh_until = None;
        }
    }
    /// The journal was read and had nothing after `cursor`.
    pub(crate) fn journal_is_quiet(&self, cursor: &JournalCursor) {
        let mut state = self.inner.store.state();
        let following = state.following.as_ref();
        if following.is_some_and(|following| following.cursor.seq >= cursor.seq) {
            state.renew();
        }
    }
    /// Apply records the poller received and return the snapshot that includes them.
    pub(crate) async fn absorb_journal(
        &self,
        records: &[JournalRecord],
    ) -> Result<Arc<IssueSnapshot>, String> {
        {
            let store = &self.inner.store;
            let _refreshing = store.refreshing.lock().await;
            let mut state = store.state();
            if !state.reload && state.patch(records) {
                state.renew();
                if let Some(snapshot) = &state.current {
                    return Ok(snapshot.clone());
                }
            }
        }
        // The snapshot in memory does not have them, however young it is.
        self.check_for_changes().await
    }
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
