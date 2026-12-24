//! Opens a project, an issue or a session in one of the programs, when the user asks.
//! Text from issues is untrusted: it only ever becomes an encoded value in a link.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use tokio::io::AsyncReadExt;

use super::find::{AgentAppFinding, FindingState, LocalPlaces};
use super::AgentApp;
use crate::process::HideConsole;
use crate::tools::plan::TargetOs;
use crate::tools::probe::TargetEnvironment;

/// T3 Code refuses a longer prompt.
const PROMPT_LIMIT: usize = 8_000;
/// A program that is still running after this has been started and is left alone.
/// Tests get more, because a busy computer can take seconds to run a program.
const START_TIME: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 10 });
/// `orca open` itself waits 15 seconds for the window.
const ORCA_STEP_TIME: Duration = Duration::from_secs(if cfg!(test) { 60 } else { 30 });

#[derive(Debug, Clone, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentAppRequest {
    /// An unsent draft in T3 Code. `prompt` is the text that the user has seen.
    Draft {
        prompt: String,
        repository: Option<String>,
    },
    /// The folder of a project on this computer.
    Folder { path: String },
    /// A new worktree in Orca, named after the issue. No agent starts in it.
    Worktree { path: String, issue: String },
    /// An OpenCode session in OpenChamber.
    Session { id: String },
}

/// What a request comes down to.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Step {
    Link(String),
    Folder(PathBuf),
    Worktree { folder: PathBuf, name: String },
}

/// Checks the request. Nothing is opened yet.
pub(crate) fn plan(app: AgentApp, request: &AgentAppRequest) -> Result<Step, String> {
    match (app, request) {
        (AgentApp::T3code, AgentAppRequest::Draft { prompt, repository }) => {
            draft_link(prompt, repository.as_deref()).map(Step::Link)
        }
        (AgentApp::Openchamber, AgentAppRequest::Session { id }) => {
            session_link(id).map(Step::Link)
        }
        (
            AgentApp::Paseo
            | AgentApp::HerdrTerminal
            | AgentApp::HerdrDesktop
            | AgentApp::Rex
            | AgentApp::Orca,
            AgentAppRequest::Folder { path },
        ) => local_folder(app, path).map(Step::Folder),
        (AgentApp::Orca, AgentAppRequest::Worktree { path, issue }) => {
            let folder = local_folder(app, path)?;
            if !folder.join(".git").exists() {
                return Err("A worktree needs a project folder with Git.".into());
            }
            let name = worktree_name(issue)?;
            Ok(Step::Worktree { folder, name })
        }
        _ => Err(format!("BeadSpec cannot open this in {}.", app.name())),
    }
}

/// `t3code://` stays on this computer. The web address for the same draft would send the
/// text to app.t3.codes.
fn draft_link(prompt: &str, repository: Option<&str>) -> Result<String, String> {
    // T3 Code counts UTF-16 units.
    if prompt.trim().is_empty() || prompt.encode_utf16().count() > PROMPT_LIMIT {
        return Err(format!(
            "T3 Code takes prompts of 1 to {PROMPT_LIMIT} characters."
        ));
    }
    if prompt.chars().any(|c| c.is_control() && c != '\n') {
        return Err("The prompt has control characters.".into());
    }
    let mut values = vec![("prompt", prompt)];
    if let Some(repository) = repository {
        let is_part = |part: &str| {
            !part.is_empty()
                && !part.chars().all(|c| c == '.')
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
        };
        match repository.split_once('/') {
            Some((owner, name)) if is_part(owner) && is_part(name) => {
                values.push(("repo", repository));
            }
            _ => return Err("This is not the name of a GitHub repository.".into()),
        }
    }
    reqwest::Url::parse_with_params("t3code://new", values)
        .map(String::from)
        .map_err(|error| error.to_string())
}

fn session_link(id: &str) -> Result<String, String> {
    let is_id = id
        .strip_prefix("ses_")
        .is_some_and(|rest| (1..=100).contains(&rest.len()))
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    is_id
        .then(|| format!("openchamber://session/{id}"))
        .ok_or_else(|| "This is not the ID of an OpenCode session.".into())
}

