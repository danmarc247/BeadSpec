//! Pure progress aggregation over the shared Beads snapshot and OpenSpec changes.
//!
//! Produces ready-made totals, a series per time slot, stuck causes, and live active-work lists
//! in one backend pass so changing periods or filters in the UI requires no extra reads.

pub mod checklist;
pub mod states;

#[cfg(test)]
mod tests;

use crate::bd::snapshot::IssueRow;
use crate::commands::issue_fields::days_until;
use crate::commands::openspec::{ChangeInfo, ChangeProgress};
use chrono::DateTime;
use states::{CauseKind, DropRule, ItemState, Items, Role};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

const KNOWN_STATUSES: [&str; 8] = [
    "open",
    "in_progress",
    "hooked",
    "blocked",
    "deferred",
    "closed",
    "pinned",
    "deleted",
];

const MAX_CAUSES: usize = 200;
const MAX_HELD_PER_CAUSE: usize = 20;
const MAX_NEXT_PER_PIECE: usize = 5;
const MAX_QUIET_PER_PIECE: usize = 5;
const MAX_ACTIVE_PER_PIECE: usize = 10;
const MAX_ACTIVE_GLOBAL: usize = 40;
const MAX_DROPPED_NOTES: usize = 100;
/// Work in progress without a recorded change for this long counts as quiet. The frontend
/// gets both limits as constants, so that its texts name the same numbers.
pub(crate) const QUIET_MINUTES: u32 = 4 * 60;
/// Items created more than this long after the first item of a plan count as added later.
pub(crate) const ADDED_LATER_MINUTES: u32 = 60;
/// How many days ahead due work is listed.
pub(crate) const DUE_SOON_DAYS: u32 = 7;
pub(crate) const MS_PER_MINUTE: f64 = 60_000.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum PieceKind {
    Plan,
    Group,
}

#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct StateCounts {
    pub done: u32,
    pub active: u32,
    pub ready: u32,
    pub waiting: u32,
    pub stuck: u32,
    pub postponed: u32,
}

impl StateCounts {
    fn add(&mut self, state: ItemState) {
        match state {
            ItemState::Done => self.done += 1,
            ItemState::Active => self.active += 1,
            ItemState::Ready => self.ready += 1,
            ItemState::Waiting => self.waiting += 1,
            ItemState::Stuck => self.stuck += 1,
            ItemState::Postponed => self.postponed += 1,
        }
    }

    pub fn total(&self) -> u32 {
        self.done + self.active + self.ready + self.waiting + self.stuck + self.postponed
    }
}

/// What happened between two of the boundaries that the frontend sent.
#[derive(
    Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct SlotCount {
    pub slot: u32,
    pub added: u32,
    pub added_later: u32,
    pub finished: u32,
    /// Minutes from start to close, for the finished items that have a start time.
    pub took_minutes: Vec<u32>,
}

#[derive(
    Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct ProgressSeries {
    pub counts: StateCounts,
    /// Everything before the first boundary.
    pub before: SlotCount,
    /// Sorted by slot. Slots in which nothing happened are left out.
    pub slots: Vec<SlotCount>,
}

/// Collects the series of one piece.
struct SeriesBuilder<'a> {
    slot_starts: &'a [f64],
    before: SlotCount,
    slots: BTreeMap<u32, SlotCount>,
}

impl<'a> SeriesBuilder<'a> {
    fn new(slot_starts: &'a [f64]) -> Self {
        Self {
            slot_starts,
            before: SlotCount::default(),
            slots: BTreeMap::new(),
        }
    }

    fn at(&mut self, ts_ms: f64) -> &mut SlotCount {
        match slot_of(ts_ms, self.slot_starts) {
            None => &mut self.before,
            Some(slot) => self.slots.entry(slot).or_insert_with(|| SlotCount {
                slot,
                ..SlotCount::default()
            }),
        }
    }

    fn add(&mut self, created_ms: f64, is_late: bool) {
        let entry = self.at(created_ms);
        entry.added += 1;
        entry.added_later += u32::from(is_late);
    }

    fn finish(&mut self, closed_ms: f64, took: Option<u32>) {
        let is_shown = slot_of(closed_ms, self.slot_starts).is_some();
        let entry = self.at(closed_ms);
        entry.finished += 1;
        // Nothing asks how long work took before the first boundary.
        entry.took_minutes.extend(took.filter(|_| is_shown));
    }

