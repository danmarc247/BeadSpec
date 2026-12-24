//! Where the OpenSpec files of a project are: in its own `openspec` folder, or in a store.
//!
//! A project can keep only `openspec/config.yaml` that names a store, and a person can choose
//! another store in BeadSpec+. The OpenSpec command decides which folder that is, so that it is
//! the same folder an agent works in. Everything that reads or writes changes and specs uses the
//! folder given here in place of the project's.
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::{Duration, Instant};

use crate::commands::spec_review::remote::RemoteFolder;
use crate::commands::spec_review::workflow::OpenSpec;

const KEPT: Duration = Duration::from_secs(60);
/// A person may be repairing it right now.
const FAILURE_KEPT: Duration = Duration::from_secs(5);
const CHOICES: &str = "openspec-stores.json";

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PlanningHome {
    /// The folder that contains `openspec`, written like the path of a project.
    pub folder: String,
    /// The store this folder belongs to. `None` for the project's own files.
    pub store: Option<String>,
    /// The store was chosen in BeadSpec+. Otherwise the project or the global settings name it.
    pub is_chosen: bool,
}

/// What [`get_planning_home`] reports. A store that cannot be used is worth showing too.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct PlanningHomeState {
    pub home: Option<PlanningHome>,
    /// The store chosen in BeadSpec+, also when it cannot be used.
    pub chosen: Option<String>,
    pub problem: Option<String>,
}

type Answer = Result<PlanningHome, String>;

#[derive(Default)]
struct Slot {
    /// What the answer depends on: the choice and the text that names a store.
    basis: String,
    answer: Option<(Instant, Answer)>,
}

#[derive(Default)]
struct Homes {
    /// The path of OpenSpec from Settings.
    program: Mutex<String>,
    data_dir: Mutex<Option<PathBuf>>,
    slots: Mutex<HashMap<String, Arc<tokio::sync::Mutex<Slot>>>>,
    /// The last known folder of each project, for a thread that cannot wait.
    folders: Mutex<HashMap<String, String>>,
}

static HOMES: LazyLock<Homes> = LazyLock::new(Homes::default);

