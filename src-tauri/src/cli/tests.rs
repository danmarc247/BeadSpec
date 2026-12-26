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
            bd: Some(self.program.clone()),
            gitnexus: Some(self.program.clone()),
            ruflo: Some(self.program.clone()),
            cass: Some(self.program.clone()),
            may_write: Ok(()),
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
            terminal: false,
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

    let mut metrics = setup.request(CliProgram::Gc, "metrics status", &[]);
    metrics.project_path = None;
    let preview = cli.preview(&programs, &metrics).await.unwrap();
    let done = cli.run(&programs, &metrics, &preview.token).await.unwrap();
    let expected = format!(
        "tracking={}\n",
        std::env::var("DO_NOT_TRACK").unwrap_or_default()
    );
    assert!(done.output.contains(&expected), "{}", done.output);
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
        |r: &mut CliRequest| r.command[1] = "doctor".into(),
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

    // These only read files, so there is nothing to ask.
    let mut files = setup.request(CliProgram::Gc, "order list", &[]);
    files.city_path = Some(setup.at("city"));
    let preview = cli.preview(&programs, &files).await.unwrap();
    assert!(!preview.asks && preview.notes.is_empty());
    files.command = vec!["storage".into(), "repair-sequence".into()];
    assert!(!cli.preview(&programs, &files).await.unwrap().asks);
    files.flags = vec![CliFlagValue {
        name: "floor".into(),
        values: vec!["7".into()],
    }];
    let preview = cli.preview(&programs, &files).await.unwrap();
    assert!(preview.asks && preview.notes[0].contains("does not run"));

    request.city_path = Some(setup.at("empty"));
    assert!(error(cli.preview(&programs, &request).await).contains("no city.toml"));
    request.city_path = None;
    request.context = Some("prod".into());
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.command, "gc --context=prod status");
}

#[tokio::test]
async fn a_city_whose_folder_is_gone_can_be_forgotten() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let gone = setup.at("empty") + "/gone";
    let mut request = setup.request(CliProgram::Gc, "unregister", &[&gone]);
    request.city_path = Some(gone.clone());
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.command, format!("gc unregister {gone}"));
    assert_eq!(preview.folder, setup.at("project"));
    assert!(preview.asks);
    request.project_path = None;
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert!(Path::new(&preview.folder).is_dir());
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

/// `gc` of a city whose pack `tools` has a group, and which also lists one of its own commands.
const WITH_PACKS: &str = r#"#!/bin/sh
[ "$1" = version ] && { echo '{"ok":true,"version":"1.5.3"}'; exit 0; }
last=; for last in "$@"; do :; done
city=$1; [ "$last" = --help ] || { echo "ran $* in $PWD for $GC_CITY"; exit 0; }
shift
case "$*" in
  --help) printf 'Usage:\n  gc\n\nAvailable Commands:\n  rig    Commands from the rig import\n  status Show the city\n  tools  Commands from the tools import\n  dolt   Commands from the dolt import\n\nFlags:\n  -h\n';;
  'tools --help') printf 'Commands from the tools import\n\nUsage:\n\nAvailable Commands:\n  greet   Say hello\n  repo    \n  help    Help\n\nFlags:\n';;
  'tools repo --help') printf 'Usage:\n\nAvailable Commands:\n  sync  \n\nFlags:\n';;
  'dolt --help') printf 'Usage:\n\nAvailable Commands:\n  list   List Dolt databases\n  status Not the known one\n  sql    Open an interactive Dolt SQL shell\n\nFlags:\n';;
  'tools greet --help') printf 'Says hello to everyone.\n\nMore.\n\nUsage:\n  gc tools greet [flags]\n';;
  *) printf 'Usage:\n  gc x [flags]\n';;
esac
"#;

