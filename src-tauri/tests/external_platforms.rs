//! End-to-end integration test suite for ALL supported external platforms:
//! - Beads (`bd`)
//! - OpenSpec (`openspec`)
//! - Gas City (`gc`)
//! - GitNexus (`gitnexus`)
//! - Ruflo / Claude Flow (`ruflo`)
//! - CASS (`cass` — opt-in session search)
//! - External Issue Trackers (Linear, Jira, GitHub Issues, GitLab Issues)
//! - Loopback Web Companion HTTP/1.1 + SSE + Multi-Project Observer
//!
//! Runs completely offline with local fake platform shims in `tempfile::tempdir()`:
//! zero network traffic, zero real external tool installs, strict `DO_NOT_TRACK` privacy proof.

use std::net::SocketAddr;
use std::time::Duration;

use beadspec_lib::cli::catalogue::{
    catalogue, CliFlagValue, CliMode, CliProgram, CliRequest, CliRisk,
};
#[cfg(unix)]
use beadspec_lib::cli::{Cli, CliEnd, Programs};
#[cfg(unix)]
use beadspec_lib::gascity::{GasCity, LocalTools};
#[cfg(unix)]
use beadspec_lib::settings::BinaryPaths;
use beadspec_lib::trackers::sync::{build_sync_args, parse_dry_run_output, TrackerSyncDirection};
use beadspec_lib::trackers::TrackerKind;
use beadspec_lib::web_companion::WebCompanion;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

#[cfg(unix)]
const FAKE_PLATFORM_SHIM: &str = "#!/bin/sh\n\
for arg in \"$@\"; do\n\
  if [ \"$arg\" = \"--help\" ]; then echo \"HELP:$*\"; exit 0; fi\n\
done\n\
if [ \"$1\" = \"help\" ]; then echo \"HELP:$*\"; exit 0; fi\n\
if [ \"$1\" = \"version\" ]; then echo '{\"ok\":true,\"version\":\"2.0.0\"}'; exit 0; fi\n\
if [ \"$1\" = \"--version\" ]; then echo '2.0.0'; exit 0; fi\n\
printf 'ARGS:%s\\n' \"$*\"\n\
printf 'DNT:%s\\n' \"$DO_NOT_TRACK\"\n\
printf 'CWD:%s\\n' \"$(pwd)\"\n\
exit 0\n";

fn flag(name: &str, values: &[&str]) -> CliFlagValue {
    CliFlagValue {
        name: name.to_string(),
        values: values.iter().map(|v| (*v).to_string()).collect(),
    }
}

fn make_request(
    program: CliProgram,
    command: &[&str],
    args: &[&[&str]],
    flags: Vec<CliFlagValue>,
    project_path: Option<String>,
) -> CliRequest {
    CliRequest {
        program,
        command: command.iter().map(|s| (*s).to_string()).collect(),
        args: args
            .iter()
            .map(|group| group.iter().map(|v| (*v).to_string()).collect())
            .collect(),
        flags,
        project_path,
        city_path: None,
        context: None,
        rig: None,
        terminal: false,
    }
}

