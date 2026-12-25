//! What an action needs to be undone, kept in BeadSpec+'s own data folder.
//!
//! One file per action, written before the action runs, so that it is still there after a crash
//! or a restart. The files hold texts of issues: only the user can read them, and they are
//! deleted by age, number and size.
use super::rows::Memento;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub entries_per_project: usize,
    pub entry_bytes: u64,
    pub total_bytes: u64,
    pub age: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        const MB: u64 = 1024 * 1024;
        Self {
            entries_per_project: 50,
            entry_bytes: 20 * MB,
            total_bytes: 200 * MB,
            age: Duration::from_secs(30 * 24 * 60 * 60),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub project: String,
    pub action: String,
    /// What was done, as the message said it.
    pub title: String,
    pub memento: Memento,
}

/// An entry without its issues, which can be many megabytes.
#[derive(Deserialize)]
struct Head {
    id: String,
    project: String,
    title: String,
}

/// An entry as it is listed.
#[derive(Debug, Clone, PartialEq, Serialize, specta::Type)]
pub struct UndoInfo {
    pub id: String,
    pub title: String,
    /// Milliseconds since 1970.
    pub made_at: f64,
}

pub struct UndoStore {
    root: PathBuf,
    limits: Limits,
}

struct Stored {
    path: PathBuf,
    made_at: SystemTime,
    bytes: u64,
}

impl UndoStore {
    pub fn new(root: PathBuf, limits: Limits) -> Self {
        Self { root, limits }
    }

    /// In the folder that Tauri calls `app_data_dir`.
    pub fn in_app_data() -> Result<Self, String> {
        let folder = crate::paths::app_data_dir().ok_or("The data folder was not found")?;
        Ok(Self::new(folder.join("undo"), Limits::default()))
    }

    pub fn entry_limit(&self) -> u64 {
        self.limits.entry_bytes
    }

    fn folder(&self, project: &str) -> PathBuf {
        let hash = Sha256::digest(project.as_bytes());
        let name: String = hash[..8].iter().map(|byte| format!("{byte:02x}")).collect();
        self.root.join(name)
    }

    fn path(&self, project: &str, id: &str) -> Result<PathBuf, String> {
        if made_at(id).is_none() {
            return Err("This cannot be undone any more".into());
        }
        Ok(self.folder(project).join(format!("{id}.json")))
    }

    /// Save a new entry or replace one. Older entries make room for it.
    pub fn save(&self, entry: &Entry) -> Result<(), String> {
        let text = serde_json::to_vec(entry).map_err(|error| error.to_string())?;
        if text.len() as u64 > self.limits.entry_bytes {
            return Err(format!(
                "It needs more than {} MB",
                self.limits.entry_bytes / (1024 * 1024)
            ));
        }
        let path = self.path(&entry.project, &entry.id)?;
        let folder = self.folder(&entry.project);
        write_private(&folder, &path, &text).map_err(|error| error.to_string())?;
        self.tidy(&path);
        Ok(())
    }

    /// What can be undone in a project, newest first.
    pub fn list(&self, project: &str) -> Vec<UndoInfo> {
        let mut stored = files_in(&self.folder(project));
        stored.sort_by(|a, b| b.path.cmp(&a.path));
        stored
            .iter()
            .filter(|file| !self.is_old(file))
            .filter_map(|file| read::<Head>(&file.path))
            .filter(|entry| entry.project == project)
            .map(|entry| UndoInfo {
                made_at: made_at(&entry.id).unwrap_or(0) as f64,
                id: entry.id,
                title: entry.title,
            })
            .collect()
    }

    pub fn get(&self, project: &str, id: &str) -> Result<Entry, String> {
        read::<Entry>(&self.path(project, id)?)
            .filter(|entry| entry.project == project)
            .ok_or_else(|| "This cannot be undone any more".into())
    }

