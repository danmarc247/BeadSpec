//! Which Beads records are items of work, and the one state each item is in.

use super::parse_ts_ms;
use crate::bd::snapshot::IssueRow;
use std::collections::HashMap;

/// Exactly one per item. The first rule that matches wins, in this order.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize, specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum ItemState {
    Done,
    /// Set aside on purpose, itself or with its group.
    Postponed,
    /// Nobody can go on until somebody decides or solves something.
    Stuck,
    Active,
    /// Something before it is not finished yet, and that is moving.
    Waiting,
    Ready,
}

/// Why a closed record is not counted as finished work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum DropRule {
    Replaced,
    Duplicate,
    Dismissed,
    NotPlanned,
}

/// What a stuck item waits for. Sorted by what a reader should see first.
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    PartialOrd,
    Ord,
    serde::Serialize,
    serde::Deserialize,
    specta::Type,
)]
#[serde(rename_all = "snake_case")]
pub enum CauseKind {
    Decision,
    Marked,
    /// The items wait for each other.
    Circle,
    Postponed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    /// A record that Beads or Gas City keeps for itself, or a milestone.
    System,
    Dropped(DropRule),
    /// Holds other items; only what is inside counts.
    Group,
    Item(ItemState),
}

/// Deeper nesting only happens in damaged data, such as a group inside itself.
const MAX_DEPTH: usize = 64;

pub fn is_question(row: &IssueRow) -> bool {
    row.task.labels.iter().any(|label| label == "human")
}

/// Whether an open record is set aside at this time. bd changes the status back only when
/// something asks for ready work, so once the time has passed, the status alone is out of date.
fn is_put_off(row: &IssueRow, now_ms: f64) -> bool {
    row.task.status == "deferred"
        && !row
            .defer_until
            .as_deref()
            .and_then(parse_ts_ms)
            .is_some_and(|until| until <= now_ms)
}

fn is_system(row: &IssueRow) -> bool {
    row.task.is_system
        || matches!(row.task.status.as_str(), "pinned" | "deleted" | "tombstone")
        || row.task.task_type == "milestone"
}

fn drop_rule(row: &IssueRow) -> Option<DropRule> {
    if row.task.status != "closed" {
        return None;
    }
    // The old record holds the edge to the one that took its place.
    for link in &row.links {
        match link.kind.as_str() {
            "supersedes" => return Some(DropRule::Replaced),
            "duplicates" => return Some(DropRule::Duplicate),
            _ => {}
        }
    }
    let reason = row.close_reason.as_deref().unwrap_or("").to_lowercase();
    // Only the exact word, alone or before punctuation: "Duplicate rows removed" is work.
    match reason.split([':', '.', ',', ';']).next()?.trim() {
        "dismissed" if is_question(row) => Some(DropRule::Dismissed),
        "duplicate" => Some(DropRule::Duplicate),
        "wontfix" | "won't fix" | "obsolete" | "not planned" | "cancelled" | "canceled" => {
            Some(DropRule::NotPlanned)
        }
        _ => None,
    }
}

/// Every record with its role, and for stuck items the record they wait for.
pub struct Items<'a> {
    pub rows: Vec<&'a IssueRow>,
    pub parents: Vec<Option<usize>>,
    /// Open records that have to be finished first. Does not include those of the group.
    pub blockers: Vec<Vec<usize>>,
    pub roles: Vec<Role>,
    /// Set aside, and the time to go on has not come.
    pub put_off: Vec<bool>,
    causes: Vec<Option<usize>>,
    in_circle: Vec<bool>,
}