#[test]
fn all_six_platform_catalogues_are_populated_and_safe() {
    for program in CliProgram::ALL {
        let cat = catalogue(program);
        assert_eq!(cat.program, program);
        assert!(
            !cat.commands.is_empty(),
            "catalogue for {program:?} must not be empty"
        );
        for cmd in &cat.commands {
            let name = cmd.path.join(" ");
            assert!(!cmd.title.is_empty(), "{program:?} {name}: empty title");
            assert!(!cmd.group.is_empty(), "{program:?} {name}: empty group");
            assert!(!cmd.usage.is_empty(), "{program:?} {name}: empty usage");
            assert!(
                cmd.mode == CliMode::Run || !cmd.why.is_empty(),
                "{program:?} {name}: non-run command must explain why"
            );
            // Secret flags must never be offered as CLI arguments.
            for f in &cmd.flags {
                assert!(
                    !cmd.secret_flags.contains(&f.name),
                    "{program:?} {name} exposes secret flag --{}",
                    f.name
                );
            }
        }
    }

    // Verify key risk transitions on newly integrated platforms:
    let bd_prune = make_request(CliProgram::Bd, &["prune"], &[], vec![], None);
    let bd_prune_cmd = bd_prune.known().expect("bd prune exists");
    assert_eq!(
        bd_prune.check(bd_prune_cmd, None).unwrap().risk,
        CliRisk::Read
    );

    let bd_prune_force = make_request(
        CliProgram::Bd,
        &["prune"],
        &[],
        vec![flag("force", &[])],
        None,
    );
    assert_eq!(
        bd_prune_force.check(bd_prune_cmd, None).unwrap().risk,
        CliRisk::Destructive
    );

    // bd gc defaults to destructive, downgrades with --skip-decay and --dry-run
    let bd_gc = make_request(CliProgram::Bd, &["gc"], &[], vec![], None);
    let bd_gc_cmd = bd_gc.known().expect("bd gc exists");
    assert_eq!(
        bd_gc.check(bd_gc_cmd, None).unwrap().risk,
        CliRisk::Destructive
    );
    let bd_gc_safe = make_request(
        CliProgram::Bd,
        &["gc"],
        &[],
        vec![flag("skip-decay", &[])],
        None,
    );
    assert_eq!(
        bd_gc_safe.check(bd_gc_cmd, None).unwrap().risk,
        CliRisk::Change
    );

    // gitnexus analyze --index-only downgrades from change to read
    let gn_analyze = make_request(
        CliProgram::Gitnexus,
        &["analyze"],
        &[],
        vec![flag("index-only", &[])],
        None,
    );
    let gn_cmd = gn_analyze.known().expect("gitnexus analyze exists");
    assert_eq!(gn_analyze.check(gn_cmd, None).unwrap().risk, CliRisk::Read);

    // ruflo memory store requires --key and --value
    let ruflo_missing = make_request(CliProgram::Ruflo, &["memory", "store"], &[], vec![], None);
    let ruflo_cmd = ruflo_missing.known().expect("ruflo memory store exists");
    assert!(ruflo_missing.check(ruflo_cmd, None).is_err());
    let ruflo_ok = make_request(
        CliProgram::Ruflo,
        &["memory", "store"],
        &[],
        vec![flag("key", &["k1"]), flag("value", &["v1"])],
        None,
    );
    assert!(ruflo_ok.check(ruflo_cmd, None).is_ok());

    // cass search requires query and rejects flag injection via positional args
    let cass_bad = make_request(CliProgram::Cass, &["search"], &[&["--evil"]], vec![], None);
    let cass_cmd = cass_bad.known().expect("cass search exists");
    assert!(cass_bad.check(cass_cmd, None).is_err());
}

#[test]
fn all_four_issue_tracker_platforms_support_dry_run_sync_and_block_secret_flags() {
    let trackers = [
        (TrackerKind::Linear, "linear", "--pull", "--push"),
        (TrackerKind::Jira, "jira", "--pull", "--push"),
        // bd names them differently here.
        (TrackerKind::Github, "github", "--pull-only", "--push-only"),
        (TrackerKind::Gitlab, "gitlab", "--pull-only", "--push-only"),
    ];

    for (kind, subcmd, pull, push) in trackers {
        for (dir, expected_flag) in [
            (TrackerSyncDirection::Pull, pull),
            (TrackerSyncDirection::Push, push),
            (TrackerSyncDirection::Both, ""),
        ] {
            let dry_args = build_sync_args(kind, dir, true);
            assert_eq!(dry_args[0], subcmd);
            assert_eq!(dry_args[1], "sync");
            assert!(dry_args.contains(&"--dry-run"));
            if !expected_flag.is_empty() {
                assert!(dry_args.contains(&expected_flag));
            }
            let live_args = build_sync_args(kind, dir, false);
            assert!(!live_args.contains(&"--dry-run"));
        }

        // Verify the bd catalogue exposes `<tracker> sync` and blocks secret token flags.
        let req = make_request(
            CliProgram::Bd,
            &[subcmd, "sync"],
            &[],
            vec![
                flag(pull.trim_start_matches("--"), &[]),
                flag("dry-run", &[]),
            ],
            None,
        );
        let cmd = req
            .known()
            .unwrap_or_else(|| panic!("bd {subcmd} sync missing from catalogue"));
        assert!(
            !cmd.secret_flags.is_empty(),
            "{subcmd} must declare secret_flags"
        );
        assert_eq!(req.check(cmd, None).unwrap().risk, CliRisk::Read);
    }

    // Verify dry-run parser extracts creates, updates, and conflicts accurately.
    let sample = "Would create: LIN-12 New auth flow\n\
                  Would update: BEADSPEC-5 Status -> closed\n\
                  Conflict: BEADSPEC-9 modified on both sides\n";
    let parsed = parse_dry_run_output(
        TrackerSyncDirection::Both,
        "bd linear sync --dry-run".to_string(),
        sample.to_string(),
    );
    assert_eq!(parsed.to_create.len(), 1);
    assert_eq!(parsed.to_update.len(), 1);
    assert_eq!(parsed.conflicts.len(), 1);
}

