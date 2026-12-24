//! Adds, updates, removes and repairs packs of a city with `gc import`.
//!
//! A change is first made in a copy of the configuration. Only a change that was tried there
//! can then be made in the city, with the same commands. The files are saved before, and are
//! put back when Gas City refuses the change or could not start with it.
use super::model::*;
use crate::gascity::host::{GcFailure, Host, GC_TIMEOUT};
use crate::gascity::model::CityState;
use crate::gascity::settings::{edit, model::CityEdit};
use crate::gascity::{City, GasCity};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use toml_edit::{DocumentMut, Item, TableLike, Value};

/// Everything that `gc import` writes in a city.
const FILES: [&str; 3] = ["pack.toml", "city.toml", "packs.lock"];
/// The first download of a repository takes the longest.
const IMPORT_TIMEOUT: Duration = Duration::from_secs(180);
/// A larger city folder is not a configuration any more.
const MAX_COPY_FILES: usize = 5_000;
const MAX_COPY_BYTES: u64 = 50 * 1024 * 1024;

/// `None` for a file that does not exist.
type Texts = [Option<String>; 3];
type Command = Vec<String>;
/// Version and commit of each source in `packs.lock`.
type Locked = BTreeMap<String, (Option<String>, Option<String>)>;

/// The changes that were tried, and the way back from the ones that were made.
pub struct PackChanges {
    /// Survives a restart, so that a change can still be undone then.
    folder: Option<PathBuf>,
    tried: tokio::sync::Mutex<HashMap<String, Tried>>,
    count: AtomicU64,
}

/// The newest preview of a city.
struct Tried {
    id: String,
    change: PackChange,
    commands: Vec<Command>,
    before: Texts,
    after: Locked,
    was_broken: bool,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    city: String,
    at: String,
    change: PackChange,
    before: Texts,
    /// `None` while the change runs. It stays that way only when BeadSpec+ was ended then.
    after: Option<Texts>,
}

impl PackChanges {
    pub fn new(data: Option<PathBuf>) -> Self {
        Self {
            folder: data.map(|folder| folder.join("pack-changes")),
            tried: tokio::sync::Mutex::default(),
            count: AtomicU64::new(0),
        }
    }

    fn file(&self, city: &str) -> Result<PathBuf, String> {
        let folder = self.folder.as_ref();
        let folder = folder.ok_or("BeadSpec+ has no folder to save the files in")?;
        let name = super::inventory::hex(city.as_bytes());
        Ok(folder.join(format!("{name}.json")))
    }

    fn save(&self, saved: &Saved) -> Result<(), String> {
        let file = self.file(&saved.city)?;
        let part = file.with_extension("part");
        serde_json::to_vec(saved)
            .map_err(io::Error::other)
            .and_then(|text| {
                std::fs::create_dir_all(file.parent().unwrap_or(&file))?;
                std::fs::write(&part, text)?;
                std::fs::rename(&part, &file)
            })
            .map_err(|error| format!("Could not save the files of the city: {error}"))
    }

    fn saved(&self, city: &str) -> Option<Saved> {
        serde_json::from_slice(&std::fs::read(self.file(city).ok()?).ok()?).ok()
    }

    fn forget(&self, city: &str) {
        if let Ok(file) = self.file(city) {
            let _ = std::fs::remove_file(file);
        }
    }

    /// The files did not change, so the change before is still the last one.
    fn keep(&self, city: &str, earlier: Option<Saved>) -> Result<(), String> {
        match earlier {
            Some(earlier) => self.save(&earlier),
            None => {
                self.forget(city);
                Ok(())
            }
        }
    }

    /// The change that can be undone now. While a change runs, the files are between two states.
    pub(crate) fn last(&self, city: &str) -> Option<PackUndo> {
        let _idle = self.tried.try_lock().ok()?;
        self.undo(city)
    }

