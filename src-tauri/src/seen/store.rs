//! The files behind `Seen`: one for each workspace with the marks, and one with all visits.

use super::{Mark, OwnChange, PlanMark};
use crate::bd::snapshot::stable_hash;
use std::collections::{BTreeMap, HashMap};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::SystemTime;

const FOLDER: &str = "seen";
const VISITS: &str = "visits.json";
/// The workspaces that were used last keep their marks and their visit.
const MAX_WORKSPACES: usize = 30;

#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub(super) struct Memory {
    workspace: String,
    /// When everything was last marked as seen.
    pub since_ms: f64,
    /// Some issues have no marks, because there were too many.
    pub trimmed: bool,
    /// `None` until the issues were read for the first time.
    pub issues: Option<BTreeMap<String, Mark>>,
    pub plans: Option<BTreeMap<String, PlanMark>>,
}

#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub(super) struct Visit {
    /// The last sign of the user.
    pub last_ms: f64,
    /// The last sign before this visit. `None` during the first one.
    pub since_ms: Option<f64>,
    pub own: BTreeMap<String, OwnChange>,
}

type Visits = BTreeMap<String, Visit>;

/// What a file held when it was last read or written, and how to tell that it is still so.
struct Known<T> {
    value: T,
    stamp: Option<(SystemTime, u64)>,
}

#[derive(Default)]
struct State {
    memories: HashMap<String, Known<Memory>>,
    visits: Option<Known<Visits>>,
    undo: Option<Memory>,
}

pub struct Seen {
    /// `None` when there is no folder for the data of the app: then nothing outlasts a restart.
    folder: Option<PathBuf>,
    state: Mutex<State>,
}

fn stamp(file: &Path) -> Option<(SystemTime, u64)> {
    let metadata = file.metadata().ok()?;
    Some((metadata.modified().ok()?, metadata.len()))
}

/// The value in the file, or the known one while the file is unchanged. Another BeadSpec+ can
/// have written to it.
fn current<T: Default + Clone + serde::de::DeserializeOwned>(
    file: Option<&Path>,
    known: Option<&Known<T>>,
) -> T {
    let Some(file) = file else {
        return known.map(|known| known.value.clone()).unwrap_or_default();
    };
    let now = stamp(file);
    if let Some(known) = known.filter(|known| known.stamp == now) {
        return known.value.clone();
    }
    let Ok(bytes) = std::fs::read(file) else {
        return T::default();
    };
    serde_json::from_slice(&bytes).unwrap_or_else(|error| {
        crate::app_log::warn(&format!("{} cannot be read: {error}", file.display()));
        T::default()
    })
}

fn save<T: serde::Serialize>(file: &Path, value: &T) -> std::io::Result<()> {
    let folder = file.parent().unwrap_or(Path::new("."));
    std::fs::create_dir_all(folder)?;
    let mut new = tempfile::NamedTempFile::new_in(folder)?;
    new.write_all(&serde_json::to_vec(value)?)?;
    new.persist(file).map_err(|error| error.error)?;
    Ok(())
}

fn store<T: serde::Serialize>(file: Option<&Path>, value: T) -> Known<T> {
    if let Some(Err(error)) = file.map(|file| save(file, &value)) {
        crate::app_log::warn(&format!("What was seen cannot be saved: {error}"));
    }
    Known {
        value,
        stamp: file.and_then(stamp),
    }
}

/// Deletes the files of the workspaces that were not used for the longest time.
fn forget_old(folder: &Path) {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return;
    };
    let mut files: Vec<(SystemTime, PathBuf)> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension().is_some_and(|kind| kind == "json")
                && path.file_name().is_some_and(|name| name != VISITS)
        })
        .filter_map(|path| Some((stamp(&path)?.0, path)))
        .collect();
    files.sort();
    let surplus = files.len().saturating_sub(MAX_WORKSPACES);
    for (_, file) in files.into_iter().take(surplus) {
        let _ = std::fs::remove_file(file);
    }
}

impl Seen {
    pub fn new(data_dir: Option<&Path>) -> Self {
        Self {
            folder: data_dir.map(|folder| folder.join(FOLDER)),
            state: Mutex::default(),
        }
    }

    fn file(&self, workspace: &str) -> Option<PathBuf> {
        let name = format!("{:016x}.json", stable_hash([workspace]));
        Some(self.folder.as_ref()?.join(name))
    }

    fn memory(&self, state: &State, workspace: &str) -> Memory {
        let memory: Memory = current(
            self.file(workspace).as_deref(),
            state.memories.get(workspace),
        );
        if memory.workspace == workspace {
            return memory;
        }
        Memory {
            workspace: workspace.to_owned(),
            ..Memory::default()
        }
    }

    fn save_memory(&self, state: &mut State, memory: Memory) {
        let file = self.file(&memory.workspace);
        let is_first = file.as_ref().is_some_and(|file| !file.exists());
        let workspace = memory.workspace.clone();
        let known = store(file.as_deref(), memory);
        state.memories.insert(workspace, known);
        if let Some(folder) = self.folder.as_ref().filter(|_| is_first) {
            forget_old(folder);
        }
    }

    fn change_visit<T>(
        &self,
        state: &mut State,
        workspace: &str,
        change: impl FnOnce(&mut Visit) -> T,
    ) -> T {
        let file = self.folder.as_ref().map(|folder| folder.join(VISITS));
        let mut visits: Visits = current(file.as_deref(), state.visits.as_ref());
        let before = visits.get(workspace).cloned();
        let mut visit = before.clone().unwrap_or_default();
        let result = change(&mut visit);
        if before.as_ref() != Some(&visit) && visit != Visit::default() {
            visits.insert(workspace.to_owned(), visit);
            while visits.len() > MAX_WORKSPACES {
                let oldest = visits
                    .iter()
                    .min_by(|a, b| a.1.last_ms.total_cmp(&b.1.last_ms))
                    .map(|(workspace, _)| workspace.clone());
                visits.remove(&oldest.unwrap_or_default());
            }
            state.visits = Some(store(file.as_deref(), visits));
        }
        result
    }

    pub(super) fn update<T>(
        &self,
        workspace: &str,
        change: impl FnOnce(&mut Memory, &mut Visit) -> T,
    ) -> T {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let before = self.memory(&state, workspace);
        let mut memory = before.clone();
        let result = self.change_visit(&mut state, workspace, |visit| change(&mut memory, visit));
        if memory != before {
            self.save_memory(&mut state, memory);
        }
        result
    }

    pub(super) fn update_visit<T>(
        &self,
        workspace: &str,
        change: impl FnOnce(&mut Visit) -> T,
    ) -> T {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        self.change_visit(&mut state, workspace, change)
    }

    pub(super) fn keep_for_undo(&self, workspace: &str) {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        state.undo = Some(self.memory(&state, workspace));
    }

    /// Takes the last `see_all` back. False when there is none for this workspace.
    pub fn undo_see_all(&self, workspace: &str) -> bool {
        let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(memory) = state.undo.take_if(|memory| memory.workspace == workspace) else {
            return false;
        };
        self.save_memory(&mut state, memory);
        true
    }
}
