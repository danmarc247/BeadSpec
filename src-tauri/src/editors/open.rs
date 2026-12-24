//! Opens one file of a project in the chosen editor.
//!
//! The path comes from a repository, so it is untrusted: the file must lie inside the project
//! or its OpenSpec folder, also after links are followed, and it is always one argument.

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::{find, Editor, Family, EDITORS};
use crate::agent_env::find::{is_program, LocalPlaces};
use crate::bd::runner::ManagedOutput;
use crate::launch::{launch, LaunchError};
use crate::tools::plan::TargetOs;
use crate::tools::probe::TargetEnvironment;
use crate::wsl::WslWorkspace;

/// An editor that is still running after this has been started and is left alone.
/// Tests get more, because a busy computer can take seconds to run a program.
const START_TIME: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 3 });
/// The window comes from an app that can have this set, and an editor would then start as a
/// plain Node.js.
const NOT_FOR_EDITORS: &[&str] = &["ELECTRON_RUN_AS_NODE"];

/// What the user chose in Settings.
#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EditorChoice {
    Found {
        id: String,
    },
    /// `arguments` has the places `{file}` and `{line}`.
    Own {
        program: String,
        arguments: String,
    },
}

/// The folder that the path of a file starts from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, specta::Type)]
#[serde(rename_all = "snake_case")]
pub enum FileRoot {
    Project,
    /// The Git repository of the project, which can be a folder above it.
    Repository,
}

#[derive(Debug, Clone, Deserialize, specta::Type)]
pub struct EditorFile {
    pub project_path: String,
    pub root: FileRoot,
    /// Relative to `root`, with `/`.
    pub path: String,
    pub line: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct EditorError {
    pub message: String,
    /// The complete path, for the user to copy. Missing when the file must not be opened.
    pub path: Option<String>,
}

impl From<String> for EditorError {
    fn from(message: String) -> Self {
        let path = None;
        Self { message, path }
    }
}

/// A file that was checked, and where it is.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Place {
    /// In the form of this computer.
    Here(String),
    Wsl(WslWorkspace),
    Ssh {
        destination: String,
        has_port: bool,
        path: String,
    },
}

impl Place {
    /// The path as the user can paste it into an editor.
    fn shown(&self) -> String {
        match self {
            Self::Here(path) | Self::Ssh { path, .. } => path.clone(),
            Self::Wsl(wsl) => wsl.to_unc_path(),
        }
    }
}

pub(crate) async fn open(
    choice: &EditorChoice,
    file: &EditorFile,
    places: &LocalPlaces,
) -> Result<(), EditorError> {
    let place = locate(file).await?;
    open_place(choice, &place, file.line, places)
        .await
        .map_err(|message| EditorError {
            message,
            path: Some(place.shown()),
        })
}

async fn open_place(
    choice: &EditorChoice,
    place: &Place,
    line: Option<u32>,
    places: &LocalPlaces,
) -> Result<(), String> {
    let (program, name, args) = match choice {
        EditorChoice::Found { id } => {
            let editor = EDITORS
                .iter()
                .find(|editor| editor.id == id)
                .ok_or("BeadSpec+ does not know this editor. Choose one in Settings.")?;
            let args = editor_args(editor, place, line)?;
            let program = find::program_of(editor, places).ok_or_else(|| {
                format!(
                    "BeadSpec+ cannot find {} on this computer. Choose another editor in Settings.",
                    editor.name
                )
            })?;
            (program, editor.name.to_owned(), args)
        }
        EditorChoice::Own { program, arguments } => {
            let path = own_program(program, places.os)?;
            let args = own_args(arguments, &local_form(place, "Your editor")?, line)?;
            let name = path
                .file_stem()
                .map_or_else(|| program.clone(), |name| name.to_string_lossy().into());
            (path, name, args)
        }
    };
    let folder = std::env::temp_dir();
    launch(&program, args, &folder, NOT_FOR_EDITORS, START_TIME)
        .await
        .map(|_| ())
        .map_err(|error| match error {
            LaunchError::NotStarted(error) => format!("{name} did not start: {error}"),
            LaunchError::Failed(said) if said.is_empty() => {
                format!("{name} did not open the file. It gave no reason.")
            }
            LaunchError::Failed(said) => format!("{name} did not open the file. {said}"),
        })
}