    /// The change that can be undone now: nobody touched the files since.
    fn undo(&self, city: &str) -> Option<PackUndo> {
        let saved = self.saved(city)?;
        let now = read(Path::new(city)).ok()?;
        let interrupted = saved.after.is_none();
        let possible = if interrupted {
            now != saved.before
        } else {
            saved.after.as_ref() == Some(&now)
        };
        possible.then_some(PackUndo {
            change: saved.change,
            at: saved.at,
            interrupted,
        })
    }
}

impl GasCity {
    /// The packs of a city, and the last change if it can be undone.
    pub async fn packs_and_undo(
        &self,
        city_path: &str,
        changes: &PackChanges,
    ) -> Result<CityPacks, String> {
        let mut packs = self.packs(city_path).await?;
        packs.undo = changes.last(city_path);
        Ok(packs)
    }

    /// Makes the change in a copy of the configuration. The city is only read.
    pub async fn preview_pack_change(
        &self,
        city_path: &str,
        change: PackChange,
        changes: &PackChanges,
    ) -> Result<PackPreview, String> {
        let mut tried = changes.tried.lock().await;
        tried.remove(city_path);
        let city = self.open_local(city_path).await?;
        let folder = Path::new(&city.files.path);
        let change = resolved(change, folder)?;
        let commands = commands(&change)?;
        may_change(&city, &change)?;
        let before = read(folder)?;
        let broken = validate(&city, folder).await.err();
        let trial = if change == PackChange::Repair {
            // It downloads into the folder that all cities share, so there is nothing to try.
            Trial::unchanged(commands, &before)
        } else {
            try_in_copy(&city, &change, commands, broken.is_some()).await?
        };
        let id = changes.count.fetch_add(1, Ordering::Relaxed).to_string();
        let old = locked(&before);
        let new = locked(&trial.after);
        let packs = moves(&old, &new);
        let contents = match &change {
            _ if trial.refused.is_some() => Vec::new(),
            PackChange::Add(wanted) | PackChange::Update(wanted) => {
                let own = written(&trial.after, wanted).map(|source| {
                    let commit = new.get(&source).and_then(|(_, commit)| commit.clone());
                    (source, commit.unwrap_or_default())
                });
                downloaded(own, &packs, self.tools.home()).await?
            }
            _ => Vec::new(),
        };
        let preview = PackPreview {
            id: id.clone(),
            commands: trial.commands.clone(),
            files: file_changes(&before, &trial.after),
            packs,
            contents,
            refused: trial.refused,
            broken,
        };
        if preview.refused.is_none() {
            let entry = Tried {
                id,
                change,
                commands: trial.commands,
                before,
                after: new,
                was_broken: preview.broken.is_some(),
            };
            tried.insert(city_path.to_owned(), entry);
        }
        Ok(preview)
    }

    /// Makes the change of the preview with this id.
    pub async fn apply_pack_change(
        &self,
        city_path: &str,
        id: &str,
        changes: &PackChanges,
    ) -> Result<PackOutcome, String> {
        let mut all = changes.tried.lock().await;
        let stale = "This preview is no longer current. Look at the change again";
        let tried = all.remove(city_path).filter(|tried| tried.id == id);
        let tried = tried.ok_or(stale)?;
        let city = self.open_local(city_path).await?;
        let folder = Path::new(&city.files.path);
        if read(folder)? != tried.before {
            return Err(
                "The settings of the city were changed in the meantime. Look at the change again"
                    .into(),
            );
        }
        let earlier = changes.saved(city_path);
        let mut saved = Saved {
            city: city_path.to_owned(),
            at: chrono::Utc::now().to_rfc3339(),
            change: tried.change.clone(),
            before: tried.before.clone(),
            after: None,
        };
        changes.save(&saved)?;

        let made = make(&city, folder, &tried.change, &tried.commands).await;
        let mut problem = made.err();
        if problem.is_none() && tried.change != PackChange::Repair {
            let got = read(folder).map(|texts| locked(&texts));
            if commits(&got.unwrap_or_default()) != commits(&tried.after) {
                problem = Some("Gas City took other versions than in the preview".into());
            }
        }
        let mut still_broken = None;
        if problem.is_none() {
            match validate(&city, folder).await {
                Err(reason) if tried.was_broken => still_broken = Some(reason),
                result => problem = result.err(),
            }
        }
        if let Some(reason) = problem {
            put_back(&city, folder, &tried.before).await?;
            changes.keep(city_path, earlier)?;
            return Ok(PackOutcome {
                undone: Some(reason),
                broken: None,
            });
        }
        saved.after = Some(read(folder)?);
        if saved.after.as_ref() == Some(&saved.before) {
            changes.keep(city_path, earlier)?;
        } else {
            changes.save(&saved)?;
        }
        Ok(PackOutcome {
            undone: None,
            broken: still_broken,
        })
    }

