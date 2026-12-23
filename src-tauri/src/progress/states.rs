//! Which Beads records are items of work, and the one state each item is in.

use serde_json::Value;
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

/// Same list as `is_system` of the issue list, plus `milestone`, which holds no work.
const SYSTEM_TYPES: [&str; 10] = [
    "gate",
    "molecule",
    "event",
    "message",
    "session",
    "convoy",
    "agent",
    "role",
    "rig",
    "milestone",
];

/// Deeper nesting only happens in damaged data, such as a group inside itself.
const MAX_DEPTH: usize = 64;

pub fn text<'a>(issue: &'a Value, key: &str) -> &'a str {
    issue[key].as_str().unwrap_or("")
}

pub fn labels(issue: &Value) -> impl Iterator<Item = &str> {
    issue["labels"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

pub fn is_question(issue: &Value) -> bool {
    labels(issue).any(|label| label == "human")
}

fn is_system(issue: &Value) -> bool {
    issue["ephemeral"] == true
        || issue["is_template"] == true
        || matches!(text(issue, "status"), "pinned" | "deleted" | "tombstone")
        || SYSTEM_TYPES.contains(&text(issue, "issue_type"))
}

fn edges(issue: &Value) -> impl Iterator<Item = (&str, &str)> {
    issue["dependencies"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|edge| (text(edge, "type"), text(edge, "depends_on_id")))
}

fn drop_rule(issue: &Value) -> Option<DropRule> {
    if text(issue, "status") != "closed" {
        return None;
    }
    // The old record holds the edge to the one that took its place.
    for (kind, _) in edges(issue) {
        match kind {
            "supersedes" => return Some(DropRule::Replaced),
            "duplicates" => return Some(DropRule::Duplicate),
            _ => {}
        }
    }
    let reason = text(issue, "close_reason").to_lowercase();
    // Only the exact word, alone or before punctuation: "Duplicate rows removed" is work.
    match reason.split([':', '.', ',', ';']).next()?.trim() {
        "dismissed" if is_question(issue) => Some(DropRule::Dismissed),
        "duplicate" => Some(DropRule::Duplicate),
        "wontfix" | "won't fix" | "obsolete" | "not planned" | "cancelled" | "canceled" => {
            Some(DropRule::NotPlanned)
        }
        _ => None,
    }
}

/// Every record with its role, and for stuck items the record they wait for.
pub struct Items<'a> {
    pub issues: &'a [Value],
    pub parents: Vec<Option<usize>>,
    /// Open records that have to be finished first. Does not include those of the group.
    pub blockers: Vec<Vec<usize>>,
    pub roles: Vec<Role>,
    causes: Vec<Option<usize>>,
    in_circle: Vec<bool>,
}

impl<'a> Items<'a> {
    pub fn new(issues: &'a [Value]) -> Self {
        let count = issues.len();
        let index: HashMap<&str, usize> = issues
            .iter()
            .enumerate()
            .map(|(i, issue)| (text(issue, "id"), i))
            .collect();
        let open: Vec<bool> = issues
            .iter()
            .map(|issue| text(issue, "status") != "closed")
            .collect();

        let mut parents = vec![None; count];
        for (i, issue) in issues.iter().enumerate() {
            parents[i] = edges(issue)
                .find(|(kind, _)| *kind == "parent-child")
                .map(|(_, id)| id)
                .or_else(|| issue["parent"].as_str())
                .and_then(|id| index.get(id).copied())
                .filter(|&parent| parent != i);
        }

        let outside_work: Vec<Option<Role>> = issues
            .iter()
            .map(|issue| {
                if is_system(issue) {
                    Some(Role::System)
                } else {
                    drop_rule(issue).map(Role::Dropped)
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
        for (i, issue) in issues.iter().enumerate().filter(|(i, _)| open[*i]) {
            for (kind, id) in edges(issue) {
                let Some(&target) = index.get(id) else {
                    continue;
                };
                match kind {
                    "blocks" | "conditional-blocks" if open[target] => blockers[i].push(target),
                    // Beads waits for what is inside the target, not for the target.
                    "waits-for" => blockers[i]
                        .extend(open_children.get(&target).into_iter().flatten().copied()),
                    _ => {}
                }
            }
        }

        let mut items = Self {
            issues,
            parents,
            blockers,
            roles: outside_work
                .iter()
                .enumerate()
                .map(|(i, role)| {
                    role.unwrap_or(if is_group[i] {
                        Role::Group
                    } else {
                        Role::Item(ItemState::Ready)
                    })
                })
                .collect(),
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

    /// The groups around a record for as long as they are open.
    fn open_groups<'b>(&'b self, i: usize, open: &'b [bool]) -> impl Iterator<Item = usize> + 'b {
        self.with_groups(i)
            .skip(1)
            .take_while(|&group| open[group])
    }

    fn state(&self, i: usize, open: &[bool]) -> ItemState {
        let status = text(&self.issues[i], "status");
        let is_active = matches!(status, "in_progress" | "hooked");
        let is_deferred = |at: usize| text(&self.issues[at], "status") == "deferred";
        if status == "closed" {
            ItemState::Done
        } else if is_deferred(i) || (!is_active && self.open_groups(i, open).any(is_deferred)) {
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
        if is_question(&self.issues[i]) {
            return Some(CauseKind::Decision);
        }
        match text(&self.issues[i], "status") {
            "blocked" => Some(CauseKind::Marked),
            "deferred" => Some(CauseKind::Postponed),
            _ => None,
        }
    }

    /// What the item waits for, if somebody has to act on it.
    pub fn cause(&self, i: usize) -> Option<(usize, CauseKind)> {
        let cause = self.causes[i]?;
        Some((cause, self.kind_of(cause)))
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
        let count = self.issues.len();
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
            && matches!(text(&self.issues[i], "status"), "in_progress" | "hooked");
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