    pub fn remove(&self, project: &str, id: &str) {
        if let Ok(path) = self.path(project, id) {
            let _ = std::fs::remove_file(path);
        }
    }

    fn is_old(&self, file: &Stored) -> bool {
        file.made_at
            .elapsed()
            .is_ok_and(|age| age > self.limits.age)
    }

    /// Delete what is over a limit, oldest first, but never the entry at `keep`.
    fn tidy(&self, keep: &Path) {
        let folders = std::fs::read_dir(&self.root).into_iter().flatten();
        let mut left = Vec::new();
        for folder in folders.flatten().map(|entry| entry.path()) {
            let mut files = files_in(&folder);
            files.sort_by(|a, b| b.path.cmp(&a.path));
            for (at, file) in files.into_iter().enumerate() {
                let over = at >= self.limits.entries_per_project || self.is_old(&file);
                if over && file.path != keep {
                    let _ = std::fs::remove_file(&file.path);
                } else {
                    left.push(file);
                }
            }
            // Only works while it is empty.
            let _ = std::fs::remove_dir(&folder);
        }
        // By ID, not only by time: several entries can be made in the same millisecond.
        left.sort_by_cached_key(|file| {
            std::cmp::Reverse((
                file.path == keep,
                file.path.file_name().map(ToOwned::to_owned),
            ))
        });
        let mut total = 0;
        for file in left {
            total += file.bytes;
            if total > self.limits.total_bytes && file.path != keep {
                let _ = std::fs::remove_file(file.path);
            }
        }
    }
}

/// An ID that sorts by time and is also different in another BeadSpec+ that runs now.
pub fn new_id() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let now = now.unwrap_or_default().as_millis();
    let next = NEXT.fetch_add(1, Ordering::Relaxed);
    format!("{now:014}-{next:06}-{}", std::process::id())
}

fn made_at(id: &str) -> Option<u64> {
    let is_id = !id.is_empty() && id.chars().all(|c| c.is_ascii_digit() || c == '-');
    is_id.then(|| id.split('-').next()?.parse().ok()).flatten()
}

fn files_in(folder: &Path) -> Vec<Stored> {
    let files = std::fs::read_dir(folder).into_iter().flatten().flatten();
    files
        .filter_map(|file| {
            let path = file.path();
            let id = path.file_name()?.to_str()?.strip_suffix(".json")?;
            let made_at = UNIX_EPOCH.checked_add(Duration::from_millis(made_at(id)?))?;
            let bytes = file.metadata().ok()?.len();
            Some(Stored {
                path,
                made_at,
                bytes,
            })
        })
        .collect()
}