/// The arguments that open the file. It is absolute, and so never an option.
fn editor_args(editor: &Editor, place: &Place, line: Option<u32>) -> Result<Vec<OsString>, String> {
    let with_line = |path: &str| format!("{path}:{}", line.unwrap_or(1));
    let args = match (editor.family, place) {
        // With `--goto` it is a file. Without, a remote path without an ending is a folder.
        (Family::Code { wsl: true, .. }, Place::Wsl(wsl)) => vec![
            "--remote".into(),
            format!("wsl+{}", wsl.distro),
            "--goto".into(),
            with_line(goto_path(&wsl.linux_path, editor)?),
        ],
        (Family::Code { ssh: true, .. }, Place::Ssh { has_port: true, .. }) => {
            return Err(format!(
                "{} takes the port of an SSH host only from your SSH configuration. Set the port there, and add the project with the name of the host alone.",
                editor.name
            ))
        }
        (
            Family::Code { ssh: true, .. },
            Place::Ssh {
                destination, path, ..
            },
        ) => vec![
            "--remote".into(),
            format!("ssh-remote+{destination}"),
            "--goto".into(),
            with_line(goto_path(path, editor)?),
        ],
        (family, place) => {
            let path = local_form(place, editor.name)?;
            match family {
                Family::Code { .. } if line.is_some() && goto_path(&path, editor).is_ok() => {
                    vec!["--goto".into(), with_line(&path)]
                }
                Family::Code { .. } => vec![path],
                // A name can end like a line.
                Family::Colon if line.is_some() || path.contains(':') => vec![with_line(&path)],
                Family::Colon => vec![path],
                Family::Jetbrains => line
                    .into_iter()
                    .flat_map(|line| ["--line".into(), line.to_string()])
                    .chain([path])
                    .collect(),
            }
        }
    };
    Ok(args.into_iter().map(OsString::from).collect())
}

/// With `--goto`, VS Code takes the first number between colons as the line.
fn goto_path<'a>(path: &'a str, editor: &Editor) -> Result<&'a str, String> {
    let has_number = path.split(':').skip(1).any(|part| {
        let part = part.trim();
        part.is_empty() || part.parse::<f64>().is_ok() || part.starts_with('0')
    });
    if has_number {
        return Err(format!(
            "{} would read a part of this file name as a line.",
            editor.name
        ));
    }
    Ok(path)
}

/// The path that a program on this computer can open.
fn local_form(place: &Place, name: &str) -> Result<String, String> {
    match place {
        Place::Here(path) => Ok(path.clone()),
        // Windows cannot have these in a name, and would read `\` as a folder.
        Place::Wsl(wsl)
            if wsl
                .linux_path
                .contains(['\\', ':', '*', '?', '"', '<', '>', '|']) =>
        {
            Err(format!(
                "Windows cannot open a file with this name, so {name} cannot either."
            ))
        }
        Place::Wsl(wsl) => Ok(wsl.to_unc_path()),
        Place::Ssh { destination, .. } => Err(format!(
            "The file is on {destination}, and BeadSpec+ knows no way to open it there with {name}."
        )),
    }
}

fn own_program(program: &str, os: TargetOs) -> Result<PathBuf, String> {
    let path = PathBuf::from(program.trim());
    if !path.is_absolute() {
        return Err("Enter the complete path of your editor in Settings.".into());
    }
    if os == TargetOs::MacOs && path.is_dir() {
        return Err(
            "This is a folder or an app. Enter the program inside it, in Contents/MacOS.".into(),
        );
    }
    if !is_program(&path) {
        return Err(format!("There is no program at {}.", path.display()));
    }
    // Only a shell can run a batch file.
    let is_exe = path
        .extension()
        .is_some_and(|end| end.eq_ignore_ascii_case("exe"));
    if os == TargetOs::Windows && !is_exe {
        return Err("On Windows this must be a program with the ending .exe.".into());
    }
    Ok(path)
}

/// Splits at spaces first and fills in the places afterwards, so that a file stays one
/// argument whatever its name is.
fn own_args(arguments: &str, file: &str, line: Option<u32>) -> Result<Vec<OsString>, String> {
    let words = split_words(arguments)?;
    if !words.iter().any(|word| word.contains("{file}")) {
        return Err(
            "The arguments of your editor need the place {file}. Add it in Settings.".into(),
        );
    }
    let line = line.unwrap_or(1).to_string();
    Ok(words
        .iter()
        // The file comes last, because its name can contain "{line}".
        .map(|word| word.replace("{line}", &line).replace("{file}", file).into())
        .collect())
}

