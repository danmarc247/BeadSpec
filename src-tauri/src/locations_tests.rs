use super::*;
use LocationProblemKind as Kind;

fn host() -> SshWorkspace {
    SshWorkspace::parse("ssh://dev@build-box:2222/srv/harbor")
        .unwrap()
        .unwrap()
}

#[test]
fn each_recorded_ssh_message_has_its_own_problem() {
    for (message, kind) in [
        (
            include_str!("../tests/fixtures/ssh/unknown-host-key.txt"),
            Kind::HostKeyUnknown,
        ),
        (
            include_str!("../tests/fixtures/ssh/changed-host-key.txt"),
            Kind::HostKeyChanged,
        ),
        (
            include_str!("../tests/fixtures/ssh/no-login.txt"),
            Kind::NotSignedIn,
        ),
        (
            include_str!("../tests/fixtures/ssh/refused.txt"),
            Kind::HostUnreachable,
        ),
        (
            include_str!("../tests/fixtures/ssh/unknown-name.txt"),
            Kind::HostNotFound,
        ),
        ("IO error: No such file or directory", Kind::SshMissing),
        (
            "ssh timed out. It gave no answer within 25 seconds.",
            Kind::HostUnreachable,
        ),
        ("something new", Kind::Other),
    ] {
        let problem = ssh_problem(&host(), &format!("SSH to dev@build-box failed: {message}"));
        assert_eq!(problem.kind, kind, "{message}");
        assert!(problem.detail.contains(message));
    }
}

/// The user checks the fingerprint in a terminal. BeadSpec+ never accepts a key, and gives no
/// command that would remove a changed one.
#[test]
fn an_unknown_key_leads_to_the_terminal_and_a_changed_one_does_not() {
    let unknown = ssh_problem(&host(), "Host key verification failed.");
    assert_eq!(
        unknown.command.as_deref(),
        Some("ssh -p 2222 dev@build-box")
    );
    let changed = ssh_problem(&host(), "REMOTE HOST IDENTIFICATION HAS CHANGED!");
    assert_eq!(changed.command, None);
    let args = host().command_args(&["true"]).unwrap();
    assert!(args.contains(&"StrictHostKeyChecking=yes".to_owned()));
    assert!(args.contains(&"BatchMode=yes".to_owned()));
}

#[tokio::test]
async fn hostile_addresses_never_reach_a_command() {
    for address in [
        "",
        "   ",
        "ssh://-oProxyCommand=id/srv",
        "ssh://box;id/srv",
        "ssh://box/srv/../etc",
        "ssh://box",
        r"\\wsl.localhost\-d\home",
        "relative/folder",
        "-rf",
        "/a\0b",
    ] {
        let problem = check(address).await.unwrap_err();
        assert_eq!(problem.kind, Kind::Address, "{address:?}");
    }
    assert_eq!(look("ssh://-Fx/").await.unwrap_err().kind, Kind::Address);
}

#[tokio::test]
async fn a_local_folder_is_checked_before_it_is_added() {
    let temp = tempfile::tempdir().unwrap();
    let folder = temp.path().join("harbor office");
    std::fs::create_dir_all(folder.join(".beads")).unwrap();
    std::fs::create_dir(folder.join("openspec")).unwrap();
    std::fs::write(temp.path().join("notes.txt"), "x").unwrap();

    let found = check(folder.to_str().unwrap()).await.unwrap();
    assert_eq!(found.name, "harbor office");
    assert!(found.capabilities.has_beads && found.capabilities.has_openspec);
    assert!(!found.capabilities.has_gas_city);

    let empty = temp.path().join("empty");
    std::fs::create_dir(&empty).unwrap();
    let found = check(empty.to_str().unwrap()).await.unwrap();
    assert!(!found.capabilities.has_beads);

    for (name, kind) in [
        ("missing", Kind::FolderMissing),
        ("notes.txt", Kind::NotAFolder),
    ] {
        let path = temp.path().join(name);
        let problem = check(path.to_str().unwrap()).await.unwrap_err();
        assert_eq!(problem.kind, kind);
    }
}

#[test]
fn a_tilde_means_the_home_folder() {
    let home = || Some(PathBuf::from("/home/dev"));
    assert_eq!(expand_home("~", home()), PathBuf::from("/home/dev"));
    assert_eq!(
        expand_home("~/code/harbor", home()),
        PathBuf::from("/home/dev/code/harbor")
    );
    assert_eq!(expand_home("~other/x", home()), PathBuf::from("~other/x"));
    assert_eq!(expand_home("~/x", None), PathBuf::from("~/x"));
}