    /// Puts the files back as they were before the last change.
    pub async fn undo_pack_change(
        &self,
        city_path: &str,
        changes: &PackChanges,
    ) -> Result<PackOutcome, String> {
        let mut tried = changes.tried.lock().await;
        tried.remove(city_path);
        let city = self.open_local(city_path).await?;
        let saved = changes.saved(city_path);
        let saved = saved.filter(|_| changes.undo(city_path).is_some()).ok_or(
            "The settings of the city were changed since then, so this can no longer be undone",
        )?;
        let folder = Path::new(&city.files.path);
        put_back(&city, folder, &saved.before).await?;
        changes.forget(city_path);
        Ok(PackOutcome {
            undone: None,
            broken: validate(&city, folder).await.err(),
        })
    }

    async fn open_local(&self, city_path: &str) -> Result<City, String> {
        if Host::resolve(city_path, &self.tools)?.0.is_remote() {
            return Err("BeadSpec+ changes packs only in cities on this computer".into());
        }
        let city = self.open(city_path).await?;
        if !city.files.exists {
            return Err(format!("{} has no city.toml", city.files.path));
        }
        Ok(city)
    }
}

/// The change with the full path of a folder, which is the same in the copy and in the city.
fn resolved(change: PackChange, city: &Path) -> Result<PackChange, String> {
    let PackChange::Add(mut wanted) = change else {
        return Ok(change);
    };
    wanted.source = super::source::resolve(&wanted.source, city, crate::paths::home_dir())?;
    Ok(PackChange::Add(wanted))
}

/// The source of a pack as Gas City wrote it. A folder in a repository gets another one.
fn written([pack, city, _]: &Texts, wanted: &PackWanted) -> Option<String> {
    let table = |text: &Option<String>| text.as_ref()?.parse::<toml::Table>().ok();
    let source = |imports: Option<&toml::Value>| {
        let source = imports?.get(&wanted.name)?.get("source")?.as_str()?;
        Some(source.to_owned())
    };
    match &wanted.scope {
        PackScope::City => [pack, city]
            .into_iter()
            .find_map(|text| source(table(text)?.get("imports"))),
        PackScope::Rig(name) => {
            let city = table(city)?;
            let rigs = city.get("rigs")?.as_array()?;
            let is_it = |rig: &&toml::Value| rig.get("name").and_then(|v| v.as_str()) == Some(name);
            source(rigs.iter().find(is_it)?.get("imports"))
        }
        PackScope::NewRigs => None,
    }
}

/// What is in the packs of a change, before and after, as far as Gas City downloaded them.
async fn downloaded(
    own: Option<(String, String)>,
    moves: &[PackMove],
    gc_home: Option<PathBuf>,
) -> Result<Vec<PackLookup>, String> {
    let mut wanted: Vec<(String, String)> = own.into_iter().collect();
    for one in moves {
        for commit in [&one.to_commit, &one.from_commit].into_iter().flatten() {
            let pack = (one.source.clone(), commit.clone());
            if !wanted.contains(&pack) {
                wanted.push(pack);
            }
        }
    }
    tokio::task::spawn_blocking(move || {
        let wanted = wanted.into_iter().map(|(source, commit)| PackRef {
            source,
            commit,
            hash: None,
        });
        wanted
            .map(|pack| super::on_disk(&pack, gc_home.as_deref()))
            .collect()
    })
    .await
    .map_err(|error| error.to_string())
}