/// Words with spaces stand in double quotes. Nothing else has a meaning.
fn split_words(text: &str) -> Result<Vec<String>, String> {
    let mut words = Vec::new();
    let mut word: Option<String> = None;
    let mut is_quoted = false;
    for c in text.chars() {
        match c {
            '"' => {
                is_quoted = !is_quoted;
                word.get_or_insert_default();
            }
            c if c.is_whitespace() && !is_quoted => words.extend(word.take()),
            c => word.get_or_insert_default().push(c),
        }
    }
    if is_quoted {
        return Err(
            "The arguments of your editor have an open quote. Close it in Settings.".into(),
        );
    }
    words.extend(word);
    Ok(words)
}

const OUTSIDE: &str = "This file is outside the project, so BeadSpec+ does not open it.";
const MISSING: &str = "This file is not there. It may have been moved or deleted.";

/// Finds the file and checks that it belongs to the project.
async fn locate(file: &EditorFile) -> Result<Place, String> {
    // The changes and specs of a project can be in a store.
    let is_plan = ["openspec/changes/", "openspec/specs/"]
        .iter()
        .any(|folder| file.path.starts_with(folder));
    let project_path = &if is_plan && matches!(file.root, FileRoot::Project) {
        crate::openspec_home::folder(&file.project_path).await?
    } else {
        file.project_path.clone()
    };
    let environment = TargetEnvironment::resolve(Some(project_path))?;
    let is_windows_path = cfg!(windows) && matches!(environment, TargetEnvironment::Local);
    check_relative(&file.path, is_windows_path)?;
    let root = match file.root {
        FileRoot::Project => "project",
        FileRoot::Repository => "repository",
    };
    let args = ["sh", "-c", LOCATE, "beadspec", root, &file.path];
    match environment {
        TargetEnvironment::Local => {
            locate_here(Path::new(project_path), file.root, &file.path).map(Place::Here)
        }
        TargetEnvironment::Wsl(wsl) => {
            let path = located(&wsl.run(&args).await?)?;
            Ok(Place::Wsl(WslWorkspace {
                distro: wsl.distro,
                linux_path: path,
            }))
        }
        TargetEnvironment::Ssh(ssh) => Ok(Place::Ssh {
            path: located(&ssh.run(&args).await?)?,
            destination: ssh.destination().to_owned(),
            has_port: ssh.port().is_some(),
        }),
    }
}

fn check_relative(path: &str, is_windows: bool) -> Result<(), String> {
    let is_inside = Path::new(path)
        .components()
        .all(|part| matches!(part, Component::Normal(_)));
    let is_fine = !path.is_empty()
        && is_inside
        && !path.split('/').any(|part| part == "..")
        && !path.chars().any(char::is_control)
        // The colon would name another stream of a file.
        && !(is_windows && path.contains(':'));
    is_fine.then_some(()).ok_or_else(|| OUTSIDE.into())
}

fn locate_here(project: &Path, root: FileRoot, path: &str) -> Result<String, String> {
    let project = dunce::canonicalize(project)
        .map_err(|_| "The folder of the project is not there.".to_owned())?;
    let base = match root {
        FileRoot::Project => project.as_path(),
        FileRoot::Repository => project
            .ancestors()
            .find(|dir| dir.join(".git").exists())
            .unwrap_or(&project),
    };
    let file = dunce::canonicalize(base.join(path)).map_err(|_| MISSING.to_owned())?;
    // This folder can be a link to where the plans of several projects are.
    let store = dunce::canonicalize(project.join("openspec")).ok();
    let is_inside = file.starts_with(base) || store.is_some_and(|store| file.starts_with(store));
    if !is_inside {
        return Err(OUTSIDE.into());
    }
    if !file.is_file() {
        return Err(MISSING.into());
    }
    file.into_os_string()
        .into_string()
        .map_err(|_| "BeadSpec+ cannot read the name of this file.".into())
}