impl<'a> Items<'a> {
    pub fn new(rows: Vec<&'a IssueRow>, now_ms: f64) -> Self {
        let count = rows.len();
        let put_off = rows.iter().map(|row| is_put_off(row, now_ms)).collect();
        let index: HashMap<&str, usize> = rows
            .iter()
            .enumerate()
            .map(|(i, row)| (row.task.id.as_str(), i))
            .collect();
        let open: Vec<bool> = rows.iter().map(|row| row.task.status != "closed").collect();

        let mut parents = vec![None; count];
        for (i, row) in rows.iter().enumerate() {
            parents[i] = row
                .links
                .iter()
                .find(|link| link.kind == "parent-child")
                .map(|link| link.target.as_str())
                .or(row.parent.as_deref())
                .and_then(|id| index.get(id).copied())
                .filter(|&parent| parent != i);
        }

        let outside_work: Vec<Option<Role>> = rows
            .iter()
            .map(|row| {
                if is_system(row) {
                    Some(Role::System)
                } else {
                    drop_rule(row).map(Role::Dropped)
                }
            })
            .collect();
        let mut is_group = vec![false; count];
        let mut open_children: HashMap<usize, Vec<usize>> = HashMap::new();
        for i in 0..count {
            let Some(parent) = parents[i] else { continue };
            is_group[parent] |= outside_work[i].is_none();
            if open[i] {
                open_children.entry(parent).or_default().push(i);
            }
        }

        let mut blockers = vec![Vec::new(); count];
        for (i, row) in rows.iter().enumerate().filter(|(i, _)| open[*i]) {
            for link in &row.links {
                let Some(&target) = index.get(link.target.as_str()) else {
                    continue;
                };
                match link.kind.as_str() {
                    "blocks" | "conditional-blocks" if open[target] => blockers[i].push(target),
                    // Beads waits for what is inside the target, not for the target.
                    "waits-for" => blockers[i]
                        .extend(open_children.get(&target).into_iter().flatten().copied()),
                    _ => {}
                }
            }
            if blockers[i].len() > 1 {
                blockers[i].sort_unstable();
                blockers[i].dedup();
            }
        }

        let roles = outside_work
            .iter()
            .enumerate()
            .map(|(i, role)| {
                role.unwrap_or(if is_group[i] {
                    Role::Group
                } else {
                    Role::Item(ItemState::Ready)
                })
            })
            .collect();

        let mut items = Self {
            rows,
            parents,
            blockers,
            roles,
            put_off,
            causes: vec![None; count],
            in_circle: vec![false; count],
        };
        items.find_causes(&open);
        for i in 0..count {
            if let Role::Item(_) = items.roles[i] {
                items.roles[i] = Role::Item(items.state(i, &open));
            }
        }
        items
    }

    /// The record itself and the groups around it, from the inside out.
    pub fn with_groups(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(Some(i), |&at| self.parents[at]).take(MAX_DEPTH)
    }

    /// The next time at which something that is put off can go on.
    pub fn next_return_ms(&self) -> Option<f64> {
        (0..self.rows.len())
            .filter(|&i| self.put_off[i] && self.roles[i] != Role::System)
            .filter_map(|i| parse_ts_ms(self.rows[i].defer_until.as_deref()?))
            .min_by(f64::total_cmp)
    }

    /// Whether an open record, or an open group around it, is put off.
    pub fn is_set_aside(&self, i: usize) -> bool {
        self.with_groups(i)
            .take_while(|&at| self.rows[at].task.status != "closed")
            .any(|at| self.put_off[at])
    }

    /// The groups around a record for as long as they are open.
    fn open_groups<'b>(&'b self, i: usize, open: &'b [bool]) -> impl Iterator<Item = usize> + 'b {
        self.with_groups(i).skip(1).take_while(|&group| open[group])
    }

    fn state(&self, i: usize, open: &[bool]) -> ItemState {
        let status = self.rows[i].task.status.as_str();
        let is_active = matches!(status, "in_progress" | "hooked");
        if status == "closed" {
            ItemState::Done
        } else if self.put_off[i]
            || (!is_active && self.open_groups(i, open).any(|group| self.put_off[group]))
        {
            ItemState::Postponed
        } else if self.own_cause(i).is_some() || (!is_active && self.causes[i].is_some()) {
            ItemState::Stuck
        } else if is_active {
            ItemState::Active
        } else if !self.blockers[i].is_empty()
            || self
                .open_groups(i, open)
                .any(|group| !self.blockers[group].is_empty())
        {
            ItemState::Waiting
        } else {
            ItemState::Ready
        }
    }

