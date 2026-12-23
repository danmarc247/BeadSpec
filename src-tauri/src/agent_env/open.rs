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
    /// An OpenCode session in OpenChamber.
    Session { id: String },
}

/// What a request comes down to.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Step {
    Link(String),
    Folder(PathBuf),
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
            AgentApp::Paseo | AgentApp::HerdrTerminal | AgentApp::HerdrDesktop | AgentApp::Rex,
            AgentAppRequest::Folder { path },
        ) => local_folder(app, path).map(Step::Folder),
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

/// Runs the program's own command for opening `folder`.
pub(crate) async fn open_folder(
    app: AgentApp,
    folder: &Path,
    places: &LocalPlaces,
) -> Result<(), String> {
    if app == AgentApp::Rex && places.os == TargetOs::Linux {
        return Err("Rex has no app for Linux yet.".into());
    }
    let program = match places.command(app).await {
        Some(AgentAppFinding {
            state: FindingState::Found,
            path,
            ..
        }) => path,
        Some(other) => {
            return Err(format!(
                "{} is not a {} that BeadSpec recognises.",
                other.path,
                app.command()
            ))
        }
        None => {
            return Err(format!(
            "BeadSpec cannot find the command {} on this computer. Open the folder in {} yourself.",
            app.command(),
            app.name()
        ))
        }
    };
    let mut command = tokio::process::Command::new(&program);
    command
        .args(folder_args(app, folder))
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
    let Ok(ended) = tokio::time::timeout(START_TIME, child.wait()).await else {
        return Ok(());
    };
    if ended.is_ok_and(|status| status.success()) {
        return Ok(());
    }
    if let Some(reader) = reader {
        let _ = tokio::time::timeout(Duration::from_millis(500), reader).await;
    }
    let said = said.lock().unwrap_or_else(|err| err.into_inner());
    let detail = String::from_utf8_lossy(&said);
    Err(format!(
        "{} did not open the folder. {}",
        app.name(),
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