    fn build(self, counts: StateCounts) -> ProgressSeries {
        ProgressSeries {
            counts,
            before: self.before,
            slots: self.slots.into_values().collect(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ItemRef {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct NextItem {
    pub id: String,
    pub title: String,
    pub priority: i32,
    pub unblocks: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct QuietItem {
    pub id: String,
    pub title: String,
    pub quiet_minutes: u32,
}

/// An item currently being worked on (`in_progress` or `hooked`), for the Live Active-Work spotlight.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ActiveItem {
    pub id: String,
    pub title: String,
    pub piece_key: Option<String>,
    pub piece_title: Option<String>,
    pub piece_kind: Option<PieceKind>,
    pub priority: i32,
    pub updated_at: String,
    pub quiet_minutes: u32,
    pub status: String,
}

/// Open work that is overdue, or due within `DUE_SOON_DAYS`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DueItem {
    pub id: String,
    pub title: String,
    pub status: String,
    pub due_at: String,
    pub pieces: Vec<u32>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ProgressPiece {
    pub key: String,
    pub kind: PieceKind,
    pub title: String,
    /// OpenSpec change folder / slug for plans, or None for standalone Beads groups.
    pub slug: Option<String>,
    pub epic_id: Option<String>,
    pub has_proposal: bool,
    /// The first file with its tasks, from the folder of the plan.
    pub task_file: Option<String>,
    pub counts: StateCounts,
    pub checklist: Option<ChangeProgress>,
    pub checklist_error: bool,
    pub series: ProgressSeries,
    pub areas: Vec<String>,
    pub next: Vec<NextItem>,
    /// Items in progress, the longest without a recorded change first. Also those that are
    /// not quiet yet: they can become so while the view is open.
    pub quiet: Vec<QuietItem>,
    pub active_items: Vec<ActiveItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct SharedItem {
    pub pieces: Vec<u32>,
    pub state: ItemState,
    pub added_slot: Option<u32>,
    pub added_later: bool,
    pub finished_slot: Option<u32>,
    pub took_minutes: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ClosedPlan {
    pub name: String,
    pub folder: String,
    pub slug: String,
    /// The local date (`YYYY-MM-DD`) at the start of the archived folder's name, if present.
    pub closed_on: Option<String>,
    pub items: u32,
    pub left_open: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct StuckCause {
    pub id: String,
    pub title: String,
    pub kind: CauseKind,
    pub priority: i32,
    pub reason: Option<String>,
    pub until: Option<String>,
    pub updated_at: String,
    pub pieces: Vec<u32>,
    pub holds: u32,
    pub held: Vec<ItemRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DroppedItem {
    pub id: String,
    pub title: String,
    pub rule: DropRule,
}

#[derive(
    Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type,
)]
pub struct ProgressNotes {
    pub dropped: Vec<DroppedItem>,
    pub dropped_total: u32,
    pub unknown_labels: Vec<String>,
    pub custom_statuses: Vec<String>,
    pub system_count: u32,
    pub shared_count: u32,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct ProgressOverview {
    pub pieces: Vec<ProgressPiece>,
    pub shared: Vec<SharedItem>,
    pub closed_plans: Vec<ClosedPlan>,
    pub outside: ProgressSeries,
    pub causes: Vec<StuckCause>,
    pub causes_total: u32,
    /// The longest overdue first.
    pub due: Vec<DueItem>,
    /// Items currently `in_progress` or `hooked` across the project (open plans, groups, outside).
    pub active_items: Vec<ActiveItem>,
    /// The next time at which something that is put off can go on, in epoch milliseconds. The
    /// states are out of date from then on.
    pub next_return_ms: Option<f64>,
    pub notes: ProgressNotes,
    pub items_error: Option<String>,
    pub plans_error: Option<String>,
    pub revision: u32,
    pub elapsed_ms: u32,
    pub transport: String,
}

/// Result of reading a single plan's `tasks.md` file.
#[derive(Debug, Clone)]
pub enum ChecklistRead {
    Counted(ChangeProgress),
    Unreadable,
}

/// Strip a leading dotted task number like `"1.2 "` or `"3.1.4 "` from an item title.
pub fn clean_item_title(title: &str) -> String {
    let trimmed = title.trim();
    if let Some((prefix, rest)) = trimmed.split_once(' ') {
        let is_task_num = prefix.contains('.')
            && prefix
                .split('.')
                .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()));
        if is_task_num && !rest.trim().is_empty() {
            return rest.trim().to_owned();
        }
    }
    trimmed.to_owned()
}

/// Turn a change slug (`"add-berth-reservations"`) into a readable plan title.
pub fn humanize_slug(slug: &str) -> String {
    let words: Vec<&str> = slug
        .split(['-', '_'])
        .filter(|part| !part.is_empty())
        .collect();
    if words.is_empty() {
        return slug.to_owned();
    }
    let mut joined = words.join(" ");
    if let Some(first) = joined.get_mut(0..1) {
        first.make_ascii_uppercase();
    }
    joined
}

/// Parse an RFC 3339 timestamp into epoch milliseconds.
pub(crate) fn parse_ts_ms(ts: &str) -> Option<f64> {
    DateTime::parse_from_rfc3339(ts)
        .ok()
        .map(|dt| dt.timestamp_millis() as f64)
}

/// Parse a leading `YYYY-MM-DD-` date prefix from an archived change folder name.
fn parse_archive_date(folder: &str) -> Option<String> {
    let bytes = folder.as_bytes();
    let is_prefix = bytes.len() > 11
        && bytes[0..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit)
        && bytes[10] == b'-';
    let date = is_prefix.then(|| &folder[..10])?;
    parse_ts_ms(&format!("{date}T12:00:00Z")).map(|_| date.to_owned())
}

/// The slot that a timestamp falls into. `slot_starts` holds sorted boundaries, any distance
/// apart: slot `i` lies between boundary `i` and `i + 1`, and the last boundary is now.
/// `None` means before the first boundary. A time after the last one, which happens when a
/// clock was set back, counts in the last slot.
fn slot_of(ts_ms: f64, slot_starts: &[f64]) -> Option<u32> {
    if slot_starts.len() < 2 || ts_ms < slot_starts[0] {
        return None;
    }
    let after = slot_starts.partition_point(|&start| start <= ts_ms);
    Some((after - 1).min(slot_starts.len() - 2) as u32)
}

/// Whole minutes between two times, 0 when the clock went back in between.
fn minutes_between(from_ms: f64, to_ms: f64) -> u32 {
    ((to_ms - from_ms).max(0.0) / MS_PER_MINUTE).floor() as u32
}

fn quiet_minutes(row: &IssueRow, now_ms: f64) -> u32 {
    parse_ts_ms(&row.task.updated_at).map_or(0, |updated_ms| minutes_between(updated_ms, now_ms))
}

fn is_added_later(created_ms: f64, first_ms: Option<f64>) -> bool {
    first_ms
        .is_some_and(|first| created_ms - first > f64::from(ADDED_LATER_MINUTES) * MS_PER_MINUTE)
}

/// Close time, and the minutes since the start if bd recorded one.
fn finished_at(row: &IssueRow) -> Option<(f64, Option<u32>)> {
    let closed_ms = row.closed_at.as_deref().and_then(parse_ts_ms)?;
    let started_ms = row.started_at.as_deref().and_then(parse_ts_ms);
    Some((
        closed_ms,
        started_ms.map(|started_ms| minutes_between(started_ms, closed_ms)),
    ))
}

fn truncate_chars(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let prefix: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{}…", prefix.trim_end())
    } else {
        prefix
    }
}

/// Extract `area:<name>` labels from an issue row.
fn area_labels(row: &IssueRow) -> impl Iterator<Item = &str> {
    row.task
        .labels
        .iter()
        .filter_map(|label| label.strip_prefix("area:"))
        .filter(|area| !area.is_empty())
}

/// Pure aggregation of Beads rows + OpenSpec changes + checklists over the boundaries in `slot_starts`.
#[allow(clippy::too_many_arguments)]
pub fn aggregate(
    rows: &[&IssueRow],
    changes: &[ChangeInfo],
    checklists: &HashMap<String, ChecklistRead>,
    slot_starts: &[f64],
    items_error: Option<String>,
    plans_error: Option<String>,
    revision: u32,
    elapsed_ms: u32,
    transport: String,
) -> ProgressOverview {
    let now_ms = slot_starts.last().copied().unwrap_or(0.0);
    let items = Items::new(rows.to_vec(), now_ms);

    // Split active and archived OpenSpec changes.
    let mut active_changes: Vec<&ChangeInfo> = Vec::new();
    let mut archived_changes: Vec<&ChangeInfo> = Vec::new();
    for change in changes {
        if change.is_archived {
            archived_changes.push(change);
        } else {
            active_changes.push(change);
        }
    }

    let active_slugs: HashMap<&str, usize> = active_changes
        .iter()
        .enumerate()
        .map(|(idx, c)| (c.slug.as_str(), idx))
        .collect();
    let archived_slugs: HashSet<&str> = archived_changes.iter().map(|c| c.slug.as_str()).collect();

    // Notes: system count, dropped items, custom statuses, unknown openspec labels.
    let mut notes = ProgressNotes::default();
    let mut custom_statuses: BTreeSet<String> = BTreeSet::new();
    let mut unknown_labels: BTreeSet<String> = BTreeSet::new();

    for (i, row) in items.rows.iter().enumerate() {
        match items.roles[i] {
            Role::System => {
                notes.system_count += 1;
            }
            Role::Dropped(rule) => {
                notes.dropped_total += 1;
                if notes.dropped.len() < MAX_DROPPED_NOTES {
                    notes.dropped.push(DroppedItem {
                        id: row.task.id.clone(),
                        title: clean_item_title(&row.task.title),
                        rule,
                    });
                }
            }
            Role::Group | Role::Item(_) => {
                if !KNOWN_STATUSES.contains(&row.task.status.as_str())
                    && !row.task.status.is_empty()
                {
                    custom_statuses.insert(row.task.status.clone());
                }
                if plans_error.is_none() {
                    for slug in row.change_slugs() {
                        if slug != "paused"
                            && !active_slugs.contains_key(slug)
                            && !archived_slugs.contains(slug)
                        {
                            unknown_labels.insert(format!("openspec:{slug}"));
                        }
                    }
                }
            }
        }
    }
    notes.custom_statuses = custom_statuses.into_iter().collect();
    notes.unknown_labels = unknown_labels.into_iter().collect();

    // When plans failed to load (`plans_error.is_some()`), group items by `openspec:<slug>` label.
    let fallback_slugs: Vec<String> = if plans_error.is_some() && active_changes.is_empty() {
        let mut slugs: BTreeSet<String> = BTreeSet::new();
        for (i, row) in items.rows.iter().enumerate() {
            if matches!(items.roles[i], Role::Group | Role::Item(_)) {
                for slug in row.change_slugs() {
                    if slug != "paused" {
                        slugs.insert(slug.to_owned());
                    }
                }
            }
        }
        slugs.into_iter().collect()
    } else {
        Vec::new()
    };

    // Determine plan memberships for every record (own matching labels, else nearest ancestor group).
    let plan_slug_index: HashMap<String, usize> = if !active_changes.is_empty() {
        active_changes
            .iter()
            .enumerate()
            .map(|(idx, c)| (c.slug.clone(), idx))
            .collect()
    } else {
        fallback_slugs
            .iter()
            .enumerate()
            .map(|(idx, slug)| (slug.clone(), idx))
            .collect()
    };

    let mut item_plan_indices: Vec<Vec<usize>> = vec![Vec::new(); items.rows.len()];
    let mut item_archived_slugs: Vec<Vec<String>> = vec![Vec::new(); items.rows.len()];

    for i in 0..items.rows.len() {
        if !matches!(items.roles[i], Role::Item(_) | Role::Group) {
            continue;
        }
        for ancestor in items.with_groups(i) {
            let mut matched_active: Vec<usize> = Vec::new();
            let mut matched_archived: Vec<String> = Vec::new();
            for slug in items.rows[ancestor].change_slugs() {
                if slug == "paused" {
                    continue;
                }
                if let Some(&idx) = plan_slug_index.get(slug) {
                    if !matched_active.contains(&idx) {
                        matched_active.push(idx);
                    }
                } else if archived_slugs.contains(slug)
                    && !matched_archived.iter().any(|s| s == slug)
                {
                    matched_archived.push(slug.to_owned());
                }
            }
            if !matched_active.is_empty() || !matched_archived.is_empty() {
                matched_active.sort_unstable();
                item_plan_indices[i] = matched_active;
                item_archived_slugs[i] = matched_archived;
                break;
            }
        }
    }

    // Track epic ID and custom title per active plan.
    let plan_count = if !active_changes.is_empty() {
        active_changes.len()
    } else {
        fallback_slugs.len()
    };
    let mut plan_epic_idx: Vec<Option<usize>> = vec![None; plan_count];
    for (i, row) in items.rows.iter().enumerate() {
        if !matches!(items.roles[i], Role::Group | Role::Item(_)) {
            continue;
        }
        if !row.is_epic() {
            continue;
        }
        for slug in row.change_slugs() {
            if let Some(&p_idx) = plan_slug_index.get(slug) {
                plan_epic_idx[p_idx].get_or_insert(i);
            }
        }
    }

    // Build open plans as the first `plan_count` pieces.
    struct PieceBuilder {
        key: String,
        kind: PieceKind,
        title: String,
        slug: Option<String>,
        epic_id: Option<String>,
        has_proposal: bool,
        task_file: Option<String>,
        checklist: Option<ChangeProgress>,
        checklist_error: bool,
        item_indices: Vec<usize>,
        areas: BTreeSet<String>,
    }

    let mut builders: Vec<PieceBuilder> = Vec::with_capacity(plan_count);
    if !active_changes.is_empty() {
        for (idx, change) in active_changes.iter().enumerate() {
            let epic_row = plan_epic_idx[idx].map(|i| items.rows[i]);
            let title = epic_row
                .map(|r| r.task.title.trim())
                .filter(|t| !t.is_empty() && !t.starts_with("OpenSpec:"))
                .map(str::to_owned)
                .unwrap_or_else(|| humanize_slug(&change.slug));
            let (checklist, checklist_error) = match checklists.get(&change.name) {
                Some(ChecklistRead::Counted(progress)) => (Some(progress.clone()), false),
                Some(ChecklistRead::Unreadable) => (None, true),
                None => (None, false),
            };
            builders.push(PieceBuilder {
                key: format!("plan:{}", change.slug),
                kind: PieceKind::Plan,
                title,
                slug: Some(change.slug.clone()),
                epic_id: epic_row.map(|r| r.task.id.clone()),
                has_proposal: change.has_proposal,
                task_file: change.task_files.first().cloned(),
                checklist,
                checklist_error,
                item_indices: Vec::new(),
                areas: BTreeSet::new(),
            });
        }
    } else {
        for (idx, slug) in fallback_slugs.iter().enumerate() {
            let epic_row = plan_epic_idx[idx].map(|i| items.rows[i]);
            let title = epic_row
                .map(|r| r.task.title.trim())
                .filter(|t| !t.is_empty() && !t.starts_with("OpenSpec:"))
                .map(str::to_owned)
                .unwrap_or_else(|| humanize_slug(slug));
            builders.push(PieceBuilder {
                key: format!("plan:{slug}"),
                kind: PieceKind::Plan,
                title,
                slug: Some(slug.clone()),
                epic_id: epic_row.map(|r| r.task.id.clone()),
                has_proposal: false,
                task_file: None,
                checklist: None,
                checklist_error: false,
                item_indices: Vec::new(),
                areas: BTreeSet::new(),
            });
        }
    }

    // Identify standalone top-level open groups whose items belong to no plan and no archived plan.
    let mut group_piece_map: HashMap<usize, usize> = HashMap::new();
    let mut item_piece_indices: Vec<Vec<usize>> = vec![Vec::new(); items.rows.len()];
    let mut outside_indices: Vec<usize> = Vec::new();
    let mut archived_counts: HashMap<String, (u32, u32)> = HashMap::new();

    for i in 0..items.rows.len() {
        let Role::Item(state) = items.roles[i] else {
            continue;
        };
        if !item_plan_indices[i].is_empty() {
            let pieces = item_plan_indices[i].clone();
            for &p_idx in &pieces {
                builders[p_idx].item_indices.push(i);
                for area in area_labels(items.rows[i]) {
                    builders[p_idx].areas.insert(area.to_owned());
                }
            }
            item_piece_indices[i] = pieces;
            continue;
        }
        if !item_archived_slugs[i].is_empty() {
            for slug in &item_archived_slugs[i] {
                let entry = archived_counts.entry(slug.clone()).or_insert((0, 0));
                entry.0 += 1;
                if state != ItemState::Done {
                    entry.1 += 1;
                }
            }
            // Open items on closed plans also count in "Outside plans: open".
            if state != ItemState::Done {
                outside_indices.push(i);
            }
            continue;
        }

        // Find the top-most open ancestor group (if any).
        let top_group = items
            .with_groups(i)
            .skip(1)
            .filter(|&g| items.roles[g] == Role::Group && items.rows[g].task.status != "closed")
            .last();

        if let Some(group_idx) = top_group {
            let piece_idx = *group_piece_map.entry(group_idx).or_insert_with(|| {
                let row = items.rows[group_idx];
                let idx = builders.len();
                builders.push(PieceBuilder {
                    key: format!("group:{}", row.task.id),
                    kind: PieceKind::Group,
                    title: clean_item_title(&row.task.title),
                    slug: None,
                    epic_id: Some(row.task.id.clone()),
                    has_proposal: false,
                    task_file: None,
                    checklist: None,
                    checklist_error: false,
                    item_indices: Vec::new(),
                    areas: area_labels(row).map(str::to_owned).collect(),
                });
                idx
            });
            builders[piece_idx].item_indices.push(i);
            for area in area_labels(items.rows[i]) {
                builders[piece_idx].areas.insert(area.to_owned());
            }
            item_piece_indices[i].push(piece_idx);
        } else {
            outside_indices.push(i);
        }
    }

    // Count how many open items directly wait on each item (for "Can start next" sorting).
    let mut unblocks_count: Vec<u32> = vec![0; items.rows.len()];
    for (i, blockers) in items.blockers.iter().enumerate() {
        if !matches!(items.roles[i], Role::Item(_)) {
            continue;
        }
        for &target in blockers {
            unblocks_count[target] += 1;
        }
    }

    // Compute per-piece series, next, quiet, active_items.
    let mut piece_first_ms: Vec<Option<f64>> = vec![None; builders.len()];
    let mut pieces: Vec<ProgressPiece> = Vec::with_capacity(builders.len());

    for (p_idx, builder) in builders.into_iter().enumerate() {
        let mut counts = StateCounts::default();
        let mut first_ms: Option<f64> = None;

        for &i in &builder.item_indices {
            if let Role::Item(state) = items.roles[i] {
                counts.add(state);
            }
            if let Some(ms) = parse_ts_ms(&items.rows[i].task.created_at) {
                first_ms = Some(first_ms.map_or(ms, |cur| cur.min(ms)));
            }
        }
        piece_first_ms[p_idx] = first_ms;

        let mut series = SeriesBuilder::new(slot_starts);

        let mut next_candidates: Vec<NextItem> = Vec::new();
        let mut quiet_candidates: Vec<QuietItem> = Vec::new();
        let mut active_candidates: Vec<ActiveItem> = Vec::new();

        for &i in &builder.item_indices {
            let row = items.rows[i];
            let Role::Item(state) = items.roles[i] else {
                continue;
            };

            if let Some(created_ms) = parse_ts_ms(&row.task.created_at) {
                series.add(created_ms, is_added_later(created_ms, first_ms));
            }
            if state == ItemState::Done {
                if let Some((closed_ms, took)) = finished_at(row) {
                    series.finish(closed_ms, took);
                }
            }

            if state == ItemState::Ready {
                next_candidates.push(NextItem {
                    id: row.task.id.clone(),
                    title: clean_item_title(&row.task.title),
                    priority: row.task.priority,
                    unblocks: unblocks_count[i],
                });
            }

            if state == ItemState::Active {
                let quiet_minutes = quiet_minutes(row, now_ms);
                quiet_candidates.push(QuietItem {
                    id: row.task.id.clone(),
                    title: clean_item_title(&row.task.title),
                    quiet_minutes,
                });
                active_candidates.push(ActiveItem {
                    id: row.task.id.clone(),
                    title: clean_item_title(&row.task.title),
                    piece_key: Some(builder.key.clone()),
                    piece_title: Some(builder.title.clone()),
                    piece_kind: Some(builder.kind),
                    priority: row.task.priority,
                    updated_at: row.task.updated_at.clone(),
                    quiet_minutes,
                    status: row.task.status.clone(),
                });
            }
        }

        next_candidates.sort_by(|a, b| {
            a.priority
                .cmp(&b.priority)
                .then(b.unblocks.cmp(&a.unblocks))
                .then(a.id.cmp(&b.id))
        });
        next_candidates.truncate(MAX_NEXT_PER_PIECE);

        quiet_candidates
            .sort_by(|a, b| b.quiet_minutes.cmp(&a.quiet_minutes).then(a.id.cmp(&b.id)));
        quiet_candidates.truncate(MAX_QUIET_PER_PIECE);

        active_candidates.sort_by(|a, b| {
            a.priority
                .cmp(&b.priority)
                .then(b.updated_at.cmp(&a.updated_at))
                .then(a.id.cmp(&b.id))
        });
        active_candidates.truncate(MAX_ACTIVE_PER_PIECE);

        pieces.push(ProgressPiece {
            key: builder.key,
            kind: builder.kind,
            title: builder.title,
            slug: builder.slug,
            epic_id: builder.epic_id,
            has_proposal: builder.has_proposal,
            task_file: builder.task_file,
            counts,
            checklist: builder.checklist,
            checklist_error: builder.checklist_error,
            series: series.build(counts),
            areas: builder.areas.into_iter().collect(),
            next: next_candidates,
            quiet: quiet_candidates,
            active_items: active_candidates,
        });
    }

    // Shared items (belonging to 2+ open pieces) so frontend totals never double-count.
    let mut shared: Vec<SharedItem> = Vec::new();
    for (i, piece_list) in item_piece_indices.iter().enumerate() {
        if piece_list.len() < 2 {
            continue;
        }
        let Role::Item(state) = items.roles[i] else {
            continue;
        };
        let row = items.rows[i];
        let created_ms = parse_ts_ms(&row.task.created_at);
        let added_slot = created_ms.and_then(|ms| slot_of(ms, slot_starts));
        let earliest_piece_start = piece_list
            .iter()
            .filter_map(|&p| piece_first_ms[p])
            .fold(None::<f64>, |acc, v| Some(acc.map_or(v, |cur| cur.min(v))));
        let added_later = created_ms.is_some_and(|ms| is_added_later(ms, earliest_piece_start));
        let finished = (state == ItemState::Done)
            .then(|| finished_at(row))
            .flatten();
        shared.push(SharedItem {
            pieces: piece_list.iter().map(|&p| p as u32).collect(),
            state,
            added_slot,
            added_later,
            finished_slot: finished.and_then(|(ms, _)| slot_of(ms, slot_starts)),
            took_minutes: finished.and_then(|(_, took)| took),
        });
    }
    notes.shared_count = shared.len() as u32;

    // Outside-plans series.
    let mut outside_counts = StateCounts::default();
    let mut outside = SeriesBuilder::new(slot_starts);
    for &i in &outside_indices {
        let row = items.rows[i];
        let Role::Item(state) = items.roles[i] else {
            continue;
        };
        outside_counts.add(state);
        if let Some(created_ms) = parse_ts_ms(&row.task.created_at) {
            outside.add(created_ms, false);
        }
        if state == ItemState::Done {
            if let Some((closed_ms, took)) = finished_at(row) {
                outside.finish(closed_ms, took);
            }
        }
    }
    let outside = outside.build(outside_counts);

    // Global active items (in_progress / hooked) across open plans, groups, and outside work.
    let mut active_items: Vec<ActiveItem> = Vec::new();
    for (i, row) in items.rows.iter().enumerate() {
        if items.roles[i] != Role::Item(ItemState::Active) {
            continue;
        }
        let first_piece = item_piece_indices[i].first().copied();
        active_items.push(ActiveItem {
            id: row.task.id.clone(),
            title: clean_item_title(&row.task.title),
            piece_key: first_piece.map(|p| pieces[p].key.clone()),
            piece_title: first_piece.map(|p| pieces[p].title.clone()),
            piece_kind: first_piece.map(|p| pieces[p].kind),
            priority: row.task.priority,
            updated_at: row.task.updated_at.clone(),
            quiet_minutes: quiet_minutes(row, now_ms),
            status: row.task.status.clone(),
        });
    }
    active_items.sort_by(|a, b| {
        // Items linked to an active plan first, then by priority, then most recently updated.
        let a_has_piece = a.piece_key.is_some();
        let b_has_piece = b.piece_key.is_some();
        b_has_piece
            .cmp(&a_has_piece)
            .then(a.priority.cmp(&b.priority))
            .then(b.updated_at.cmp(&a.updated_at))
            .then(a.id.cmp(&b.id))
    });
    active_items.truncate(MAX_ACTIVE_GLOBAL);

    // Closed plans (archived OpenSpec changes).
    let mut closed_plans: Vec<ClosedPlan> = archived_changes
        .iter()
        .map(|change| {
            let (item_count, left_open) =
                archived_counts.get(&change.slug).copied().unwrap_or((0, 0));
            ClosedPlan {
                name: humanize_slug(&change.slug),
                folder: change.name.clone(),
                slug: change.slug.clone(),
                closed_on: parse_archive_date(&change.name),
                items: item_count,
                left_open,
            }
        })
        .collect();
    closed_plans.sort_by(|a, b| b.closed_on.cmp(&a.closed_on).then(a.name.cmp(&b.name)));

    // Overdue and due soon, with the groups themselves.
    let mut due: Vec<(f64, DueItem)> = Vec::new();
    for (i, row) in items.rows.iter().enumerate() {
        let is_open = match items.roles[i] {
            Role::Group => row.task.status != "closed" && !items.is_set_aside(i),
            Role::Item(state) => !matches!(state, ItemState::Done | ItemState::Postponed),
            Role::System | Role::Dropped(_) => false,
        };
        let Some(due_at) = row.task.due_at.as_ref().filter(|_| is_open) else {
            continue;
        };
        let (Some(at), Some(days)) = (parse_ts_ms(due_at), days_until(due_at, now_ms)) else {
            continue;
        };
        if days > i64::from(DUE_SOON_DAYS) {
            continue;
        }
        let of_group = || {
            let own = items
                .with_groups(i)
                .filter_map(|at| group_piece_map.get(&at));
            own.last().map(|&piece| vec![piece]).unwrap_or_default()
        };
        let pieces = match items.roles[i] {
            Role::Group if item_plan_indices[i].is_empty() => of_group(),
            Role::Group => item_plan_indices[i].clone(),
            _ => item_piece_indices[i].clone(),
        };
        let item = DueItem {
            id: row.task.id.clone(),
            title: clean_item_title(&row.task.title),
            status: row.task.status.clone(),
            due_at: due_at.clone(),
            pieces: pieces.into_iter().map(|p| p as u32).collect(),
        };
        due.push((at, item));
    }
    due.sort_by(|(a, one), (b, two)| a.total_cmp(b).then_with(|| one.id.cmp(&two.id)));
    let due = due.into_iter().map(|(_, item)| item).collect();

    // Stuck causes: group every stuck item under its cause.
    struct CauseAccum {
        kind: CauseKind,
        pieces: BTreeSet<u32>,
        held: Vec<usize>,
    }
    let mut cause_map: HashMap<usize, CauseAccum> = HashMap::new();
    for i in 0..items.rows.len() {
        if items.roles[i] != Role::Item(ItemState::Stuck) {
            continue;
        }
        let Some((cause_idx, kind)) = items.cause(i) else {
            continue;
        };
        let entry = cause_map.entry(cause_idx).or_insert_with(|| CauseAccum {
            kind,
            pieces: BTreeSet::new(),
            held: Vec::new(),
        });
        for &p_idx in &item_piece_indices[i] {
            entry.pieces.insert(p_idx as u32);
        }
        // Only count downstream items held up by this cause (not the cause itself).
        if i != cause_idx {
            entry.held.push(i);
        }
    }

    let mut causes: Vec<StuckCause> = cause_map
        .into_iter()
        .map(|(cause_idx, mut accum)| {
            let row = items.rows[cause_idx];
            // Also include the cause's own piece(s) so filtering by plan still surfaces it.
            for &p_idx in &item_piece_indices[cause_idx] {
                accum.pieces.insert(p_idx as u32);
            }
            accum.held.sort_by(|&a, &b| {
                items.rows[a]
                    .task
                    .priority
                    .cmp(&items.rows[b].task.priority)
                    .then(items.rows[a].task.id.cmp(&items.rows[b].task.id))
            });
            let holds = accum.held.len() as u32;
            let held: Vec<ItemRef> = accum
                .held
                .into_iter()
                .take(MAX_HELD_PER_CAUSE)
                .map(|idx| ItemRef {
                    id: items.rows[idx].task.id.clone(),
                    title: clean_item_title(&items.rows[idx].task.title),
                })
                .collect();

            let reason = match accum.kind {
                CauseKind::Decision => row
                    .description_first_line
                    .as_deref()
                    .map(|line| truncate_chars(line, 160)),
                CauseKind::Marked => row
                    .paused_note
                    .as_deref()
                    .map(|line| truncate_chars(line, 160)),
                CauseKind::Postponed => None,
                CauseKind::Circle => None,
            };
            let until = if accum.kind == CauseKind::Postponed {
                row.defer_until.clone()
            } else {
                None
            };

            StuckCause {
                id: row.task.id.clone(),
                title: clean_item_title(&row.task.title),
                kind: accum.kind,
                priority: row.task.priority,
                reason,
                until,
                updated_at: row.task.updated_at.clone(),
                pieces: accum.pieces.into_iter().collect(),
                holds,
                held,
            }
        })
        .collect();

    causes.sort_by(|a, b| {
        a.kind
            .cmp(&b.kind)
            .then(b.holds.cmp(&a.holds))
            .then(a.priority.cmp(&b.priority))
            .then(a.id.cmp(&b.id))
    });
    let causes_total = causes.len() as u32;
    causes.truncate(MAX_CAUSES);

    ProgressOverview {
        pieces,
        shared,
        closed_plans,
        outside,
        causes,
        causes_total,
        due,
        active_items,
        next_return_ms: items.next_return_ms(),
        notes,
        items_error,
        plans_error,
        revision,
        elapsed_ms,
        transport,
    }
}