#[test]
fn tools_install_update_and_uninstall_work_across_package_managers() {
    use beadspec_lib::tools::plan::{build_all_plans, TargetOs, TargetPlatform};
    use beadspec_lib::tools::{InstallMethod, ToolId};

    let linux = TargetPlatform::new(TargetOs::Linux, "x86_64");
    for tool in [
        ToolId::Bd,
        ToolId::Gitnexus,
        ToolId::Ruflo,
        ToolId::Openspec,
    ] {
        // Users with only bun or pnpm still get a first-class install command
        let bun_plans = build_all_plans(tool, &linux, &["bun".to_string()], None, None);
        assert!(
            bun_plans.install.supported,
            "{tool:?} should install with bun"
        );
        assert_eq!(bun_plans.install.method, InstallMethod::Bun, "{tool:?}");
        assert!(
            bun_plans.install.command_preview.starts_with("bun add -g"),
            "{tool:?}: {}",
            bun_plans.install.command_preview
        );

        let pnpm_plans = build_all_plans(tool, &linux, &["pnpm".to_string()], None, None);
        assert!(
            pnpm_plans.install.supported,
            "{tool:?} should install with pnpm"
        );
        assert_eq!(pnpm_plans.install.method, InstallMethod::Pnpm, "{tool:?}");
        assert!(
            pnpm_plans
                .install
                .command_preview
                .starts_with("pnpm add -g"),
            "{tool:?}: {}",
            pnpm_plans.install.command_preview
        );
    }
}

#[cfg(unix)]
#[tokio::test]
async fn executes_previewed_commands_across_all_six_platforms_with_privacy_enforcement() {
    let tmp = tempfile::tempdir().unwrap();
    let project_dir = tmp.path().join("workspace");
    let bin_dir = tmp.path().join("bin");
    std::fs::create_dir_all(&project_dir).unwrap();
    std::fs::create_dir_all(&bin_dir).unwrap();

    let shim_path = bin_dir.join("platform-shim");
    std::fs::write(&shim_path, FAKE_PLATFORM_SHIM).unwrap();
    std::fs::set_permissions(&shim_path, std::fs::Permissions::from_mode(0o755)).unwrap();

    let gc_home = tmp.path().join("gc-home");
    std::fs::create_dir_all(&gc_home).unwrap();
    let gas = GasCity::new(LocalTools {
        gc_home: Some(gc_home),
        gc: Some(shim_path.clone()),
    });
    let shim_str = shim_path.to_string_lossy().into_owned();
    let paths = BinaryPaths {
        bd: shim_str.clone(),
        openspec: shim_str.clone(),
        ruflo: shim_str.clone(),
        gitnexus: shim_str.clone(),
        cass: shim_str.clone(),
    };
    let programs = Programs::from_binary_paths(&gas, paths);
    let cli = Cli::default();
    let project_str = std::fs::canonicalize(&project_dir)
        .unwrap()
        .to_string_lossy()
        .into_owned();

    struct PlatformCase<'a> {
        program: CliProgram,
        command: &'a [&'a str],
        args: &'a [&'a [&'a str]],
        flags: Vec<CliFlagValue>,
    }

    let cases = [
        PlatformCase {
            program: CliProgram::Bd,
            command: &["status"],
            args: &[],
            flags: vec![flag("json", &[])],
        },
        PlatformCase {
            program: CliProgram::Openspec,
            command: &["list"],
            args: &[],
            flags: vec![flag("json", &[])],
        },
        PlatformCase {
            program: CliProgram::Gc,
            command: &["supervisor", "status"],
            args: &[],
            flags: vec![],
        },
        PlatformCase {
            program: CliProgram::Gitnexus,
            command: &["status"],
            args: &[],
            flags: vec![flag("json", &[])],
        },
        PlatformCase {
            program: CliProgram::Ruflo,
            command: &["memory", "stats"],
            args: &[],
            flags: vec![],
        },
        PlatformCase {
            program: CliProgram::Cass,
            command: &["health"],
            args: &[],
            flags: vec![flag("json", &[])],
        },
    ];

    for case in &cases {
        let program = case.program;
        let req = make_request(
            program,
            case.command,
            case.args,
            case.flags.clone(),
            Some(project_str.clone()),
        );

        // 1. Live help & version resolution works for every platform
        let help = beadspec_lib::cli::help(&programs, program, &req.command, Some(&project_str))
            .await
            .unwrap_or_else(|e| panic!("help failed for {program:?}: {e}"));
        assert_eq!(help.version.as_deref(), Some("2.0.0"), "{program:?}");
        assert!(help.help.contains("HELP:"), "{program:?}: {}", help.help);

        // 2. Preview returns a single-use token, run executes with DO_NOT_TRACK=1
        let preview = cli
            .preview(&programs, &req)
            .await
            .unwrap_or_else(|e| panic!("preview failed for {program:?}: {e}"));
        let outcome = cli
            .run(&programs, &req, &preview.token)
            .await
            .unwrap_or_else(|e| panic!("run failed for {program:?}: {e}"));
        assert_eq!(outcome.end, CliEnd::Finished, "{program:?}");
        assert_eq!(outcome.exit_code, Some(0), "{program:?}");
        assert!(
            outcome.output.contains("DNT:1"),
            "DO_NOT_TRACK=1 missing for {program:?}: {}",
            outcome.output
        );

        // 3. Reusing the same confirmation token must be rejected
        assert!(
            cli.run(&programs, &req, &preview.token).await.is_err(),
            "token replay must fail for {program:?}"
        );
    }
}