// ── The commands ──────────────────────────────────────────────────────────────

/// The arguments of `gc`, without `--city`.
pub(super) fn commands(change: &PackChange) -> Result<Vec<Command>, String> {
    let words = |words: &[&str]| words.iter().map(|word| (*word).to_owned()).collect();
    Ok(vec![match change {
        PackChange::Add(wanted) => add(wanted)?,
        PackChange::Update(PackWanted { name, .. }) => {
            words(&["import", "upgrade", plain(name, "name")?])
        }
        PackChange::Remove { name, scope } => remove(name, scope)?,
        PackChange::Repair => words(&["import", "install"]),
        // Gas City has no command for them.
        PackChange::Settings { .. } => return Ok(Vec::new()),
    }])
}

/// A running city has its state open, and a store that is changed below it would split it.
fn may_change(city: &City, change: &PackChange) -> Result<(), String> {
    let PackChange::Settings { edits, .. } = change else {
        return Ok(());
    };
    let is_storage = |edit: &CityEdit| match edit {
        CityEdit::Storage { .. } => true,
        CityEdit::Values { values } => values.iter().any(|one| one.key.starts_with("beads.")),
        _ => false,
    };
    let runs = matches!(city.state, CityState::Running | CityState::Starting);
    if runs && edits.iter().any(is_storage) {
        return Err("Stop the city before its storage is changed".into());
    }
    Ok(())
}

async fn make(
    city: &City,
    folder: &Path,
    change: &PackChange,
    commands: &[Command],
) -> Result<(), String> {
    let PackChange::Settings { edits, .. } = change else {
        return run_all(city, folder, commands).await;
    };
    let [pack, settings, lock] = read(folder)?;
    let [pack, settings] = edit::apply([pack.as_deref(), settings.as_deref()], edits)?;
    write(folder, &[pack, settings, lock])
}

/// For an update that the version range in the settings does not allow.
fn replace(wanted: &PackWanted) -> Result<Vec<Command>, String> {
    Ok(vec![remove(&wanted.name, &wanted.scope)?, add(wanted)?])
}

fn add(wanted: &PackWanted) -> Result<Command, String> {
    let PackWanted {
        name,
        source,
        scope,
        version,
        ..
    } = wanted;
    super::source::check(source)?;
    let mut command = for_rig(scope)?;
    command.extend(["import", "add", source, "--name", plain(name, "name")?].map(str::to_owned));
    if let Some(version) = version {
        command.extend([
            "--version".to_owned(),
            plain(version, "version")?.to_owned(),
        ]);
    }
    Ok(command)
}

fn remove(name: &str, scope: &PackScope) -> Result<Command, String> {
    let name = plain(name, "name")?;
    if *scope == PackScope::NewRigs {
        return Ok(["import", "remove", &format!("default-rig:{name}")]
            .map(str::to_owned)
            .to_vec());
    }
    let mut command = for_rig(scope)?;
    command.extend(["import", "remove", name].map(str::to_owned));
    Ok(command)
}

fn for_rig(scope: &PackScope) -> Result<Command, String> {
    match scope {
        PackScope::City => Ok(Vec::new()),
        PackScope::Rig(rig) => Ok(vec!["--rig".into(), plain(rig, "rig")?.to_owned()]),
        PackScope::NewRigs => Err("Gas City has no command to add a pack for new rigs".into()),
    }
}

/// Nothing that `gc` could take for an option or a second word.
fn plain<'a>(text: &'a str, what: &str) -> Result<&'a str, String> {
    let fine = !text.is_empty()
        && !text.starts_with('-')
        && !text.chars().any(|c| c.is_whitespace() || c.is_control());
    fine.then_some(text)
        .ok_or_else(|| format!("This {what} of a pack cannot be used: {text:?}"))
}