#[test]
fn hosts_come_from_the_configuration_without_patterns_or_options() {
    let config = "# Host commented\nHost build-box lab\n  HostName 10.0.0.4\nhost=nas\nHost *\nHost *.example.org !bad\n\
        Host -oProxyCommand=id\nMatch host other\nHost build-box \"quoted\"\n";
    assert_eq!(
        parse_ssh_hosts(config),
        ["build-box", "lab", "nas", "quoted"]
    );
}

#[test]
fn a_greeting_before_the_answer_does_not_matter() {
    let greeting = b"Welcome to build-box\nbeads\n\0beadspec-look\0/home/dev\0/home/dev/code/harbor\0 beads git\0/home/dev/code/..\0 git\0";
    let look = read_look(greeting, |path| {
        host().with_path(path).map(|project| project.to_string())
    })
    .unwrap();
    assert_eq!(look.home.as_deref(), Some("/home/dev"));
    assert_eq!(look.projects.len(), 1);
    assert_eq!(
        look.projects[0].address,
        "ssh://dev@build-box:2222/home/dev/code/harbor"
    );
    assert!(look.projects[0].capabilities.has_git);
    assert!(read_look(b"Welcome\n", |path| Ok(path.into())).is_none());

    let found = read_folder("Welcome\nopenspec\nbeadspec-look:ok\nbeads\n", "/srv").unwrap();
    assert!(found.has_beads && !found.has_openspec);
}

#[test]
fn the_picker_starts_only_in_folders_this_computer_has() {
    assert_eq!(picker_start(None), None);
    assert_eq!(picker_start(Some(" ")), None);
    assert_eq!(picker_start(Some("ssh://box/srv")), None);
    assert_eq!(picker_start(Some("/srv")), Some(PathBuf::from("/srv")));
    let wsl = picker_start(Some("wsl://Ubuntu/home"));
    assert_eq!(wsl.is_some(), cfg!(windows));
}

/// The scripts that run on other computers, run here by a real shell.
#[cfg(unix)]
mod scripts {
    use super::*;

    fn run(script: &str, argument: &str, home: &Path) -> Vec<u8> {
        let output = std::process::Command::new("sh")
            .args(["-c", script, "sh", argument])
            .current_dir("/")
            .env("HOME", home)
            .output()
            .unwrap();
        assert!(output.status.success());
        output.stdout
    }

    #[test]
    fn the_folder_script_tells_the_reasons_apart() {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().join("it's $(id) a folder");
        std::fs::create_dir_all(folder.join(".beads")).unwrap();
        std::fs::write(temp.path().join("file"), "x").unwrap();
        let ask = |path: &Path| {
            let path = path.to_str().unwrap();
            let output = run(&folder_script(), path, temp.path());
            read_folder(&String::from_utf8(output).unwrap(), path)
        };
        assert!(ask(&folder).unwrap().has_beads);
        assert_eq!(
            ask(&temp.path().join("nothing")).unwrap_err().kind,
            Kind::FolderMissing
        );
        assert_eq!(
            ask(&temp.path().join("file")).unwrap_err().kind,
            Kind::NotAFolder
        );
    }

    #[test]
    fn the_look_script_finds_projects_with_any_part() {
        let temp = tempfile::tempdir().unwrap();
        for folder in [
            "code/harbor/.beads",
            "code/a b/openspec",
            "dev/plain",
            "projects/lib/.git",
        ] {
            std::fs::create_dir_all(temp.path().join(folder)).unwrap();
        }
        // On a Mac, this is the folder `projects` already.
        let twice = temp.path().join("Projects");
        if !twice.exists() {
            std::os::unix::fs::symlink(temp.path().join("projects"), twice).unwrap();
        }
        let output = run(&look_script(), "", temp.path());
        let look = read_look(&output, |path| Ok(path.to_owned())).unwrap();
        assert_eq!(look.home.as_deref(), temp.path().to_str());
        let mut names: Vec<_> = look.projects.iter().map(|p| p.name.as_str()).collect();
        names.sort_unstable();
        assert_eq!(names, ["a b", "harbor", "lib"]);
    }
}