#[tokio::test]
async fn commands_of_packs_are_listed_and_run_like_the_others() {
    let setup = Setup::new();
    std::fs::write(&setup.program, WITH_PACKS).unwrap();
    let (cli, programs) = (Cli::default(), setup.programs());
    let city = setup.at("city");
    let list = packs::list(&programs, &city).await.unwrap();
    let names: Vec<_> = list.iter().map(|command| command.path.join(" ")).collect();
    assert_eq!(
        names,
        [
            "dolt list",
            "dolt sql",
            "dolt status",
            "tools greet",
            "tools repo sync"
        ]
    );
    let (read, shell, other, greet, sync) = (&list[0], &list[1], &list[2], &list[3], &list[4]);
    assert_eq!((read.risk, &read.note), (CliRisk::Read, &None));
    assert_eq!(shell.mode, CliMode::Terminal);
    // Only the name is that of a known command.
    assert_eq!(other.risk, CliRisk::Destructive);
    assert_eq!(
        (&*greet.title, &*greet.description),
        ("Say hello", "Say hello")
    );
    assert_eq!(
        (&*sync.title, &*sync.group),
        ("tools repo sync", "Pack “tools”")
    );

    let mut request = setup.request(CliProgram::Gc, "tools greet", &["--loud"]);
    request.city_path = Some(city.clone());
    request.rig = Some("app".into());
    let preview = cli.preview(&programs, &request).await.unwrap();
    // `gc` hands `--city` and `--rig` on to the script, which may refuse them or take them for its own.
    assert_eq!(preview.command, "gc tools greet --loud");
    assert_eq!(preview.folder, city);
    assert!(
        preview.asks
            && preview
                .notes
                .iter()
                .any(|note| note.contains("script of the pack"))
    );
    let done = cli.run(&programs, &request, &preview.token).await.unwrap();
    assert!(
        done.output
            .contains(&format!("ran tools greet --loud in {city} for {city}")),
        "{}",
        done.output
    );

    request.command = vec!["dolt".into(), "list".into()];
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.risk, CliRisk::Destructive);

    for unknown in [
        "tools",
        "tools repo",
        "tools gone",
        "tools --help",
        "rig nothing",
    ] {
        request.command = unknown.split(' ').map(str::to_owned).collect();
        let reason = error(cli.preview(&programs, &request).await);
        assert!(reason.contains("does not know"), "{unknown}: {reason}");
    }
    request.command = vec!["tools".into(), "greet".into()];
    request.city_path = None;
    assert!(cli.preview(&programs, &request).await.is_err());
}

#[tokio::test]
async fn any_command_can_run_in_a_terminal_instead() {
    let setup = Setup::new();
    let (cli, programs) = (Cli::default(), setup.programs());
    let mut request = setup.request(CliProgram::Openspec, "list", &[]);
    request.terminal = true;
    let preview = cli.preview(&programs, &request).await.unwrap();
    assert_eq!(preview.mode, CliMode::Terminal);
    let reason = error(cli.run(&programs, &request, &preview.token).await);
    assert!(reason.contains("terminal"));
}

#[tokio::test]
async fn a_pack_explains_its_own_command() {
    let setup = Setup::new();
    std::fs::write(&setup.program, WITH_PACKS).unwrap();
    let programs = setup.programs();
    let command = ["tools".to_owned(), "greet".to_owned()];
    let city = setup.at("city");
    let found = help(&programs, CliProgram::Gc, &command, Some(&city)).await;
    assert_eq!(found.unwrap().help, "Says hello to everyone.\n\nMore.");
    assert!(help(&programs, CliProgram::Gc, &command, None)
        .await
        .is_err());
}

#[tokio::test]
async fn a_chosen_store_is_added_where_a_command_can_use_it() {
    let setup = Setup::new();
    let programs = setup.programs();
    let line = |request: CliRequest| {
        let programs = &programs;
        async move {
            let preview = Cli::default().preview(programs, &request).await.unwrap();
            preview.command
        }
    };
    let request = |command: &str, args: &[&str]| setup.request(CliProgram::Openspec, command, args);
    let archive = request("archive", &["add-x"]).in_store("team".into());
    assert!(line(archive.clone()).await.contains("--store=team"));
    let other = archive.in_store("other".into());
    assert!(line(other).await.contains("--store=team"));
    let update = request("update", &[]).in_store("team".into());
    assert!(!line(update).await.contains("--store"));
}