// ── Trying it in a copy ───────────────────────────────────────────────────────

struct Trial {
    commands: Vec<Command>,
    after: Texts,
    refused: Option<PackRefusal>,
}

impl Trial {
    fn unchanged(commands: Vec<Command>, before: &Texts) -> Self {
        Self {
            commands,
            after: before.clone(),
            refused: None,
        }
    }

    fn refused(mut self, reason: PackRefusalReason, detail: impl Into<String>) -> Self {
        self.refused = Some(PackRefusal {
            reason,
            detail: detail.into(),
        });
        self
    }
}

async fn try_in_copy(
    city: &City,
    change: &PackChange,
    mut commands: Vec<Command>,
    was_broken: bool,
) -> Result<Trial, String> {
    let from = PathBuf::from(&city.files.path);
    let copy = tokio::task::spawn_blocking(move || copy_configuration(&from))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| format!("Could not copy the configuration of the city: {error}"))?;
    let folder = copy.path();
    let before = read(folder)?;
    let mut unknown_before = Vec::new();
    match validate(city, folder).await {
        Ok(unknown) => unknown_before = unknown,
        // The configuration reads something that is not in the copy.
        Err(reason) if !was_broken => {
            return Ok(
                Trial::unchanged(commands, &before).refused(PackRefusalReason::NotTried, reason)
            );
        }
        Err(_) => {}
    }

    let mut result = make(city, folder, change, &commands).await;
    let wanted = match change {
        PackChange::Add(wanted) | PackChange::Update(wanted) => Some(wanted),
        _ => None,
    };
    let reached = |after: &Texts| {
        let after = locked(after);
        wanted.is_none_or(|wanted| {
            let commit = after
                .get(&wanted.source)
                .and_then(|(_, commit)| commit.as_ref());
            wanted.commit.is_none() || commit == wanted.commit.as_ref()
        })
    };
    let mut after = read(folder)?;
    if let PackChange::Update(wanted) = change {
        let same = |after: &Texts| commits(&locked(after)) == commits(&locked(&before));
        // Without a registry there is no commit to compare with.
        let any_newer = wanted.commit.is_none();
        // `gc import upgrade` also succeeds when it finds nothing newer in the allowed range.
        if result.is_err() || !reached(&after) || (any_newer && same(&after)) {
            write(folder, &before)?;
            let upgrade = std::mem::replace(&mut commands, replace(wanted)?);
            result = run_all(city, folder, &commands).await;
            after = read(folder)?;
            if result.is_ok() && any_newer && same(&after) {
                return Ok(Trial::unchanged(upgrade, &before));
            }
        }
    }
    if let Err(reason) = result {
        let kind = match super::source::needs_access(&reason) {
            true => PackRefusalReason::NeedsAccess,
            false => PackRefusalReason::Refused,
        };
        return Ok(Trial::unchanged(commands, &before).refused(kind, reason));
    }
    let trial = Trial {
        commands,
        after,
        refused: None,
    };
    if !reached(&trial.after) {
        return Ok(trial.refused(PackRefusalReason::OtherVersion, ""));
    }
    Ok(match validate(city, folder).await {
        // Removing one of two bad packs is still a step forward.
        Err(reason) if !was_broken || matches!(change, PackChange::Add(_)) => {
            trial.refused(PackRefusalReason::Invalid, reason)
        }
        Ok(unknown) if matches!(change, PackChange::Settings { .. }) => {
            let new = unknown.iter().find(|one| !unknown_before.contains(one));
            match new.cloned() {
                Some(new) => trial.refused(PackRefusalReason::UnknownSetting, new),
                None => trial,
            }
        }
        _ => trial,
    })
}