    /// Whether an open record holds others up by itself.
    fn own_cause(&self, i: usize) -> Option<CauseKind> {
        if is_question(self.rows[i]) {
            return Some(CauseKind::Decision);
        }
        match self.rows[i].task.status.as_str() {
            "blocked" => Some(CauseKind::Marked),
            _ if self.put_off[i] => Some(CauseKind::Postponed),
            _ => None,
        }
    }

    /// What the item waits for, if somebody has to act on it.
    pub fn cause(&self, i: usize) -> Option<(usize, CauseKind)> {
        let cause = self.causes[i]?;
        Some((cause, self.kind_of(cause)))
    }

    /// Whether the item is part of a circle, not only behind one.
    pub fn in_circle(&self, i: usize) -> bool {
        self.in_circle[i]
    }

    fn kind_of(&self, cause: usize) -> CauseKind {
        if self.in_circle[cause] {
            CauseKind::Circle
        } else {
            self.own_cause(cause).unwrap_or(CauseKind::Marked)
        }
    }

    /// Follows open blockers, a record's own and those of its groups, to something that
    /// nobody is moving. Tarjan's algorithm: one visit per record and edge, and records
    /// that wait for each other come out as one component.
    fn find_causes(&mut self, open: &[bool]) {
        const NEW: usize = usize::MAX;
        let count = self.rows.len();
        let (mut order, mut low) = (vec![NEW; count], vec![NEW; count]);
        let mut on_path = vec![false; count];
        let (mut path, mut work) = (Vec::new(), Vec::new());
        let mut next = 0;

        for start in 0..count {
            if !open[start] || order[start] != NEW {
                continue;
            }
            work.push((start, 0));
            while let Some(top) = work.last_mut() {
                let (i, edge) = *top;
                top.1 += 1;
                if edge == 0 {
                    (order[i], low[i]) = (next, next);
                    next += 1;
                    on_path[i] = true;
                    path.push(i);
                }
                if let Some(before) = self.held_by(i, edge, open) {
                    if order[before] == NEW {
                        work.push((before, 0));
                    } else if on_path[before] {
                        low[i] = low[i].min(order[before]);
                    }
                    continue;
                }
                work.pop();
                if let Some(&(waiting, _)) = work.last() {
                    low[waiting] = low[waiting].min(low[i]);
                }
                if low[i] != order[i] {
                    continue;
                }
                // `i` closes a component: everything on the path since `i`.
                let from = path.iter().rposition(|&at| at == i).unwrap_or(0);
                let circle = path.split_off(from);
                let waits_for_itself = circle.len() > 1 || self.blockers[i].contains(&i);
                let cause = if waits_for_itself {
                    circle.iter().copied().min()
                } else if self.own_cause(i).is_some() {
                    Some(i)
                } else {
                    (0..)
                        .map_while(|edge| self.held_by(i, edge, open))
                        .filter_map(|before| self.causes[before])
                        .min_by_key(|&cause| self.kind_of(cause))
                };
                for at in circle {
                    on_path[at] = false;
                    self.causes[at] = cause;
                    self.in_circle[at] = waits_for_itself;
                }
            }
        }
    }

    /// The n-th thing an open record waits for: its blockers, then its group.
    fn held_by(&self, i: usize, edge: usize, open: &[bool]) -> Option<usize> {
        // Somebody works on it, so what is behind it waits for its turn. The status of a
        // group says nothing about what holds the group.
        let is_moving = self.roles[i] != Role::Group
            && matches!(self.rows[i].task.status.as_str(), "in_progress" | "hooked");
        if is_moving || self.own_cause(i).is_some() {
            return None;
        }
        let blockers = &self.blockers[i];
        if edge < blockers.len() {
            return Some(blockers[edge]);
        }
        (edge == blockers.len())
            .then_some(self.parents[i])
            .flatten()
            .filter(|&parent| open[parent])
    }
}