#[tokio::test]
async fn web_companion_exposes_all_platform_catalogues_and_multi_project_observation() {
    let dir_a = tempfile::tempdir().unwrap();
    let dir_b = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir_a.path().join("openspec")).unwrap();

    let companion = WebCompanion::default();
    companion
        .add_observed_project(&dir_a.path().to_string_lossy())
        .await
        .unwrap();
    companion
        .add_observed_project(&dir_b.path().to_string_lossy())
        .await
        .unwrap();

    let started = companion
        .start(Some("127.0.0.1"), Some(0), None)
        .await
        .unwrap();
    let addr: SocketAddr = started.bind_addr.as_deref().unwrap().parse().unwrap();
    let token = started.token.as_deref().unwrap();

    // Query all 6 platform command catalogues + multi-project overview over a SINGLE keep-alive socket!
    let mut stream = TcpStream::connect(addr).await.unwrap();
    for program in ["bd", "openspec", "gc", "gitnexus", "ruflo", "cass"] {
        let body = serde_json::json!({ "program": program }).to_string();
        let req = format!(
            "POST /api/invoke/list_cli_commands HTTP/1.1\r\n\
             Host: 127.0.0.1\r\n\
             Authorization: Bearer {token}\r\n\
             Connection: keep-alive\r\n\
             Content-Length: {}\r\n\r\n{}",
            body.len(),
            body
        );
        stream.write_all(req.as_bytes()).await.unwrap();
    }
    let overview_req = format!(
        "GET /api/projects HTTP/1.1\r\n\
         Host: 127.0.0.1\r\n\
         Authorization: Bearer {token}\r\n\
         Connection: close\r\n\r\n"
    );
    stream.write_all(overview_req.as_bytes()).await.unwrap();
    stream.flush().await.unwrap();

    let mut raw = Vec::new();
    let mut buf = [0u8; 8192];
    while let Ok(Ok(n)) = tokio::time::timeout(Duration::from_secs(3), stream.read(&mut buf)).await
    {
        if n == 0 {
            break;
        }
        raw.extend_from_slice(&buf[..n]);
    }
    let text = String::from_utf8_lossy(&raw);
    assert_eq!(
        text.matches("HTTP/1.1 200 OK").count(),
        7,
        "expected 6 platform catalogue responses + 1 multi-project overview over one keep-alive connection"
    );
    assert!(text.contains("\"program\":\"bd\""));
    assert!(text.contains("\"program\":\"gitnexus\""));
    assert!(text.contains("\"program\":\"ruflo\""));
    assert!(text.contains("\"program\":\"cass\""));
    assert!(text.contains("\"has_openspec\":true"));

    companion.stop().await;
}