/// Says whether OpenSpec has to be asked. Prints the text that names a store, or nothing when the
/// files are the project's own. Follows the search of OpenSpec through the parent folders.
const REMOTE_HINT: &str = r#"
dir=$(pwd -P)
while :; do
    if [ -d "$dir/openspec" ]; then
        for part in specs changes; do
            [ ! -d "$dir/openspec/$part" ] || [ -e "$dir/openspec/$part/.openspec-store/store.yaml" ] || exit 0
        done
        for file in "$dir/openspec/config.yaml" "$dir/openspec/config.yml"; do
            [ -f "$file" ] || continue
            grep -E "^[[:space:]]*[\"']?store[\"']?[[:space:]]*:" "$file"
            exit 0
        done
    fi
    [ -n "$dir" ] && [ "$dir" != / ] || break
    dir=${dir%/*}
done
file="${XDG_CONFIG_HOME:-$HOME/.config}/openspec/config.json"
[ ! -f "$file" ] || grep defaultStore "$file"
exit 0
"#;

/// The local twin of [`REMOTE_HINT`]. It only looks at a few files.
fn local_hint(project: &Path) -> Option<String> {
    let read = |file: &Path| {
        let text = std::fs::read(file).ok()?;
        Some(String::from_utf8_lossy(&text).into_owned())
    };
    for dir in project.ancestors() {
        let openspec = dir.join("openspec");
        let has_files = ["specs", "changes"].iter().any(|part| {
            let part = openspec.join(part);
            part.is_dir() && !part.join(".openspec-store/store.yaml").exists()
        });
        if has_files {
            return None;
        }
        let config = ["config.yaml", "config.yml"].map(|name| openspec.join(name));
        if let Some(config) = config.iter().find(|file| file.is_file()) {
            return read(config).filter(|text| text.lines().any(names_store));
        }
    }
    read(&global_settings()?).filter(|text| text.contains("defaultStore"))
}

/// Whether this line of a configuration has the key `store`.
fn names_store(line: &str) -> bool {
    let quotes = ['"', '\''];
    line.trim_start()
        .trim_start_matches(quotes)
        .strip_prefix("store")
        .is_some_and(|rest| {
            rest.trim_start_matches(quotes)
                .trim_start()
                .starts_with(':')
        })
}

fn global_settings() -> Option<PathBuf> {
    let folder = |name| std::env::var_os(name).filter(|value| !value.is_empty());
    let base = match folder("XDG_CONFIG_HOME") {
        Some(base) => PathBuf::from(base),
        None if cfg!(windows) => folder("APPDATA")?.into(),
        None => crate::paths::home_dir()?.join(".config"),
    };
    Some(base.join("openspec/config.json"))
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The folder and the store OpenSpec works in.
async fn ask(program: &str, project: &str, choice: Option<&str>) -> Answer {
    let openspec = OpenSpec::at(project, program)?;
    let mut args = vec!["doctor", "--json"];
    if let Some(store) = choice {
        args.extend(["--store", store]);
    }
    let report = openspec.json(&args).await?;
    let root = &report["root"];
    let Some(path) = root["path"].as_str() else {
        let problem = report["status"]
            .as_array()
            .and_then(|status| status.first());
        let text = |key| problem.and_then(|problem| problem[key].as_str());
        let message = text("message").unwrap_or("OpenSpec did not say where the files are.");
        return Err(match text("fix") {
            Some(fix) => format!("{message} {fix}"),
            None => message.into(),
        });
    };
    let Some(store) = root["store_id"].as_str() else {
        return Ok(own(project));
    };
    Ok(PlanningHome {
        folder: match RemoteFolder::parse(project)? {
            Some(remote) => remote.with_path(path)?.to_string(),
            None => path.into(),
        },
        store: Some(store.into()),
        is_chosen: choice.is_some(),
    })
}

fn own(project: &str) -> PlanningHome {
    PlanningHome {
        folder: project.into(),
        store: None,
        is_chosen: false,
    }
}

/// The name of a store, as OpenSpec accepts it. It becomes an argument.
fn check_store(store: &str) -> Result<(), String> {
    let is_valid = !store.is_empty()
        && !store.starts_with('-')
        && store.len() <= 128
        && store
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-');
    is_valid
        .then_some(())
        .ok_or_else(|| "This is not the name of a store".into())
}

impl Homes {
    fn choices_file(&self) -> Option<PathBuf> {
        Some(lock(&self.data_dir).as_ref()?.join(CHOICES))
    }

    fn choices(&self) -> BTreeMap<String, String> {
        self.choices_file()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|text| serde_json::from_slice(&text).ok())
            .unwrap_or_default()
    }

    fn choice(&self, project: &str) -> Option<String> {
        self.choices()
            .remove(project)
            .filter(|store| check_store(store).is_ok())
    }

    fn choose(&self, project: &str, store: Option<&str>) -> Result<(), String> {
        let file = self
            .choices_file()
            .ok_or("Cannot find the app's data folder")?;
        // Two windows may choose at once.
        static WRITING: Mutex<()> = Mutex::new(());
        let _writing = lock(&WRITING);
        let mut choices = self.choices();
        match store {
            Some(store) => {
                check_store(store)?;
                choices.insert(project.into(), store.into());
            }
            None => {
                choices.remove(project);
            }
        }
        let text = serde_json::to_vec_pretty(&choices).map_err(|error| error.to_string())?;
        file.parent()
            .map_or(Ok(()), std::fs::create_dir_all)
            .and_then(|()| crate::commands::spec_review::write_atomically(&file, &text))
            .map_err(|error| format!("The store could not be saved: {error}"))
    }

    async fn find(&self, project: &str) -> Answer {
        let answer = self.look(project).await;
        if let Ok(home) = &answer {
            let mut folders = lock(&self.folders);
            if folders.get(project) != Some(&home.folder) {
                folders.insert(project.into(), home.folder.clone());
            }
        }
        answer
    }

    async fn look(&self, project: &str) -> Answer {
        let remote = RemoteFolder::parse(project)?;
        let choice = self.choice(project);
        let hint = match (&choice, &remote) {
            (None, None) => match local_hint(Path::new(project)) {
                Some(hint) => hint,
                None => return Ok(own(project)),
            },
            _ => String::new(),
        };
        let basis = format!("{}\n{hint}", choice.as_deref().unwrap_or(""));
        let slot = lock(&self.slots).entry(project.into()).or_default().clone();
        // Several lists load at once. The first one asks and the others wait for its answer.
        let mut slot = slot.lock().await;
        if let Some((at, answer)) = &slot.answer {
            let kept = if answer.is_ok() { KEPT } else { FAILURE_KEPT };
            if slot.basis == basis && at.elapsed() < kept {
                return answer.clone();
            }
        }
        let has_store = match &remote {
            Some(remote) if choice.is_none() => remote
                .script(REMOTE_HINT, &[])
                .await
                .map(|hint| !hint.is_empty()),
            _ => Ok(true),
        };
        let program = lock(&self.program).clone();
        let answer = match has_store {
            Ok(true) => ask(&program, project, choice.as_deref()).await,
            Ok(false) => Ok(own(project)),
            Err(error) => Err(error),
        };
        slot.basis = basis;
        slot.answer = Some((Instant::now(), answer.clone()));
        answer
    }
}

/// Sets what this module needs from the app: its data folder with the chosen stores, if they
/// count here, and the path of OpenSpec from Settings.
pub(crate) fn configure(data_dir: Option<PathBuf>, program: &str) {
    *lock(&HOMES.data_dir) = data_dir;
    use_program(program);
}

pub(crate) fn use_program(program: &str) {
    let mut current = lock(&HOMES.program);
    if *current != program {
        program.clone_into(&mut current);
        drop(current);
        forget();
    }
}

/// Call after a command that can change which stores exist or which one a project uses.
pub(crate) fn forget() {
    lock(&HOMES.slots).clear();
}

/// Where the changes and specs of a project are. An error says which store is missing.
pub(crate) async fn home(project_path: &str) -> Answer {
    HOMES.find(project_path).await
}

/// The folder with the `openspec` folder of a project, written like the path of a project.
pub(crate) async fn folder(project_path: &str) -> Result<String, String> {
    Ok(home(project_path).await?.folder)
}

/// The store a person chose for a project in BeadSpec+.
pub(crate) fn chosen(project_path: &str) -> Option<String> {
    HOMES.choice(project_path)
}

/// The folder that was found last. It costs no time.
pub(crate) fn last_folder(project_path: &str) -> String {
    let known = lock(&HOMES.folders).get(project_path).cloned();
    known.unwrap_or_else(|| project_path.into())
}

/// Where the changes and specs of a project are.
#[tauri::command]
pub async fn get_planning_home(project_path: String) -> Result<PlanningHomeState, String> {
    Ok(state(&HOMES, &project_path).await)
}

async fn state(homes: &Homes, project_path: &str) -> PlanningHomeState {
    let (home, problem) = match homes.find(project_path).await {
        Ok(home) => (Some(home), None),
        Err(problem) => (None, Some(problem)),
    };
    PlanningHomeState {
        home,
        chosen: homes.choice(project_path),
        problem,
    }
}

/// Use this store for a project, or with `None` the files the project itself uses.
#[tauri::command]
pub async fn choose_planning_store(
    app: tauri::AppHandle,
    project_path: String,
    store: Option<String>,
) -> Result<PlanningHomeState, String> {
    let before = HOMES.choice(&project_path);
    HOMES.choose(&project_path, store.as_deref())?;
    let state = state(&HOMES, &project_path).await;
    if state.home.is_none() && store.is_some() {
        // Nothing can be read there. Keep what worked.
        HOMES.choose(&project_path, before.as_deref())?;
        return Err(state.problem.unwrap_or_default());
    }
    crate::db::watchers::report_changes(&app, &project_path);
    Ok(state)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::commands::spec_review::remote::test_host;
    use crate::test_programs::write_program;

    /// Answers like OpenSpec and counts how often it was asked.
    fn fake_openspec(folder: &Path) -> PathBuf {
        let program = folder.join("bin/openspec");
        write_program(
            &program,
            format!(
                r#"#!/bin/sh
echo asked >> '{log}'
case "$*" in
    "doctor --json") store=team ;;
    "doctor --json --store other") store=other ;;
    *) echo '{{"root":null,"status":[{{"message":"Unknown store.","fix":"Register it."}}]}}'; exit 1 ;;
esac
printf '{{"root":{{"path":"%s","source":"declared","store_id":"%s"}},"status":[]}}' "{stores}/$store" "$store"
"#,
                log = folder.join("log").display(),
                stores = folder.join("stores").display(),
            ),
        );
        program
    }

    fn times_asked(folder: &Path) -> usize {
        std::fs::read_to_string(folder.join("log")).map_or(0, |log| log.lines().count())
    }

    fn pointer_project(folder: &Path) -> PathBuf {
        let project = folder.join("app");
        std::fs::create_dir_all(project.join("openspec")).unwrap();
        std::fs::write(project.join("openspec/config.yaml"), "store: team\n").unwrap();
        project
    }

    fn homes(folder: &Path, program: &Path) -> Homes {
        Homes {
            program: Mutex::new(program.to_string_lossy().into_owned()),
            data_dir: Mutex::new(Some(folder.join("data"))),
            ..Homes::default()
        }
    }

    #[tokio::test]
    async fn a_project_that_names_a_store_uses_it_and_asks_once() {
        let folder = tempfile::tempdir().unwrap();
        let project = pointer_project(folder.path());
        let homes = homes(folder.path(), &fake_openspec(folder.path()));
        let path = project.to_str().unwrap();
        let (first, second) = tokio::join!(homes.find(path), homes.find(path));
        let home = first.unwrap();
        assert_eq!(home.store.as_deref(), Some("team"));
        assert!(home.folder.ends_with("/stores/team") && !home.is_chosen);
        assert_eq!(second.unwrap(), home);
        assert_eq!(times_asked(folder.path()), 1);

        // Its own changes win over the store, as in OpenSpec.
        std::fs::create_dir(project.join("openspec/changes")).unwrap();
        assert_eq!(homes.find(path).await.unwrap(), own(path));
        assert_eq!(times_asked(folder.path()), 1);
    }

    #[tokio::test]
    async fn a_chosen_store_is_kept_until_it_is_withdrawn() {
        let folder = tempfile::tempdir().unwrap();
        let project = folder.path().join("app");
        std::fs::create_dir_all(project.join("openspec/changes")).unwrap();
        let program = fake_openspec(folder.path());
        let path = project.to_str().unwrap();
        homes(folder.path(), &program)
            .choose(path, Some("other"))
            .unwrap();

        let reopened = homes(folder.path(), &program);
        let home = reopened.find(path).await.unwrap();
        assert_eq!(
            (home.store.as_deref(), home.is_chosen),
            (Some("other"), true)
        );
        assert_eq!(
            reopened.find("/srv/another").await.unwrap(),
            own("/srv/another")
        );

        reopened.choose(path, Some("gone")).unwrap();
        let state = state(&reopened, path).await;
        assert_eq!(
            state.problem.as_deref(),
            Some("Unknown store. Register it.")
        );
        assert_eq!((state.chosen.as_deref(), state.home), (Some("gone"), None));

        reopened.choose(path, None).unwrap();
        assert_eq!(reopened.find(path).await.unwrap(), own(path));
        for name in ["", "--yes", "a b", "../x"] {
            assert!(reopened.choose(path, Some(name)).is_err(), "{name}");
        }
    }

    #[tokio::test]
    async fn a_store_on_a_host_has_an_address_on_that_host() {
        let folder = tempfile::tempdir().unwrap();
        let project = pointer_project(folder.path());
        let program = fake_openspec(folder.path());
        let address = test_host::address(program.parent().unwrap(), &project);
        let homes = homes(folder.path(), Path::new("/not/here/openspec"));
        let home = homes.find(&address).await.unwrap();
        assert!(home.folder.starts_with("ssh://") && home.folder.ends_with("/stores/team"));

        std::fs::create_dir(project.join("openspec/specs")).unwrap();
        lock(&homes.slots).clear();
        assert_eq!(homes.find(&address).await.unwrap(), own(&address));
        assert_eq!(times_asked(folder.path()), 1);
    }

    #[test]
    fn the_nearest_folder_decides() {
        let folder = tempfile::tempdir().unwrap();
        let project = pointer_project(folder.path());
        let nested = project.join("packages/web");
        std::fs::create_dir_all(nested.join("openspec")).unwrap();
        assert!(local_hint(&nested).is_some());
        std::fs::write(nested.join("openspec/config.yml"), "schema: spec-driven\n").unwrap();
        assert!(local_hint(&nested).is_none());
    }

    #[tokio::test]
    async fn everything_about_changes_reads_the_store_of_the_project() {
        use crate::commands::openspec::{list_changes, load_change_summaries, TaskProgressState};
        use crate::commands::spec_review::files;

        let folder = tempfile::tempdir().unwrap();
        let project = pointer_project(folder.path());
        let program = fake_openspec(folder.path());
        for (file, text) in [
            ("changes/add-x/tasks.md", "- [x] 1.1 One\n- [ ] 1.2 Two\n"),
            ("changes/add-x/specs/auth/spec.md", "delta"),
            ("specs/auth/spec.md", "main"),
        ] {
            let path = folder.path().join("stores/team/openspec").join(file);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        let project = test_host::address(program.parent().unwrap(), &project);

        assert_eq!(
            list_changes(project.clone()).await.unwrap()[0].name,
            "add-x"
        );
        let summaries = load_change_summaries(&project, None).await.unwrap();
        assert_eq!(
            summaries.changes[0].tasks,
            TaskProgressState::Counted { done: 1, total: 2 }
        );
        let specs = files::read_main_specs(project.clone()).await.unwrap();
        assert_eq!(specs[0].changes, ["add-x"]);
        let source = files::read_change_source(project.clone(), "add-x".into())
            .await
            .unwrap();
        assert_eq!(source.capabilities[0].delta.text, "delta");
        let plans = crate::seen::plans::read_plans(&project, None, &std::sync::Arc::default())
            .await
            .unwrap();
        assert_eq!(plans["add-x"].done, Some(1));
        assert_eq!(times_asked(folder.path()), 1);
    }

    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_names_the_same_folder_as_its_store_option() {
        let folder = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(folder.path()).unwrap();
        // The settings and stores of this computer stay out of it.
        let program = root.join("bin/openspec");
        let real = crate::commands::spec_review::workflow::find_openspec("").unwrap();
        write_program(
            &program,
            format!(
                "#!/bin/sh\nexport HOME='{home}' XDG_CONFIG_HOME='{home}/config' XDG_DATA_HOME='{home}/data' DO_NOT_TRACK=1\nexec '{}' \"$@\"\n",
                real.display(),
                home = root.join("home").display(),
            ),
        );
        let project = pointer_project(&root);
        let cli = |dir: &Path| OpenSpec::Local {
            program: program.clone(),
            dir: dir.into(),
        };
        let store = root.join("plans");
        let path = store.to_str().unwrap();
        let setup = [
            "store",
            "setup",
            "team",
            "--path",
            path,
            "--no-init-git",
            "--json",
        ];
        cli(&root).json(&setup).await.unwrap();

        let homes = homes(&root, &program);
        let home = homes.find(project.to_str().unwrap()).await.unwrap();
        assert_eq!(
            (home.store.as_deref(), home.folder.as_str()),
            (Some("team"), path)
        );
        let in_store = cli(Path::new(&home.folder));
        in_store
            .json(&["new", "change", "add-x", "--json"])
            .await
            .unwrap();
        let seen = cli(&project).json(&["list", "--json"]).await.unwrap();
        assert_eq!(seen["changes"][0]["name"], "add-x");

        let other = root.join("other");
        std::fs::create_dir_all(other.join("openspec/changes")).unwrap();
        let other = other.to_str().unwrap();
        homes.choose(other, Some("team")).unwrap();
        assert_eq!(homes.find(other).await.unwrap().folder, path);
        homes.choose(other, Some("gone")).unwrap();
        let problem = homes.find(other).await.unwrap_err();
        assert!(problem.contains("gone"), "{problem}");
    }
}