/// Reads the commands of the packs of a real city and runs two that only read, on this computer
/// or over SSH:
///
/// BEADSPEC_TEST_CLI_CITY=/path/or/ssh-address cargo test --lib real_city_lists -- --ignored
#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_CLI_CITY set to a city that runs, and gc on the PATH"]
async fn real_city_lists_and_runs_its_commands() {
    let city = std::env::var("BEADSPEC_TEST_CLI_CITY").expect("address of a city");
    let gas = GasCity::default();
    let programs = Programs {
        gas: &gas,
        here: ThisComputer::new(BinaryPaths::default()),
        openspec: None,
        bd: None,
        gitnexus: None,
        ruflo: None,
        cass: None,
        may_write: Ok(()),
    };
    let of_packs = packs::list(&programs, &city).await.unwrap();
    let names: Vec<_> = of_packs.iter().map(|c| c.path.join(" ")).collect();
    assert!(names.iter().any(|name| name == "dolt status"), "{names:?}");
    // The reviewed names and texts still fit, so these are known to be harmless.
    let reads = of_packs.iter().filter(|c| c.risk == CliRisk::Read).count();
    assert_eq!(reads, 5, "{of_packs:#?}");

    let cli = Cli::default();
    for (command, flags) in [
        ("dolt status", vec![]),
        (
            "rig list",
            vec![CliFlagValue {
                name: "json".into(),
                values: vec![],
            }],
        ),
    ] {
        let request = CliRequest {
            program: CliProgram::Gc,
            command: command.split(' ').map(str::to_owned).collect(),
            args: vec![],
            flags,
            project_path: None,
            city_path: Some(city.clone()),
            context: None,
            rig: None,
            terminal: false,
        };
        let preview = cli.preview(&programs, &request).await.unwrap();
        assert_eq!(preview.risk, CliRisk::Read, "{preview:?}");
        assert_eq!(preview.host.is_some(), city.starts_with("ssh://"));
        let done = cli.run(&programs, &request, &preview.token).await.unwrap();
        assert_eq!(
            (done.end, done.exit_code),
            (CliEnd::Finished, Some(0)),
            "{done:?}"
        );
        assert!(!done.output.trim().is_empty());
    }
    let wrong = CliRequest {
        program: CliProgram::Gc,
        command: vec!["dolt".into(), "nothing".into()],
        args: vec![],
        flags: vec![],
        project_path: None,
        city_path: Some(city),
        context: None,
        rig: None,
        terminal: false,
    };
    assert!(error(cli.preview(&programs, &wrong).await).contains("does not know"));
}

#[tokio::test]
async fn a_view_only_project_can_be_read_but_not_changed() {
    let setup = Setup::new();
    let cli = Cli::default();
    let mut programs = setup.programs();
    programs.may_write = Err(crate::permissions::VIEW_ONLY_ERROR.into());

    let read = setup.request(CliProgram::Openspec, "show", &["a"]);
    let preview = cli.preview(&programs, &read).await.unwrap();
    assert!(cli.run(&programs, &read, &preview.token).await.is_ok());

    // It can still be looked at and copied.
    let write = setup.request(CliProgram::Openspec, "archive", &["a"]);
    let preview = cli.preview(&programs, &write).await.unwrap();
    assert_ne!(preview.risk, CliRisk::Read);
    for refused in [
        cli.run(&programs, &write, &preview.token).await.map(drop),
        cli.open_terminal(&programs, &write, &preview.token).await,
    ] {
        assert_eq!(error(refused), crate::permissions::VIEW_ONLY_ERROR);
    }

    // About the computer, not about the project.
    let machine = setup.request(CliProgram::Gc, "logout", &[]);
    let preview = cli.preview(&programs, &machine).await.unwrap();
    assert_ne!(preview.risk, CliRisk::Read);
    assert!(cli.run(&programs, &machine, &preview.token).await.is_ok());
}
