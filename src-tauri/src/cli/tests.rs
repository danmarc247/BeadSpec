//! With small scripts in place of `gc` and `openspec`.
use super::catalogue::CliFlagValue;
use super::*;
use crate::gascity::LocalTools;
use crate::settings::BinaryPaths;
use std::os::unix::fs::PermissionsExt;

/// Prints where it runs and every argument on its own line.
const ECHO: &str = "#!/bin/sh\n\
    if [ \"$1\" = version ]; then echo '{\"ok\":true,\"version\":\"1.5.3\"}'; exit 0; fi\n\
    if [ \"$1\" = help ]; then shift; echo \"help of $*\"; exit 0; fi\n\
    pwd; printf '<%s>\\n' \"$@\"; echo \"tracking=$DO_NOT_TRACK\"; echo oops >&2\n\
    case \"$*\" in *wait*) sleep 60 & echo $! > child; wait;; esac\nexit 3\n";

struct Setup {
    folder: tempfile::TempDir,
    gas: GasCity,
    program: PathBuf,
}

impl Setup {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("program");
        std::fs::write(&program, ECHO).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        for place in ["project", "city", "home", "empty"] {
            std::fs::create_dir(folder.path().join(place)).unwrap();
        }
        std::fs::write(
            folder.path().join("city/city.toml"),
            "[workspace]\nname = \"c\"\n",
        )
        .unwrap();
        let gas = GasCity::new(LocalTools {
            gc_home: Some(folder.path().join("home")),
            gc: Some(program.clone()),
        });
        Self {
            folder,
            gas,
            program,
        }
    }
    fn at(&self, name: &str) -> String {
        let path = self.folder.path().join(name);
        std::fs::canonicalize(path)
            .unwrap()
            .to_string_lossy()
            .into_owned()
    }
    fn programs(&self) -> Programs<'_> {
        Programs {
            gas: &self.gas,
            here: ThisComputer::new(BinaryPaths::default()),
            openspec: Some(self.program.clone()),
        }
    }
    fn request(&self, program: CliProgram, command: &str, args: &[&str]) -> CliRequest {
        CliRequest {
            program,
            command: command.split(' ').map(str::to_owned).collect(),
            args: args.iter().map(|value| vec![(*value).to_owned()]).collect(),
            flags: vec![],
            project_path: Some(self.at("project")),
            city_path: None,
            context: None,
            rig: None,
        }
    }
}

fn error<T>(result: Result<T, String>) -> String {
    result.err().expect("must fail")
}

#[tokio::test]
async fn runs_what_was_shown_and_only_once() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let mut request = setup.request(CliProgram::Openspec, "store remove", &["it's mine"]);
    request.command = vec!["show".into()];
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.command, r"openspec show 'it'\''s mine'");
    assert_eq!((preview.risk, preview.asks), (CliRisk::Read, false));
    assert_eq!(preview.folder, setup.at("project"));

    let done = cli.run(&programs, &request, &preview.token).await.unwrap();
    assert_eq!((done.end, done.exit_code), (CliEnd::Finished, Some(3)));
    for part in [
        &*setup.at("project"),
        "<show>\n<it's mine>",
        "tracking=1",
        "oops",
    ] {
        assert!(done.output.contains(part), "{}", done.output);
    }
    let again = cli.run(&programs, &request, &preview.token).await;
    assert!(error(again).contains("Look at it again"));
}

#[tokio::test]
async fn a_changed_command_needs_a_new_look() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let mut request = setup.request(CliProgram::Openspec, "store unregister", &["team"]);
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert!(preview.asks);
    for change in [
        |r: &mut CliRequest| r.args[0][0] = "other".into(),
        |r: &mut CliRequest| r.command[1] = "remove".into(),
        |r: &mut CliRequest| {
            r.flags.push(CliFlagValue {
                name: "json".into(),
                values: vec![],
            })
        },
        |r: &mut CliRequest| r.project_path = None,
    ] {
        let preview = cli.preview(&programs, &request).await.unwrap();
        let mut changed = request.clone();
        change(&mut changed);
        assert!(error(cli.run(&programs, &changed, &preview.token).await).contains("has changed"));
    }
    assert!(cli.run(&programs, &request, "nope").await.is_err());
    request.args.clear();
    assert!(cli.preview(&programs, &request).await.is_err());
}

#[tokio::test]
async fn a_city_that_is_off_is_not_woken_without_a_question() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let mut request = setup.request(CliProgram::Gc, "status", &[]);
    request.city_path = Some(setup.at("city"));
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert!(preview.asks && preview.notes[0].contains("does not run"));
    assert!(preview.command.starts_with("gc --city="));
    assert_eq!(preview.folder, setup.at("city"));
    let done = cli.run(&programs, &request, &preview.token).await.unwrap();
    assert!(done
        .output
        .contains(&format!("<--city={}>\n<status>", setup.at("city"))));

    request.city_path = Some(setup.at("empty"));
    assert!(error(cli.preview(&programs, &request).await).contains("no city.toml"));
    request.city_path = None;
    request.context = Some("prod".into());
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.command, "gc --context=prod status");
}

#[tokio::test]
async fn stopping_ends_the_command_and_its_children() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let request = setup.request(CliProgram::Openspec, "show", &["wait"]);
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert!(!cli.stop(&preview.token));
    let child = setup.folder.path().join("project/child");
    let stop = async {
        while std::fs::read_to_string(&child).map_or(true, |text| text.trim().is_empty()) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        assert!(cli.stop(&preview.token));
    };
    let (done, ()) = tokio::join!(cli.run(&programs, &request, &preview.token), stop);
    assert_eq!(done.unwrap().end, CliEnd::Stopped);
    let pid: i32 = std::fs::read_to_string(&child)
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    for _ in 0..100 {
        // SAFETY: signal 0 only asks whether the process exists.
        if unsafe { libc::kill(pid, 0) } != 0 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_ne!(unsafe { libc::kill(pid, 0) }, 0);
    assert!(!cli.stop(&preview.token));
}

#[tokio::test]
async fn a_command_runs_only_the_way_it_is_meant_to() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    for (mode, reason) in [(CliMode::Terminal, "terminal"), (CliMode::Agent, "agents")] {
        let list = &catalogue::catalogue(CliProgram::Gc).commands;
        let command = list.iter().find(|c| c.mode == mode).unwrap();
        let mut request = setup.request(CliProgram::Gc, "x", &[]);
        request.command.clone_from(&command.path);
        request.args = command.args.iter().map(|_| vec!["x".into()]).collect();
        let preview = cli.preview(&programs, &request).await.unwrap();
        assert!(error(cli.run(&programs, &request, &preview.token).await).contains(reason));
    }
}

#[tokio::test]
async fn help_comes_from_the_installed_program() {
    let setup = Setup::new();
    let programs = setup.programs();
    let command = ["bd".to_owned()];
    let found = help(&programs, CliProgram::Gc, &command, None)
        .await
        .unwrap();
    assert_eq!(found.version.as_deref(), Some("1.5.3"));
    assert_eq!(found.help, "help of bd");
    let unknown = ["--exec".to_owned()];
    assert!(help(&programs, CliProgram::Gc, &unknown, None)
        .await
        .is_err());
}

#[tokio::test]
async fn a_missing_program_is_named() {
    let setup = Setup::new();
    let programs = Programs {
        openspec: None,
        ..setup.programs()
    };
    let request = setup.request(CliProgram::Openspec, "list", &[]);
    let reason = error(Cli::default().preview(&programs, &request).await);
    assert!(reason.starts_with("openspec was not found"));
}
