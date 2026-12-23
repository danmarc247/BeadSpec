//! Checks the recorded shapes against an installed GitNexus:
//!
//! ```sh
//! BEADSPEC_TEST_GITNEXUS=/path/to/gitnexus cargo test --lib real_gitnexus -- --ignored
//! ```
//!
//! It indexes a small generated repository and keeps GitNexus's own files in a
//! temporary home, so the user's registry is not touched.
use super::analyze::AnalyzeRun;
use super::fake::git;
use super::impact::{GitnexusImpact, GitnexusRisk};
use super::index::{status, GitnexusState};
use super::session::Gitnexus;
use super::GitnexusErrorKind;
use std::fmt::Write;
use std::path::Path;

/// Enough callers of one function for more than 64 KiB of impact JSON.
const CALLERS: usize = 120;

fn write_project(root: &Path) {
    std::fs::create_dir_all(root.join("src")).unwrap();
    let mut hub = String::from("export function hub(x: number) { return leaf(x) + 1 }\n");
    hub.push_str("export function leaf(x: number) { return x * 2 }\n");
    hub.push_str("export function lonely(x: number) { return x }\n");
    hub.push_str("export class A { start(x: number) { return leaf(x) } }\n");
    hub.push_str("export class B { start(x: number) { return hub(x) } }\n");
    std::fs::write(root.join("src/hub.ts"), hub).unwrap();
    for file in 0..CALLERS {
        let mut code = String::from("import { hub } from './hub'\n");
        let name = format!("callerWithAReasonablyLongName{file}");
        writeln!(
            code,
            "export function {name}Outer(x: number) {{ return {name}Middle(x) }}"
        )
        .unwrap();
        writeln!(
            code,
            "export function {name}Middle(x: number) {{ return {name}(x) }}"
        )
        .unwrap();
        writeln!(
            code,
            "export function {name}(x: number) {{ return hub(x) }}"
        )
        .unwrap();
        std::fs::write(root.join(format!("src/caller{file}.ts")), code).unwrap();
    }
}

#[tokio::test]
#[ignore = "needs BEADSPEC_TEST_GITNEXUS set to an installed gitnexus"]
async fn real_gitnexus_matches_the_recorded_shapes() {
    let binary = std::env::var("BEADSPEC_TEST_GITNEXUS").expect("path of the gitnexus binary");
    let home = tempfile::tempdir().unwrap();
    std::env::set_var("HOME", home.path());
    std::env::set_var("GITNEXUS_HOME", home.path().join(".gitnexus"));

    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    let project = root.to_str().unwrap();
    git(&root, &["init", "-q", "-b", "main"]);
    write_project(&root);
    git(&root, &["add", "."]);
    git(&root, &["commit", "-q", "-m", "first"]);

    let state = || async { status(project, &binary).await.unwrap() };
    assert_eq!(state().await.state, GitnexusState::NotIndexed);
    let run = AnalyzeRun::claim(project, &binary, false).await.unwrap();
    run.execute().await.unwrap();
    assert_eq!(state().await.state, GitnexusState::Fresh);
    assert_eq!(
        git(&root, &["status", "--porcelain"]),
        "",
        "files untouched"
    );

    let gitnexus = Gitnexus::open(project, &binary).await.unwrap();
    let flows = gitnexus.processes().await.unwrap();
    assert!(!flows.is_empty());
    assert!(flows.iter().any(|flow| flow.cluster.is_some()));
    let flow = gitnexus.process(&flows[0].id).await.unwrap();
    assert_eq!(flow.steps.len() as u32, flows[0].step_count);
    assert_eq!(flow.name, flows[0].name);
    for step in &flow.steps {
        let line = step.start_line.unwrap() as usize;
        let source = std::fs::read_to_string(root.join(&step.file)).unwrap();
        let text = source.lines().nth(line - 1).unwrap();
        assert!(
            text.contains(&step.symbol),
            "line {line} of {}: {text}",
            step.file
        );
    }

    let raw = gitnexus
        .json(&[
            "impact", "-r", project, "-d", "upstream", "-l", "100", "--", "hub",
        ])
        .await
        .unwrap();
    let size = serde_json::to_string_pretty(&raw).unwrap().len();
    assert!(size > 65_536, "only {size} bytes");
    let GitnexusImpact::Found {
        symbol,
        upstream,
        downstream,
    } = gitnexus.impact("hub", None).await.unwrap()
    else {
        panic!("expected a report");
    };
    assert_eq!(
        (symbol.name.as_str(), symbol.file.as_str()),
        ("hub", "src/hub.ts")
    );
    assert!(upstream.depths[0].total as usize >= CALLERS);
    assert_eq!(upstream.depths[0].symbols.len(), 100);
    assert!(downstream.depths[0]
        .symbols
        .iter()
        .any(|s| s.name == "leaf"));

    let GitnexusImpact::Found { upstream, .. } = gitnexus.impact("lonely", None).await.unwrap()
    else {
        panic!("expected a report");
    };
    assert_eq!((upstream.total, upstream.risk), (0, GitnexusRisk::Unknown));
    assert!(upstream.risk_note.is_some());

    let GitnexusImpact::Ambiguous { candidates, total } =
        gitnexus.impact("start", None).await.unwrap()
    else {
        panic!("expected candidates");
    };
    assert_eq!((total, candidates.len()), (2, 2));
    let chosen = &candidates[1].symbol;
    let chosen_report = gitnexus.impact("start", Some(&chosen.id)).await.unwrap();
    assert!(
        matches!(chosen_report, GitnexusImpact::Found { symbol, .. } if symbol.id == chosen.id)
    );

    let page = gitnexus.symbol(&symbol.id).await.unwrap();
    assert_eq!(page.start_line, Some(1));
    assert!(page.callers_incomplete, "the CLI lists at most 30");
    assert!(page.callees.iter().any(|callee| callee.name == "leaf"));

    let names = ["hub", "start", "missing", "it's"].map(String::from);
    let hits = gitnexus.lookup(&names).await.unwrap();
    assert!(hits[0].as_ref().unwrap().callers as usize >= CALLERS);
    assert_eq!(hits[1].as_ref().unwrap().same_name_count, 2);
    assert_eq!((&hits[2], &hits[3]), (&None, &None));

    for name in ["NoSuchSymbol", "--help", "it's \"q\" \\"] {
        let error = gitnexus.impact(name, None).await.unwrap_err();
        assert_eq!(error.kind, GitnexusErrorKind::NotFound, "{name}: {error}");
    }
    let quoted = gitnexus.process("x' OR 1=1 //\\").await.unwrap_err();
    assert_eq!(quoted.kind, GitnexusErrorKind::NotFound, "{quoted}");

    git(&root, &["commit", "-q", "--allow-empty", "-m", "second"]);
    let stale = state().await;
    assert_eq!(
        (stale.state, stale.commits_behind),
        (GitnexusState::Stale, Some(1))
    );
    let rebuild = AnalyzeRun::claim(project, &binary, true).await.unwrap();
    rebuild.execute().await.unwrap();
    assert_eq!(state().await.state, GitnexusState::Fresh);
    assert_eq!(
        git(&root, &["status", "--porcelain"]),
        "",
        "files untouched"
    );

    let other = tempfile::tempdir().unwrap();
    git(other.path(), &["init", "-q"]);
    let missing = Gitnexus::open(other.path().to_str().unwrap(), &binary).await;
    assert_eq!(missing.err().unwrap().kind, GitnexusErrorKind::NotIndexed);
}