/// The ID becomes the name of a branch and a folder, and an argument.
fn worktree_name(issue: &str) -> Result<String, String> {
    let is_id = issue.len() <= 100
        && issue.starts_with(|c: char| c.is_ascii_alphanumeric())
        && issue.ends_with(|c: char| c.is_ascii_alphanumeric())
        && !issue.contains("..")
        && issue
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
    is_id
        .then(|| issue.to_owned())
        .ok_or_else(|| "This issue ID cannot be the name of a worktree.".into())
}

fn local_folder(app: AgentApp, path: &str) -> Result<PathBuf, String> {
    let is_local = matches!(
        TargetEnvironment::resolve(Some(path)),
        Ok(TargetEnvironment::Local)
    );
    if !is_local {
        return Err(format!(
            "BeadSpec can open a folder in {} only if the project is on this computer.",
            app.name()
        ));
    }
    let folder = dunce::canonicalize(path).map_err(|_| "This folder is not there.".to_owned())?;
    folder
        .is_dir()
        .then_some(folder)
        .ok_or_else(|| "This is not a folder.".into())
}

/// The arguments that open `folder`, which is absolute and so never an option.
fn folder_args(app: AgentApp, folder: &Path) -> Vec<OsString> {
    let name = folder
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.starts_with('-'));
    let mut args: Vec<OsString> = Vec::new();
    match app {
        AgentApp::HerdrTerminal => {
            args.extend(["workspace", "create", "--cwd"].map(OsString::from));
            args.push(folder.into());
            if let Some(name) = name {
                args.extend(["--label".into(), name.into()]);
            }
            args.push("--focus".into());
        }
        AgentApp::HerdrDesktop => {
            let mut space = serde_json::json!({ "folder": folder.to_string_lossy() });
            if let Some(name) = name {
                space["name"] = name.into();
            }
            args.extend(["do".into(), "space.new".into(), space.to_string().into()]);
        }
        AgentApp::Rex => args.extend(["app".into(), folder.into()]),
        _ => args.push(folder.into()),
    }
    args
}

/// `path:<folder>`, one of Orca's ways to name a project or a worktree.
fn orca_selector(folder: &Path) -> OsString {
    let mut selector = OsString::from("path:");
    selector.push(folder);
    selector
}

/// Orca is asked in three steps: open its window, add the project (which changes nothing if
/// it is there already), then show the project or make the worktree.
fn orca_steps(folder: &Path, worktree: Option<&str>) -> [Vec<OsString>; 3] {
    let words = |words: &[&str]| words.iter().map(OsString::from).collect::<Vec<_>>();
    let git = folder.join(".git");
    let mut add = words(&["repo", "add", "--path"]);
    add.push(folder.into());
    if !git.exists() {
        add.extend(words(&["--kind", "folder"]));
    }
    // Orca adds the main folder of a linked worktree, whose `.git` is a file.
    let is_linked = git.is_file();
    let last = match worktree {
        // The project's setup script does not run, and Orca would start an agent only with
        // `--agent`.
        Some(name) => {
            let mut create = words(&["worktree", "create", "--name", name]);
            if !is_linked {
                // Otherwise Orca takes the project of the folder in which it is called.
                create.extend(["--repo".into(), orca_selector(folder)]);
            }
            create.extend(words(&["--no-parent", "--setup", "skip", "--activate"]));
            create
        }
        None => {
            let kind = if is_linked { "--worktree" } else { "--project" };
            let mut open = words(&["open", "--new-window", kind]);
            open.push(orca_selector(folder));
            open
        }
    };
    [words(&["open"]), add, last]
}

/// Makes a worktree in Orca, without an agent.
pub(crate) async fn make_worktree(
    folder: &Path,
    name: &str,
    places: &LocalPlaces,
) -> Result<(), String> {
    let program = find_program(AgentApp::Orca, places, "Create the worktree").await?;
    ask_orca(&program, folder, Some(name)).await
}

async fn ask_orca(program: &str, folder: &Path, worktree: Option<&str>) -> Result<(), String> {
    let [start, add, last] = orca_steps(folder, worktree);
    for args in [start, add] {
        if run(AgentApp::Orca, program, args, folder, ORCA_STEP_TIME).await? == Ended::StillRunning
        {
            return Err("Orca did not answer in time. Open it, then try again.".into());
        }
    }
    run(AgentApp::Orca, program, last, folder, ORCA_STEP_TIME)
        .await
        .map(|_| ())
}