/// The files that Gas City reads for its configuration. Data of the city, hidden folders and
/// other repositories stay out.
fn copy_configuration(city: &Path) -> io::Result<tempfile::TempDir> {
    let copy = tempfile::Builder::new()
        .prefix("beadspec-city-")
        .tempdir()?;
    let mut left = (MAX_COPY_FILES, MAX_COPY_BYTES);
    for entry in std::fs::read_dir(city)? {
        let entry = entry?;
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') || name == "node_modules" {
            continue;
        }
        copy_all(&entry.path(), &copy.path().join(name), &mut left)?;
    }
    std::fs::create_dir(copy.path().join(".gc"))?;
    // The second one says how to get into private repositories. It names files with tokens, and
    // the copy keeps its permissions.
    for name in ["site.toml", "credentials.toml"] {
        let file = Path::new(".gc").join(name);
        match std::fs::copy(city.join(&file), copy.path().join(&file)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    Ok(copy)
}

fn copy_all(from: &Path, to: &Path, left: &mut (usize, u64)) -> io::Result<()> {
    let kind = match std::fs::metadata(from) {
        Ok(kind) => kind,
        // A link to nothing.
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    if kind.is_dir() {
        if from.join(".git").exists() || std::fs::symlink_metadata(from)?.is_symlink() {
            return Ok(());
        }
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_all(&entry.path(), &to.join(entry.file_name()), left)?;
        }
    } else if kind.is_file() {
        let (files, bytes) = left;
        if *files == 0 || *bytes < kind.len() {
            return Err(io::Error::other(
                "the folder has too many or too large files",
            ));
        }
        *files -= 1;
        *bytes -= kind.len();
        std::fs::copy(from, to)?;
    }
    Ok(())
}

// ── gc ────────────────────────────────────────────────────────────────────────

async fn run_all(city: &City, folder: &Path, commands: &[Command]) -> Result<(), String> {
    for command in commands {
        let words: Vec<&str> = command.iter().map(String::as_str).collect();
        gc(city, folder, &words, IMPORT_TIMEOUT).await?;
    }
    Ok(())
}

/// Whether Gas City could start with this configuration. `gc import add` does not tell. Returns
/// the settings that this version of Gas City does not have.
async fn validate(city: &City, folder: &Path) -> Result<Vec<String>, String> {
    let messages = gc(city, folder, &["config", "show", "--validate"], GC_TIMEOUT).await?;
    let unknown = messages.lines().filter_map(|line| {
        let (_, name) = line.split_once("unknown field \"")?;
        Some(name.split('"').next()?.to_owned())
    });
    Ok(unknown.collect())
}

/// Returns the messages of a command that worked.
async fn gc(
    city: &City,
    folder: &Path,
    args: &[&str],
    timeout: Duration,
) -> Result<String, String> {
    let path = folder.to_string_lossy();
    let args = [&["--city", &*path], args].concat();
    let output = city
        .host
        .gc_output(city.gc.as_deref(), Some(&path), &args, timeout)
        .await
        .map_err(|GcFailure { message }| message)?;
    let errors = String::from_utf8_lossy(&output.stderr);
    if output.exit_code == Some(0) {
        return Ok(errors.into_owned());
    }
    let reason = errors.lines().map(str::trim).rfind(|line| !line.is_empty());
    Err(reason.unwrap_or("gc gave no reason").to_owned())
}

// ── The files ─────────────────────────────────────────────────────────────────

fn read(folder: &Path) -> Result<Texts, String> {
    let mut texts = Texts::default();
    for (text, name) in texts.iter_mut().zip(FILES) {
        *text = match std::fs::read_to_string(folder.join(name)) {
            Ok(text) => Some(text),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(format!("Could not read {name}: {error}")),
        };
    }
    Ok(texts)
}

/// Writes into the files that exist, so links and permissions stay.
fn write(folder: &Path, texts: &Texts) -> Result<(), String> {
    for (text, name) in texts.iter().zip(FILES) {
        let file = folder.join(name);
        let result = match text {
            Some(text) if std::fs::read_to_string(&file).is_ok_and(|now| now == *text) => Ok(()),
            Some(text) => std::fs::write(&file, text),
            None => match std::fs::remove_file(&file) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
                _ => Ok(()),
            },
        };
        result.map_err(|error| format!("Could not write {}: {error}", file.display()))?;
    }
    Ok(())
}