fn read<T: DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// Written next to its place and then moved there, so that there is never half a file.
/// `NamedTempFile` creates files that only the user can read.
pub(crate) fn write_private(folder: &Path, path: &Path, text: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(folder)?;
    let mut file = tempfile::NamedTempFile::new_in(folder)?;
    file.write_all(text)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(project: &str, id: String, text: &str) -> Entry {
        Entry {
            id,
            project: project.into(),
            action: "beads.delete".into(),
            title: text.into(),
            memento: Memento::default(),
        }
    }
    fn id_at(age: Duration, n: u32) -> String {
        let at = SystemTime::now().duration_since(UNIX_EPOCH).unwrap() - age;
        format!("{:014}-{n:06}-1", at.as_millis())
    }
    fn store(limits: Limits) -> (tempfile::TempDir, UndoStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = UndoStore::new(dir.path().join("undo"), limits);
        (dir, store)
    }

    fn titles(store: &UndoStore, project: &str) -> Vec<String> {
        let entries = store.list(project).into_iter();
        entries.map(|entry| entry.title).collect()
    }

    #[test]
    fn entries_stay_with_their_project_and_survive_a_restart() {
        let (dir, store) = store(Limits::default());
        let (a, b) = (entry("/a", new_id(), "first"), entry("/a", new_id(), "2"));
        store.save(&a).unwrap();
        store.save(&b).unwrap();
        store.save(&entry("/b", new_id(), "other")).unwrap();
        let again = UndoStore::new(dir.path().join("undo"), Limits::default());
        assert_eq!(titles(&again, "/a"), ["2", "first"]);
        assert!(again.list("/a")[0].made_at > 1.7e12);
        assert_eq!(again.get("/a", &a.id).unwrap(), a);
        assert!(again.get("/b", &a.id).is_err());
        again.remove("/a", &b.id);
        assert_eq!(titles(&again, "/a"), ["first"]);
    }

    #[test]
    fn an_id_cannot_leave_the_folder() {
        let (dir, store) = store(Limits::default());
        std::fs::write(dir.path().join("x.json"), "{}").unwrap();
        store.remove("/a", "../../x");
        assert!(store.get("/a", "../../x").is_err());
        assert!(dir.path().join("x.json").exists());
    }

    #[test]
    fn old_and_surplus_entries_go_first() {
        let (_dir, store) = store(Limits {
            entries_per_project: 2,
            age: Duration::from_secs(60),
            ..Limits::default()
        });
        for (n, age) in [(1, 90), (2, 30), (3, 20), (4, 10)] {
            let id = id_at(Duration::from_secs(age), n);
            store.save(&entry("/a", id, &n.to_string())).unwrap();
        }
        assert_eq!(titles(&store, "/a"), ["4", "3"]);
    }

    #[test]
    fn the_size_is_limited_for_one_entry_and_for_all() {
        let (dir, store) = store(Limits {
            entry_bytes: 2000,
            total_bytes: 2500,
            ..Limits::default()
        });
        assert!(store
            .save(&entry("/a", new_id(), &"x".repeat(2000)))
            .is_err());
        for project in ["/a", "/b", "/c"] {
            store
                .save(&entry(project, new_id(), &"x".repeat(1000)))
                .unwrap();
        }
        assert!(store.list("/a").is_empty());
        assert_eq!(store.list("/b").len() + store.list("/c").len(), 2);
        // The next one also clears the folder that is empty now.
        store.save(&entry("/c", new_id(), "small")).unwrap();
        let folders = std::fs::read_dir(dir.path().join("undo")).unwrap().count();
        assert_eq!(folders, 2);
    }

    #[test]
    fn the_older_of_two_entries_from_the_same_millisecond_goes_first() {
        // Whatever order the folders are read in, one of these two directions would fail.
        for (older, newer) in [("/a", "/b"), ("/b", "/a")] {
            let (_dir, store) = store(Limits {
                entry_bytes: 2000,
                total_bytes: 2500,
                ..Limits::default()
            });
            let at = id_at(Duration::ZERO, 0);
            let id = |n: u32| at.replace("-000000-", &format!("-{n:06}-"));
            for (project, n) in [(older, 1), (newer, 2), ("/c", 3)] {
                let entry = entry(project, id(n), &"x".repeat(1000));
                store.save(&entry).unwrap();
            }
            assert!(store.list(older).is_empty());
            assert_eq!(store.list(newer).len(), 1);
        }
    }

    #[cfg(unix)]
    #[test]
    fn only_the_user_can_read_it() {
        use std::os::unix::fs::PermissionsExt;
        let (_dir, store) = store(Limits::default());
        let entry = entry("/a", new_id(), "x");
        store.save(&entry).unwrap();
        let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&store.folder("/a")), 0o700);
        assert_eq!(mode(&store.path("/a", &entry.id).unwrap()), 0o600);
    }

    #[test]
    fn a_damaged_file_is_ignored() {
        let (_dir, store) = store(Limits::default());
        let good = entry("/a", new_id(), "x");
        store.save(&good).unwrap();
        let bad = store.path("/a", &new_id()).unwrap();
        std::fs::write(bad, "{\"id\":").unwrap();
        assert_eq!(titles(&store, "/a"), ["x"]);
    }
}