/// Runs the program's own command for opening `folder`.
pub(crate) async fn open_folder(
    app: AgentApp,
    folder: &Path,
    places: &LocalPlaces,
) -> Result<(), String> {
    if app == AgentApp::Rex && places.os == TargetOs::Linux {
        return Err("Rex has no app for Linux yet.".into());
    }
    let program = find_program(app, places, "Open the folder").await?;
    if app == AgentApp::Orca {
        return ask_orca(&program, folder, None).await;
    }
    run(app, &program, folder_args(app, folder), folder, START_TIME)
        .await
        .map(|_| ())
}

/// `task` is what the user can do in the program itself when it is not found.
async fn find_program(app: AgentApp, places: &LocalPlaces, task: &str) -> Result<String, String> {
    let command = places.command_name(app);
    match places.command(app).await {
        Some(AgentAppFinding {
            state: FindingState::Found,
            path,
            ..
        }) => Ok(path),
        Some(other) => Err(format!(
            "{} is not a {command} that BeadSpec recognises.",
            other.path
        )),
        None => Err(format!(
            "BeadSpec cannot find the command {command} of {name} on this computer. {task} in {name} yourself.",
            name = app.name()
        )),
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Ended {
    Well,
    /// Left alone after `limit`.
    StillRunning,
}

/// Runs one command of `app`. An error has what the command wrote.
async fn run(
    app: AgentApp,
    program: &str,
    args: Vec<OsString>,
    folder: &Path,
    limit: Duration,
) -> Result<Ended, String> {
    let mut command = tokio::process::Command::new(program);
    command
        .args(args)
        // They would send Orca's commands to another computer.
        .env_remove("ORCA_ENVIRONMENT")
        .env_remove("ORCA_PAIRING_CODE")
        .current_dir(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .hide_console();
    // Closing BeadSpec must not close what the user opened.
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command
        .spawn()
        .map_err(|error| format!("{program} did not start: {error}"))?;

    // An app that keeps the pipe open may still write to it, so it is read to the end.
    let said = Arc::new(Mutex::new(Vec::new()));
    let reader = child.stderr.take().map(|mut pipe| {
        let said = said.clone();
        tokio::spawn(async move {
            let mut part = [0; 4096];
            while let Ok(count @ 1..) = pipe.read(&mut part).await {
                let mut said = said.lock().unwrap_or_else(|err| err.into_inner());
                if said.len() < 16 * 1024 {
                    said.extend_from_slice(&part[..count]);
                }
            }
        })
    });
    let Ok(ended) = tokio::time::timeout(limit, child.wait()).await else {
        return Ok(Ended::StillRunning);
    };
    if ended.is_ok_and(|status| status.success()) {
        return Ok(Ended::Well);
    }
    if let Some(reader) = reader {
        let _ = tokio::time::timeout(Duration::from_millis(500), reader).await;
    }
    let said = said.lock().unwrap_or_else(|err| err.into_inner());
    let detail = String::from_utf8_lossy(&said);
    Err(format!(
        "{} did not {}. {}",
        app.name(),
        if app == AgentApp::Orca {
            "do this"
        } else {
            "open the folder"
        },
        match detail.trim() {
            "" if app == AgentApp::HerdrDesktop => "Its window must be open.",
            "" => "It gave no reason.",
            detail => detail,
        }
    ))
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::super::find::tests::Computer;
    use super::*;

    fn draft(prompt: &str, repository: Option<&str>) -> Result<Step, String> {
        let request = AgentAppRequest::Draft {
            prompt: prompt.into(),
            repository: repository.map(str::to_owned),
        };
        plan(AgentApp::T3code, &request)
    }

    #[test]
    fn issue_text_stays_one_value_of_the_link() {
        let prompt = "Issue h-1: \"a&repo=evil/x#b\" $(id) %00 + ü\nnext";
        let Ok(Step::Link(link)) = draft(prompt, Some("acme/harbor")) else {
            panic!("no link");
        };
        let url = reqwest::Url::parse(&link).unwrap();
        assert_eq!((url.scheme(), url.host_str()), ("t3code", Some("new")));
        assert_eq!(url.fragment(), None);
        let values: Vec<_> = url.query_pairs().into_owned().collect();
        assert_eq!(
            values,
            [
                ("prompt".to_owned(), prompt.to_owned()),
                ("repo".to_owned(), "acme/harbor".to_owned())
            ]
        );
        assert!(link.is_ascii() && !link.contains([' ', '"', '\n', '$']));
    }

    #[test]
    fn refuses_what_t3_code_would_refuse() {
        assert!(draft(&"x".repeat(8_000), None).is_ok());
        for prompt in [
            &"x".repeat(8_001),
            &"🚢".repeat(4_001),
            "",
            " \n",
            "a\u{1b}[0m",
        ] {
            assert!(draft(prompt, None).is_err());
        }
        for repository in ["acme", "acme/", "a/b/c", "../x", "a b/c", "https://x/y"] {
            assert!(draft("Hello", Some(repository)).is_err(), "{repository}");
        }
    }

    #[test]
    fn a_session_link_takes_only_session_ids() {
        let open = |id: &str| {
            plan(
                AgentApp::Openchamber,
                &AgentAppRequest::Session { id: id.into() },
            )
        };
        assert_eq!(
            open("ses_4f2A9"),
            Ok(Step::Link("openchamber://session/ses_4f2A9".into()))
        );
        for id in ["", "ses_", "ses_a/../../x", "ses_a?b", "xses_a", "ses_a b"] {
            assert!(open(id).is_err(), "{id}");
        }
    }

    #[test]
    fn folders_must_exist_on_this_computer() {
        let dir = tempfile::tempdir().unwrap();
        let open = |app, path: &str| plan(app, &AgentAppRequest::Folder { path: path.into() });
        let real = dir.path().to_str().unwrap();
        assert!(open(AgentApp::Paseo, real).is_ok());
        assert!(open(AgentApp::Paseo, "ssh://build/srv/app").is_err());
        assert!(open(AgentApp::Paseo, r"\\wsl.localhost\Ubuntu\home\dev\app").is_err());
        assert!(open(AgentApp::Paseo, &format!("{real}/missing")).is_err());
        // No proven way, so there is none.
        assert!(open(AgentApp::Paradev, real).is_err());
        assert!(open(AgentApp::T3code, real).is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_folder_with_a_strange_name_is_one_argument() {
        let computer = Computer::new(TargetOs::MacOs);
        let name = "--focus $(id) \"ü\"";
        let folder = computer.dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        for command in ["paseo", "herdr", "herdr-app"] {
            computer.program(&format!("bin/{command}"), "1.0.0");
        }
        for app in [
            AgentApp::Paseo,
            AgentApp::HerdrTerminal,
            AgentApp::HerdrDesktop,
        ] {
            open_folder(app, &folder, &computer.places).await.unwrap();
        }
        let path = folder.display();
        let json = serde_json::json!({ "folder": folder.to_str() });
        assert_eq!(
            computer.calls(),
            format!(
                "paseo\n--version\npaseo\n{path}\n\
                 herdr\n--version\nherdr\nworkspace\ncreate\n--cwd\n{path}\n--focus\n\
                 herdr-app\n--version\nherdr-app\ndo\nspace.new\n{json}\n"
            )
        );
    }

    #[test]
    fn a_worktree_needs_git_and_an_issue_id_as_its_name() {
        let dir = tempfile::tempdir().unwrap();
        let ask = |app, issue: &str| {
            let path = dir.path().to_str().unwrap().into();
            let issue = issue.into();
            plan(app, &AgentAppRequest::Worktree { path, issue })
        };
        assert!(ask(AgentApp::Orca, "h-1").unwrap_err().contains("Git"));
        std::fs::create_dir(dir.path().join(".git")).unwrap();
        let folder = dunce::canonicalize(dir.path()).unwrap();
        let name = "harbor-9k2.3".to_owned();
        assert_eq!(
            ask(AgentApp::Orca, &name),
            Ok(Step::Worktree { folder, name })
        );
        for issue in [
            "", "--agent", "a b", "a/../b", "a..b", "a.", "$(id)", "ü", "a\n",
        ] {
            assert!(ask(AgentApp::Orca, issue).is_err(), "{issue}");
        }
        assert!(ask(AgentApp::Paseo, "h-1").is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn orca_opens_a_project_and_makes_a_worktree_without_an_agent() {
        let computer = Computer::new(TargetOs::Linux);
        computer.program("bin/orca-ide", "1.4.321");
        computer.program("bin/orca", "speaking");
        let folder = computer.dir.path().join("--agent $(id)");
        std::fs::create_dir(&folder).unwrap();
        let path = folder.display();
        let before = std::cell::Cell::new(0);
        let new_calls = || {
            let calls = computer.calls();
            calls[before.replace(calls.len())..].replace("orca-ide\n", "> ")
        };
        let look = "> --version\n> open\n> repo\nadd\n--path\n";

        open_folder(AgentApp::Orca, &folder, &computer.places)
            .await
            .unwrap();
        assert_eq!(
            new_calls(),
            format!("{look}{path}\n--kind\nfolder\n> open\n--new-window\n--project\npath:{path}\n")
        );

        std::fs::create_dir(folder.join(".git")).unwrap();
        make_worktree(&folder, "h-1", &computer.places)
            .await
            .unwrap();
        let end = "--no-parent\n--setup\nskip\n--activate\n";
        assert_eq!(
            new_calls(),
            format!("{look}{path}\n> worktree\ncreate\n--name\nh-1\n--repo\npath:{path}\n{end}")
        );

        // A linked worktree: Orca knows its main folder, not this one, as the project.
        std::fs::remove_dir(folder.join(".git")).unwrap();
        std::fs::write(folder.join(".git"), "gitdir: elsewhere").unwrap();
        open_folder(AgentApp::Orca, &folder, &computer.places)
            .await
            .unwrap();
        assert_eq!(
            new_calls(),
            format!("{look}{path}\n> open\n--new-window\n--worktree\npath:{path}\n")
        );
        make_worktree(&folder, "h-1", &computer.places)
            .await
            .unwrap();
        assert_eq!(
            new_calls(),
            format!("{look}{path}\n> worktree\ncreate\n--name\nh-1\n{end}")
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn orca_stops_at_the_first_step_that_fails() {
        let computer = Computer::new(TargetOs::Linux);
        let folder = computer.dir.path();
        computer.program("bin/orca", "speaking");
        let error = open_folder(AgentApp::Orca, folder, &computer.places).await;
        assert!(error.unwrap_err().contains("orca-ide"));

        let orca = computer.program("bin/orca-ide", "1.4.321");
        let script = std::fs::read_to_string(&orca).unwrap();
        let script = format!("{script}[ \"$1\" != repo ] || {{ echo no access >&2; exit 1; }}\n");
        crate::test_programs::write_program(&orca, script);
        let error = make_worktree(folder, "h-1", &computer.places).await;
        assert_eq!(error.unwrap_err(), "Orca did not do this. no access");
        assert!(!computer.calls().contains("worktree"));
        assert!(!computer.calls().contains("speaking"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_missing_orca_is_named_as_on_this_computer() {
        for (os, command) in [
            (TargetOs::Linux, "orca-ide"),
            (TargetOs::MacOs, "orca"),
            (TargetOs::Windows, "orca"),
        ] {
            let computer = Computer::new(os);
            let folder = computer.dir.path();
            let start =
                format!("BeadSpec cannot find the command {command} of Orca on this computer. ");
            let error = open_folder(AgentApp::Orca, folder, &computer.places).await;
            let advice = "Open the folder in Orca yourself.";
            assert_eq!(error.unwrap_err(), format!("{start}{advice}"));
            let error = make_worktree(folder, "h-1", &computer.places).await;
            let advice = "Create the worktree in Orca yourself.";
            assert_eq!(error.unwrap_err(), format!("{start}{advice}"));
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn says_why_a_folder_did_not_open() {
        let computer = Computer::new(TargetOs::Linux);
        let folder = computer.dir.path();
        let open = |app| open_folder(app, folder, &computer.places);
        assert!(open(AgentApp::Paseo)
            .await
            .unwrap_err()
            .contains("cannot find"));
        assert!(open(AgentApp::Rex).await.unwrap_err().contains("Linux"));

        let herdr = computer.program("bin/herdr", "");
        crate::test_programs::write_program(
            &herdr,
            "#!/bin/sh\necho no herdr server is running >&2\nexit 1\n",
        );
        let error = open(AgentApp::HerdrTerminal).await.unwrap_err();
        assert!(error.contains("no herdr server is running"), "{error}");
    }
}