/// The old files, and the downloads they need. Without a connection the downloads that are
/// still there are enough, so a failure of the second step shows up in the next check.
async fn put_back(city: &City, folder: &Path, texts: &Texts) -> Result<(), String> {
    let same_packs = read(folder)?[2] == texts[2];
    write(folder, texts)?;
    if same_packs {
        return Ok(());
    }
    if gc(city, folder, &["import", "install"], IMPORT_TIMEOUT)
        .await
        .is_err()
    {
        write(folder, texts)?;
    }
    Ok(())
}

fn locked([_, _, lock]: &Texts) -> Locked {
    let table: toml::Table = lock
        .as_deref()
        .and_then(|text| text.parse().ok())
        .unwrap_or_default();
    let packs = table.get("packs").and_then(toml::Value::as_table);
    let of = |pack: &toml::Value, key: &str| {
        let text = pack.get(key).and_then(toml::Value::as_str);
        text.map(str::to_owned)
    };
    packs
        .into_iter()
        .flatten()
        .map(|(source, pack)| (source.clone(), (of(pack, "version"), of(pack, "commit"))))
        .collect()
}

fn commits(locked: &Locked) -> BTreeMap<&str, Option<&str>> {
    let entries = locked.iter();
    entries
        .map(|(source, (_, commit))| (source.as_str(), commit.as_deref()))
        .collect()
}

fn moves(old: &Locked, new: &Locked) -> Vec<PackMove> {
    let mut sources: Vec<&String> = old.keys().chain(new.keys()).collect();
    sources.sort();
    sources.dedup();
    sources
        .into_iter()
        .filter(|source| old.get(*source) != new.get(*source))
        .map(|source| {
            let (from, from_commit) = old.get(source).cloned().unwrap_or_default();
            let (to, to_commit) = new.get(source).cloned().unwrap_or_default();
            PackMove {
                source: source.clone(),
                from,
                from_commit,
                to,
                to_commit,
            }
        })
        .collect()
}

fn file_changes(before: &Texts, after: &Texts) -> Vec<PackFileChange> {
    FILES
        .iter()
        .zip(before.iter().zip(after))
        .filter(|(_, (before, after))| before != after)
        .map(|(name, (before, after))| PackFileChange {
            name: (*name).to_owned(),
            before: before.as_deref().map(without_env),
            after: after.as_deref().map(without_env),
        })
        .collect()
}

/// The text for the interface. Values of environment variables can be secrets, so they stay here.
pub(super) fn without_env(text: &str) -> String {
    match text.parse::<DocumentMut>() {
        Ok(mut document) => {
            hide_env(document.as_table_mut());
            document.to_string()
        }
        Err(_) => "# This file has a mistake, so it is not shown.\n".into(),
    }
}

fn hide_env(table: &mut dyn TableLike) {
    for (key, item) in table.iter_mut() {
        if key.get() == "env" {
            hide_all(item);
        } else if let Some(tables) = item.as_array_of_tables_mut() {
            tables.iter_mut().for_each(|table| hide_env(table));
        } else if let Some(list) = item.as_array_mut() {
            let tables = list.iter_mut().filter_map(Value::as_inline_table_mut);
            tables.for_each(|table| hide_env(table));
        } else if let Some(table) = item.as_table_like_mut() {
            hide_env(table);
        }
    }
}

fn hide_all(item: &mut Item) {
    let Some(table) = item.as_table_like_mut() else {
        *item = toml_edit::value("(hidden)");
        return;
    };
    for (mut key, item) in table.iter_mut() {
        // A comment can be an old value.
        key.leaf_decor_mut().clear();
        hide_all(item);
    }
}