/// The same as `locate_here`, for a Linux computer. Runs in the folder of the project.
const LOCATE: &str = r#"
project=$(pwd -P) || exit 5
base=$project
if [ "$1" = repository ]; then
  while [ ! -e "$base/.git" ]; do
    if [ -z "$base" ]; then base=$project; break; fi
    base=${base%/*}
  done
fi
[ -e "$base/$2" ] || exit 3
real=$(readlink -f "$base/$2") || exit 5
case $real in
  "$base"/*) ;;
  *)
    store=$(cd "$project/openspec" 2>/dev/null && pwd -P) || exit 4
    case $real in "$store"/*) ;; *) exit 4 ;; esac ;;
esac
[ -f "$real" ] || exit 3
printf '%s' "$real"
"#;

fn located(output: &ManagedOutput) -> Result<String, String> {
    let path = match output.exit_code {
        Some(0) => String::from_utf8(output.stdout.clone()).ok(),
        Some(3) => return Err(MISSING.into()),
        Some(4) => return Err(OUTSIDE.into()),
        _ => None,
    };
    path.filter(|path| path.starts_with('/') && !path.chars().any(char::is_control))
        .ok_or_else(|| {
            let said = String::from_utf8_lossy(&output.stderr);
            format!("The file could not be found there. {}", said.trim())
                .trim()
                .to_owned()
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn editor(id: &str) -> &'static Editor {
        EDITORS.iter().find(|editor| editor.id == id).unwrap()
    }

    fn args(id: &str, place: &Place, line: Option<u32>) -> Result<Vec<String>, String> {
        let args = editor_args(editor(id), place, line)?;
        Ok(args
            .into_iter()
            .map(|arg| arg.into_string().unwrap())
            .collect())
    }

    fn here(path: &str) -> Place {
        Place::Here(path.into())
    }

    fn wsl(path: &str) -> Place {
        Place::Wsl(WslWorkspace {
            distro: "Ubuntu-24.04".into(),
            linux_path: path.into(),
        })
    }

    fn ssh(has_port: bool) -> Place {
        Place::Ssh {
            destination: "dev@build".into(),
            has_port,
            path: "/srv/app/Makefile".into(),
        }
    }

    #[test]
    fn each_editor_gets_file_and_line_in_its_own_form() {
        let file = here("/p/a b.rs");
        for (id, with_line, without) in [
            ("vscode", vec!["--goto", "/p/a b.rs:12"], vec!["/p/a b.rs"]),
            ("zed", vec!["/p/a b.rs:12"], vec!["/p/a b.rs"]),
            ("sublime", vec!["/p/a b.rs:12"], vec!["/p/a b.rs"]),
            ("idea", vec!["--line", "12", "/p/a b.rs"], vec!["/p/a b.rs"]),
        ] {
            assert_eq!(args(id, &file, Some(12)).unwrap(), with_line);
            assert_eq!(args(id, &file, None).unwrap(), without);
        }
    }

    #[test]
    fn a_name_with_a_colon_is_not_read_as_a_line() {
        assert_eq!(
            args("vscode", &here("/p/a:b.md"), Some(3)).unwrap(),
            ["--goto", "/p/a:b.md:3"]
        );
        // Better the file without the line than another file.
        assert_eq!(
            args("vscode", &here("/p/a:7"), Some(3)).unwrap(),
            ["/p/a:7"]
        );
        assert_eq!(args("zed", &here("/p/a:7"), None).unwrap(), ["/p/a:7:1"]);
        assert!(args("vscode", &wsl("/p/a:7"), Some(3)).is_err());
        assert_eq!(
            args("vscode", &here(r"C:\p\a.rs"), Some(3)).unwrap(),
            ["--goto", r"C:\p\a.rs:3"]
        );
    }

    #[test]
    fn wsl_uses_the_remote_form_or_the_windows_path() {
        let file = wsl("/home/dev/app/a.rs");
        assert_eq!(
            args("vscode", &file, Some(4)).unwrap(),
            [
                "--remote",
                "wsl+Ubuntu-24.04",
                "--goto",
                "/home/dev/app/a.rs:4"
            ]
        );
        let unc = r"\\wsl.localhost\Ubuntu-24.04\home\dev\app\a.rs";
        assert_eq!(args("idea", &file, Some(4)).unwrap(), ["--line", "4", unc]);
        assert_eq!(file.shown(), unc);
        let error = args("idea", &wsl(r"/home/dev/a\b"), None).unwrap_err();
        assert!(error.contains("this name"), "{error}");
    }

    #[test]
    fn ssh_uses_the_remote_form_or_says_why_not() {
        assert_eq!(
            args("cursor", &ssh(false), None).unwrap(),
            [
                "--remote",
                "ssh-remote+dev@build",
                "--goto",
                "/srv/app/Makefile:1"
            ]
        );
        let error = args("vscode", &ssh(true), None).unwrap_err();
        assert!(error.contains("SSH configuration"), "{error}");
        for id in ["zed", "idea", "vscodium"] {
            let error = args(id, &ssh(false), None).unwrap_err();
            assert!(error.contains("dev@build"), "{error}");
        }
    }

    #[test]
    fn arguments_of_an_own_editor_are_split_before_the_file_is_filled_in() {
        let file = r#"/p/-a "b" {line} ü.md"#;
        let own = |arguments: &str| {
            own_args(arguments, file, Some(9)).map(|args| {
                args.into_iter()
                    .map(|arg| arg.into_string().unwrap())
                    .collect::<Vec<_>>()
            })
        };
        assert_eq!(
            own(r#"-e "my mode" "" +{line} {file}"#).unwrap(),
            ["-e", "my mode", "", "+9", file]
        );
        assert_eq!(own("{file}:{line}").unwrap(), [format!("{file}:9")]);
        assert!(own("--wait").unwrap_err().contains("{file}"));
        assert!(own(r#"{file} "x"#).unwrap_err().contains("quote"));
    }

    #[test]
    fn only_a_complete_path_to_a_program_is_an_own_editor() {
        let dir = tempfile::tempdir().unwrap();
        let text = dir.path().join("notes.cmd");
        std::fs::write(&text, "").unwrap();
        for program in ["", "vim", "./vim", dir.path().to_str().unwrap()] {
            for os in [TargetOs::Linux, TargetOs::MacOs, TargetOs::Windows] {
                assert!(own_program(program, os).is_err(), "{program}");
            }
        }
        assert!(own_program(text.to_str().unwrap(), TargetOs::Windows).is_err());
    }

    #[test]
    fn a_path_may_not_leave_its_folder() {
        for path in ["a.md", "-a b/\"ü\".md", "a..b/c"] {
            assert!(check_relative(path, true).is_ok(), "{path}");
        }
        for path in ["", "/etc/passwd", "../a", "a/../../b", "a\nb", "a\0"] {
            assert!(check_relative(path, false).is_err(), "{path:?}");
        }
        assert!(check_relative("a.md:stream", true).is_err());
    }

    #[cfg(unix)]
    mod on_disk {
        use std::os::unix::fs::symlink;

        use super::*;
        use crate::agent_env::find::tests::Computer;
        use crate::test_programs::write_program;

        const NAME: &str = "-a \"b\" $(id) ü.md";

        /// A repository with the project in a folder of it, and plans that lie elsewhere.
        struct Repository {
            computer: Computer,
            project: PathBuf,
        }

        fn repository() -> Repository {
            let computer = Computer::new(TargetOs::Linux);
            for file in [
                "repo/.git/HEAD".to_owned(),
                "repo/top.md".to_owned(),
                format!("repo/app/{NAME}"),
                "plans/changes/x/tasks.md".to_owned(),
                "secret.txt".to_owned(),
            ] {
                computer.file(&file, "text");
            }
            let base = dunce::canonicalize(computer.dir.path()).unwrap();
            let project = base.join("repo/app");
            symlink(base.join("plans"), project.join("openspec")).unwrap();
            symlink(base.join("secret.txt"), project.join("leak.md")).unwrap();
            symlink(&base, project.join("out")).unwrap();
            symlink(project.join(NAME), project.join("inside.md")).unwrap();
            Repository { computer, project }
        }

        /// The answer of the shell script, which runs on Linux computers only.
        async fn by_script(project: &Path, root: &str, path: &str) -> Result<String, String> {
            let project = project.to_str().unwrap();
            let args = ["-c", LOCATE, "beadspec", root, path];
            let output = crate::bd::runner::spawn_managed_with_limit(
                "sh",
                &args,
                Path::new(project),
                Duration::from_secs(60),
                &[],
                4096,
            )
            .await
            .unwrap();
            located(&output)
        }

        #[tokio::test]
        async fn finds_only_files_of_the_project() {
            let Repository {
                computer: _computer,
                project,
            } = repository();
            let base = project.parent().unwrap().parent().unwrap();
            let there = |path: &str| Ok(base.join(path).to_str().unwrap().to_owned());
            let outside = || Err(OUTSIDE.to_owned());
            let missing = || Err(MISSING.to_owned());
            for (root, path, expected) in [
                (FileRoot::Project, NAME, there(&format!("repo/app/{NAME}"))),
                (
                    FileRoot::Project,
                    "inside.md",
                    there(&format!("repo/app/{NAME}")),
                ),
                (
                    FileRoot::Project,
                    "openspec/changes/x/tasks.md",
                    there("plans/changes/x/tasks.md"),
                ),
                (FileRoot::Repository, "top.md", there("repo/top.md")),
                (FileRoot::Repository, "app/leak.md", outside()),
                (FileRoot::Project, "leak.md", outside()),
                (FileRoot::Project, "out/secret.txt", outside()),
                (FileRoot::Project, "top.md", missing()),
                (FileRoot::Project, "openspec/changes", missing()),
            ] {
                assert_eq!(locate_here(&project, root, path), expected, "{path}");
                let name = if root == FileRoot::Project {
                    "project"
                } else {
                    "repository"
                };
                assert_eq!(by_script(&project, name, path).await, expected, "{path}");
            }
        }

        #[tokio::test]
        async fn a_plan_in_a_store_is_opened_there() {
            let folder = tempfile::tempdir().unwrap();
            let (project, store) = (folder.path().join("app"), folder.path().join("team"));
            std::fs::create_dir_all(project.join("openspec")).unwrap();
            std::fs::write(project.join("openspec/config.yaml"), "store: team").unwrap();
            std::fs::create_dir_all(store.join("openspec/changes/x")).unwrap();
            std::fs::write(store.join("openspec/changes/x/tasks.md"), "").unwrap();
            let bin = folder.path().join("bin");
            let root = format!(
                r#"{{"root":{{"path":"{}","store_id":"team"}}}}"#,
                store.display()
            );
            write_program(&bin.join("openspec"), format!("#!/bin/sh\necho '{root}'\n"));
            let file = |path: &str| EditorFile {
                project_path: crate::commands::spec_review::remote::test_host::address(
                    &bin, &project,
                ),
                root: FileRoot::Project,
                path: path.into(),
                line: None,
            };
            let place = locate(&file("openspec/changes/x/tasks.md")).await.unwrap();
            assert!(place.shown().ends_with("/team/openspec/changes/x/tasks.md"));
            // The project keeps its own settings.
            let place = locate(&file("openspec/config.yaml")).await.unwrap();
            assert!(place.shown().ends_with("/app/openspec/config.yaml"));
        }

        #[tokio::test]
        async fn a_strange_name_is_one_argument_and_no_shell_reads_it() {
            let Repository { computer, project } = repository();
            computer.program("bin/code", "");
            let own = computer.program("my editor", "");
            let file = EditorFile {
                project_path: project.to_str().unwrap().into(),
                root: FileRoot::Project,
                path: NAME.into(),
                line: Some(7),
            };
            let vscode = EditorChoice::Found {
                id: "vscode".into(),
            };
            open(&vscode, &file, &computer.places).await.unwrap();
            let own = EditorChoice::Own {
                program: own.to_str().unwrap().into(),
                arguments: "+{line} {file}".into(),
            };
            open(&own, &file, &computer.places).await.unwrap();
            let path = project.join(NAME);
            let path = path.display();
            assert_eq!(
                computer.calls(),
                format!("code\n--goto\n{path}:7\nmy editor\n+7\n{path}\n")
            );
        }

        #[tokio::test]
        async fn a_failure_has_the_path_to_copy_unless_the_file_is_outside() {
            let Repository { computer, project } = repository();
            let ask = |path: &str| EditorFile {
                project_path: project.to_str().unwrap().into(),
                root: FileRoot::Project,
                path: path.into(),
                line: None,
            };
            let vscode = EditorChoice::Found {
                id: "vscode".into(),
            };
            let error = open(&vscode, &ask(NAME), &computer.places)
                .await
                .unwrap_err();
            assert!(error.message.contains("cannot find VS Code"));
            let path = project.join(NAME).to_str().map(str::to_owned);
            assert_eq!(error.path, path);

            let code = computer.program("bin/code", "");
            crate::test_programs::write_program(&code, "#!/bin/sh\necho no display >&2\nexit 1\n");
            let error = open(&vscode, &ask(NAME), &computer.places)
                .await
                .unwrap_err();
            assert_eq!(error.message, "VS Code did not open the file. no display");

            let error = open(&vscode, &ask("leak.md"), &computer.places)
                .await
                .unwrap_err();
            assert_eq!(error, OUTSIDE.to_owned().into());
        }
    }
}
