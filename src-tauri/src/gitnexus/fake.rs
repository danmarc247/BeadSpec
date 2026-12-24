//! Tests of every GitNexus call against a script that logs its arguments.
use std::path::Path;

/// Run git in a test repository, independent of the user's configuration.
pub(super) fn git(dir: &Path, args: &[&str]) -> String {
    let output = std::process::Command::new("git")
        .args(["-c", "user.name=Test", "-c", "user.email=test@example.com"])
        .args(["-c", "commit.gpgsign=false", "-c", "core.hooksPath="])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

/// A git repository with a recorded index and a fake CLI.
#[cfg(unix)]
pub(super) struct FakeProject {
    _dir: tempfile::TempDir,
    pub root: std::path::PathBuf,
}

#[cfg(unix)]
impl FakeProject {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        git(&root, &["commit", "-q", "--allow-empty", "-m", "first"]);
        std::fs::create_dir(root.join(".fake")).unwrap();
        Self { _dir: dir, root }
    }

    pub fn indexed() -> Self {
        let project = Self::new();
        project.write_index(&git(&project.root, &["rev-parse", "HEAD"]));
        project
    }

    /// Recorded metadata, moved to `commit`.
    pub fn write_index(&self, commit: &str) {
        let recorded = include_str!("../../tests/fixtures/gitnexus/meta.json");
        let mut meta: serde_json::Value = serde_json::from_str(recorded).unwrap();
        meta["lastCommit"] = commit.into();
        let dir = self.root.join(".gitnexus");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("gitnexus.json"), meta.to_string()).unwrap();
        std::fs::write(dir.join("lbug"), "").unwrap();
    }

    pub fn path(&self) -> &str {
        self.root.to_str().unwrap()
    }

    pub fn binary() -> &'static str {
        concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/gitnexus/fake-gitnexus.sh"
        )
    }

    pub fn answer(&self, name: &str, content: &str) {
        std::fs::write(self.root.join(".fake").join(name), content).unwrap();
    }

    /// Queue rows as the answer to a cypher query.
    pub fn answer_rows(&self, name: &str, rows: &[serde_json::Value]) {
        let cells: String = rows.iter().map(|row| format!("\n| {row} |")).collect();
        let table = format!("| row |\n| --- |{cells}");
        let answer = serde_json::json!({"markdown": table, "row_count": rows.len()});
        self.answer(name, &answer.to_string());
    }

    /// The arguments of every call so far.
    pub fn calls(&self) -> Vec<Vec<String>> {
        let log = std::fs::read_to_string(self.root.join(".fake/args")).unwrap_or_default();
        log.split("--end--\n")
            .filter(|call| !call.is_empty())
            .map(|call| call.lines().map(ToOwned::to_owned).collect())
            .collect()
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::gitnexus::analyze::AnalyzeRun;
    use crate::gitnexus::impact::{GitnexusImpact, GitnexusRisk};
    use crate::gitnexus::index::{status, GitnexusState};
    use crate::gitnexus::session::Gitnexus;
    use crate::gitnexus::GitnexusErrorKind;
    use serde_json::json;

    macro_rules! fixture {
        ($name:literal) => {
            include_str!(concat!("../../tests/fixtures/gitnexus/", $name))
        };
    }

    async fn open(project: &FakeProject) -> Gitnexus {
        Gitnexus::open(project.path(), FakeProject::binary())
            .await
            .unwrap()
    }

    async fn state(project: &FakeProject) -> crate::gitnexus::index::GitnexusStatus {
        status(project.path(), FakeProject::binary()).await.unwrap()
    }

    #[tokio::test]
    async fn status_compares_the_index_with_the_checked_out_commit() {
        let project = FakeProject::new();
        assert_eq!(state(&project).await.state, GitnexusState::NotIndexed);

        let indexed = git(&project.root, &["rev-parse", "HEAD"]);
        project.write_index(&indexed);
        let fresh = state(&project).await;
        assert_eq!(fresh.state, GitnexusState::Fresh);
        assert_eq!(fresh.repo_root.as_deref(), Some(project.path()));
        assert_eq!((fresh.symbols, fresh.flows), (Some(8636), Some(422)));
        assert!(!fresh.worktree);

        git(&project.root, &["commit", "-q", "--allow-empty", "-m", "2"]);
        git(&project.root, &["commit", "-q", "--allow-empty", "-m", "3"]);
        let stale = state(&project).await;
        assert_eq!(stale.state, GitnexusState::Stale);
        assert_eq!(stale.commits_behind, Some(2));

        // Rewritten history, and a value that must not become a git option.
        for commit in ["6c3d51cd44cd198f4fca73706e2ae6c85f7b6afb", "--output=x"] {
            project.write_index(commit);
            let unrelated = state(&project).await;
            assert_eq!(unrelated.state, GitnexusState::Stale);
            assert_eq!(unrelated.commits_behind, None);
        }
        assert!(project.calls().is_empty(), "the status starts no process");
    }

    #[tokio::test]
    async fn a_worktree_and_a_plain_folder_are_told_apart() {
        let project = FakeProject::indexed();
        let worktree = project.root.join("linked");
        git(
            &project.root,
            &["worktree", "add", "-q", worktree.to_str().unwrap()],
        );
        let linked = status(worktree.to_str().unwrap(), FakeProject::binary())
            .await
            .unwrap();
        assert_eq!(linked.state, GitnexusState::NotIndexed);
        assert!(linked.worktree);

        let folder = tempfile::tempdir().unwrap();
        let plain = status(folder.path().to_str().unwrap(), FakeProject::binary())
            .await
            .unwrap();
        assert_eq!(plain.state, GitnexusState::NotARepository);
    }

    #[tokio::test]
    async fn a_broken_index_is_found_by_reading_it_once() {
        let project = FakeProject::indexed();
        project.answer("cypher.1.err", fixture!("stderr-shadow-pages-broken.txt"));
        project.answer("cypher.1.code", "1");
        std::fs::write(project.root.join(".gitnexus/lbug.shadow"), "").unwrap();
        assert_eq!(state(&project).await.state, GitnexusState::Unreadable);
        assert_eq!(state(&project).await.state, GitnexusState::Unreadable);
        assert_eq!(project.calls().len(), 1);
    }

    #[tokio::test]
    async fn flows_are_read_from_the_repository_root_with_real_clusters() {
        let project = FakeProject::indexed();
        project.answer("cypher.1.out", fixture!("rows-flows.json"));
        project.answer("cypher.2.out", fixture!("rows-flow-steps.json"));
        let subfolder = project.root.join("src/deep");
        std::fs::create_dir_all(&subfolder).unwrap();
        let gitnexus = Gitnexus::open(subfolder.to_str().unwrap(), FakeProject::binary())
            .await
            .unwrap();

        let flows = gitnexus.processes().await.unwrap();
        assert_eq!(flows.len(), 422);
        assert_eq!(flows[0].id, "proc_0_get_task");
        assert_eq!(flows[0].name, "Get_task → Parse_json");
        assert_eq!(flows[0].cluster.as_deref(), Some("Commands"));
        assert!(flows[0].crosses_clusters);

        let detail = gitnexus.process("proc_0_get_task").await.unwrap();
        assert_eq!(detail.name, "Get_task → Parse_json");
        let steps: Vec<u32> = detail.steps.iter().map(|step| step.step).collect();
        assert_eq!(steps, (1..=10).collect::<Vec<_>>());
        assert_eq!(detail.steps[0].symbol, "get_task");
        assert_eq!(detail.steps[0].start_line, Some(227), "lines are 1-based");

        gitnexus.processes().await.unwrap();
        let calls = project.calls();
        assert_eq!(calls.len(), 2, "the second list came from the cache");
        assert_eq!(calls[0][..4], ["cypher", "-r", project.path(), "--"]);
        assert_eq!(calls[0].len(), 5);
        assert!(calls[1][4].contains("p.id = 'proc_0_get_task'"));
        let notifier = project.root.join(".fake/no-update-notifier");
        assert_eq!(std::fs::read_to_string(notifier).unwrap(), "1\n");
    }

    #[tokio::test]
    async fn flows_are_paged_and_a_start_in_two_clusters_counts_once() {
        let project = FakeProject::indexed();
        let row = |id: usize, cluster: &str| {
            json!({"id": format!("proc_{id}"), "label": "A → B", "processType": "intra_community",
                   "stepCount": 3, "cluster": cluster, "entryFile": "a.rs"})
        };
        let mut first: Vec<_> = (0..4999).map(|id| row(id, "Api")).collect();
        first.push(row(4998, "Db"));
        project.answer_rows("cypher.1.out", &first);
        project.answer_rows("cypher.2.out", &[row(5000, "Api")]);
        let flows = open(&project).await.processes().await.unwrap();
        assert_eq!(flows.len(), 5000);
        let calls = project.calls();
        assert!(calls[0][4].contains("SKIP 0 LIMIT 5000"));
        assert!(calls[1][4].contains("SKIP 5000 LIMIT 5000"));
    }

    #[tokio::test]
    async fn a_flow_that_left_the_index_is_not_found() {
        let project = FakeProject::indexed();
        project.answer("cypher.out", fixture!("cypher-empty.json"));
        let error = open(&project).await.process("proc_9").await.unwrap_err();
        assert_eq!(error.kind, GitnexusErrorKind::NotFound);
    }

    #[tokio::test]
    async fn impact_reads_both_directions_of_the_same_symbol() {
        let project = FakeProject::indexed();
        project.answer("impact.1.out", fixture!("impact-upstream.json"));
        project.answer("impact.2.out", fixture!("impact-downstream.json"));
        let impact = open(&project).await.impact("-parse_json", None).await;
        let GitnexusImpact::Found {
            symbol,
            upstream,
            downstream,
        } = impact.unwrap()
        else {
            panic!("expected a report");
        };
        assert_eq!(symbol.name, "parse_json");
        assert_eq!(symbol.kind, "Function");
        assert_eq!(
            (upstream.total, upstream.risk),
            (45, GitnexusRisk::Critical)
        );
        let totals: Vec<_> = upstream.depths.iter().map(|d| (d.depth, d.total)).collect();
        assert_eq!(totals, [(1, 8), (2, 15), (3, 22)]);
        assert_eq!(upstream.depths[0].symbols[0].name, "config_value");
        assert_eq!(upstream.flows[0].entry, "get_task");
        assert_eq!(upstream.flows[0].flow_count, 6);
        assert_eq!(upstream.areas[0].name, "Bd");
        assert!(upstream.areas[0].direct);
        assert_eq!(downstream.total, 19);

        let id = "Function:src-tauri/src/bd/api.rs:parse_json";
        let args = |direction, target: [&'static str; 2]| {
            let start = ["impact", "-r", project.path(), "-d", direction, "-l", "100"];
            [&start[..], &target].concat()
        };
        assert_eq!(
            project.calls(),
            [
                args("upstream", ["--", "-parse_json"]),
                args("downstream", ["-u", id])
            ]
        );
    }

    #[tokio::test]
    async fn impact_of_an_unresolved_symbol_keeps_the_warning() {
        let project = FakeProject::indexed();
        project.answer("impact.out", fixture!("impact-unknown-risk.json"));
        let gitnexus = open(&project).await;
        let impact = gitnexus.impact("get_gitnexus_status", None).await;
        let GitnexusImpact::Found { upstream, .. } = impact.unwrap() else {
            panic!("expected a report");
        };
        assert_eq!((upstream.total, upstream.risk), (0, GitnexusRisk::Unknown));
        assert!(upstream
            .risk_note
            .unwrap()
            .starts_with("No callers resolved. Absence of edges is not evidence"));
    }

    #[tokio::test]
    async fn an_ambiguous_name_returns_candidates_and_a_choice_uses_the_id() {
        let project = FakeProject::indexed();
        project.answer("impact.1.out", fixture!("impact-ambiguous.json"));
        project.answer("impact.out", fixture!("impact-large-over-64k.json"));
        let gitnexus = open(&project).await;
        let impact = gitnexus.impact("new", None).await.unwrap();
        let GitnexusImpact::Ambiguous { total, candidates } = impact else {
            panic!("expected candidates");
        };
        assert_eq!((total, candidates.len()), (9, 6));
        assert_eq!(candidates[0].line, Some(45));
        assert_eq!(candidates[0].impacted, Some(19));

        let id = candidates[0].symbol.id.clone();
        let chosen = gitnexus.impact("new", Some(&id)).await.unwrap();
        let GitnexusImpact::Found { upstream, .. } = chosen else {
            panic!("expected a report");
        };
        assert_eq!(upstream.total, 165);
        assert_eq!(upstream.depths[1].total, 106);
        assert_eq!(upstream.depths[1].symbols.len(), 100);
        assert_eq!(project.calls()[1][7..], ["-u".to_string(), id]);
    }

    #[tokio::test]
    async fn failures_keep_their_kind_and_are_not_cached() {
        let project = FakeProject::indexed();
        project.answer("impact.1.out", fixture!("impact-not-found.json"));
        project.answer("impact.1.code", "1");
        project.answer("impact.out", fixture!("impact-upstream.json"));
        let gitnexus = open(&project).await;
        let error = gitnexus.impact("NoSuchSymbolXYZ", None).await.unwrap_err();
        assert_eq!(error.kind, GitnexusErrorKind::NotFound);
        assert!(gitnexus.impact("NoSuchSymbolXYZ", None).await.is_ok());
    }

    #[tokio::test]
    async fn a_symbol_page_lists_callers_callees_and_flows() {
        let project = FakeProject::indexed();
        project.answer("context.out", fixture!("context-found.json"));
        let id = "Function:src-tauri/src/commands/read.rs:load_task_detail";
        let page = open(&project).await.symbol(id).await.unwrap();
        assert_eq!(page.symbol.name, "load_task_detail");
        assert_eq!((page.start_line, page.end_line), (Some(239), Some(270)));
        assert_eq!(page.callers.len(), 2);
        assert_eq!(page.callees.len(), 5);
        assert_eq!(page.callees[4].kind, "Struct");
        assert!(!page.callers_incomplete);
        assert_eq!(page.flows[0].id, "proc_0_get_task");
        assert_eq!((page.flows[0].step, page.flows[0].step_count), (2, 10));
        assert_eq!(
            project.calls(),
            [["context", "-r", project.path(), "-u", id]]
        );
    }

    /// The UI tests render these files, so they show what the commands return
    /// for recorded CLI output. `UPDATE_FIXTURES=1` writes them again.
    #[tokio::test]
    async fn ui_fixtures_are_what_the_commands_return() {
        let project = FakeProject::indexed();
        project.answer("cypher.1.out", fixture!("rows-flows.json"));
        project.answer("cypher.2.out", fixture!("rows-flow-steps.json"));
        project.answer("cypher.3.out", fixture!("rows-symbols.json"));
        project.answer("context.out", fixture!("context-found.json"));
        project.answer("impact.1.out", fixture!("impact-upstream.json"));
        project.answer("impact.2.out", fixture!("impact-downstream.json"));
        project.answer("impact.3.out", fixture!("impact-ambiguous.json"));
        project.answer("impact.4.out", fixture!("impact-unknown-risk.json"));
        project.answer("impact.5.out", fixture!("impact-downstream.json"));
        let gitnexus = open(&project).await;
        let flows = gitnexus.processes().await.unwrap();
        let names = ["useAppState", "nope", "new"].map(String::from);
        let actual = [
            ("flows", json!(flows[..60])),
            (
                "flow",
                json!(gitnexus.process("proc_0_get_task").await.unwrap()),
            ),
            ("symbol-hits", json!(gitnexus.lookup(&names).await.unwrap())),
            ("symbol", json!(gitnexus.symbol("id").await.unwrap())),
            ("impact", json!(gitnexus.impact("a", None).await.unwrap())),
            (
                "impact-ambiguous",
                json!(gitnexus.impact("b", None).await.unwrap()),
            ),
            (
                "impact-unknown-risk",
                json!(gitnexus.impact("c", None).await.unwrap()),
            ),
        ];
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/gitnexus/ui");
        for (name, value) in actual {
            let file = dir.join(format!("{name}.json"));
            if std::env::var_os("UPDATE_FIXTURES").is_some() {
                let text = serde_json::to_string_pretty(&value).unwrap();
                std::fs::write(&file, text + "\n").unwrap();
            }
            let saved = std::fs::read_to_string(&file).unwrap();
            let saved: serde_json::Value = serde_json::from_str(&saved).unwrap();
            assert_eq!(saved, value, "{name}: run again with UPDATE_FIXTURES=1");
        }
    }

    #[tokio::test]
    async fn many_names_are_looked_up_with_one_process() {
        let project = FakeProject::indexed();
        project.answer("cypher.out", fixture!("rows-symbols.json"));
        let names = ["useAppState", "it's", "new", "nope", "useAppState"];
        let names = names.map(String::from);
        let gitnexus = open(&project).await;
        let hits = gitnexus.lookup(&names).await.unwrap();
        let found: Vec<_> = hits
            .iter()
            .map(|hit| hit.as_ref().map(|hit| (hit.callers, hit.same_name_count)))
            .collect();
        assert_eq!(
            found,
            [Some((33, 1)), None, Some((8, 9)), None, Some((33, 1))]
        );
        let calls = project.calls();
        assert_eq!(calls.len(), 1);
        assert!(calls[0][4].contains("n.name IN ['new','nope','useAppState']"));

        assert_eq!(gitnexus.lookup(&["it's".into()]).await.unwrap(), [None]);
        assert_eq!(project.calls().len(), 1, "nothing to look up, no process");
    }

    #[tokio::test]
    async fn reads_stop_before_starting_a_process_without_an_index() {
        let project = FakeProject::new();
        let error = Gitnexus::open(project.path(), FakeProject::binary()).await;
        assert_eq!(error.err().unwrap().kind, GitnexusErrorKind::NotIndexed);
        assert!(project.calls().is_empty());
    }

    #[tokio::test]
    async fn issues_are_found_through_commits_that_touched_the_flow() {
        let project = FakeProject::indexed();
        project.answer("cypher.out", fixture!("rows-flow-steps.json"));
        let commit = |file: &str, message: &str| {
            let file = project.root.join(file);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, message).unwrap();
            git(&project.root, &["add", file.to_str().unwrap()]);
            git(&project.root, &["commit", "-q", "-m", message]);
        };
        commit("src-tauri/src/bd/api.rs", "Speed up reads (app-1)");
        commit(
            "src-tauri/src/commands/read.rs",
            "Sort tasks\n\nCloses app-1.",
        );
        commit("README.md", "Describe app-2");
        let issues = ["app-1", "app-2"].map(|id| (id.to_string(), format!("Issue {id}")));
        let found = open(&project)
            .await
            .issues_touching("proc_0_get_task", &issues)
            .await
            .unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].id.as_str(), found[0].overlap_count), ("app-1", 2));
    }

    #[tokio::test]
    async fn analyze_never_edits_the_project_and_runs_once_at_a_time() {
        let project = FakeProject::indexed();
        project.answer("cypher.1.out", fixture!("cypher-empty.json"));
        project.answer("cypher.out", fixture!("rows-flows.json"));
        project.answer("analyze.wait", "");
        let claim = |rebuild| AnalyzeRun::claim(project.path(), FakeProject::binary(), rebuild);
        let gitnexus = open(&project).await;
        assert!(gitnexus.processes().await.unwrap().is_empty());

        let run = tokio::spawn(claim(false).await.unwrap().execute());
        assert_eq!(
            claim(false).await.unwrap_err().kind,
            GitnexusErrorKind::Busy
        );
        let running = state(&project).await;
        assert!(running.analyzing);
        assert!(running
            .analyzing_seconds
            .is_some_and(|seconds| seconds < 60));
        std::fs::remove_file(project.root.join(".fake/analyze.wait")).unwrap();
        run.await.unwrap().unwrap();
        let done = state(&project).await;
        assert!(!done.analyzing);
        assert_eq!(done.analyzing_seconds, None);
        assert_eq!(
            gitnexus.processes().await.unwrap().len(),
            422,
            "the old answer is gone"
        );

        claim(true).await.unwrap().execute().await.unwrap();
        let analyze: Vec<_> = project
            .calls()
            .into_iter()
            .filter(|call| call[0] == "analyze")
            .collect();
        assert_eq!(analyze[0], ["analyze", "--index-only"]);
        assert_eq!(analyze[1], ["analyze", "--index-only", "--force"]);
    }

    #[tokio::test]
    async fn status_counts_the_files_before_the_first_index() {
        let project = FakeProject::new();
        std::fs::write(project.root.join(".gitignore"), ".fake/\nbuild/\n").unwrap();
        std::fs::write(project.root.join("a.ts"), "").unwrap();
        std::fs::create_dir(project.root.join("build")).unwrap();
        std::fs::write(project.root.join("build/out.js"), "").unwrap();
        git(&project.root, &["add", ".gitignore"]);
        // One tracked and one new file; the ignored ones do not count.
        assert_eq!(state(&project).await.files, Some(2));

        project.write_index(&git(&project.root, &["rev-parse", "HEAD"]));
        assert_eq!(state(&project).await.files, None);
    }

    #[tokio::test]
    async fn a_failed_analyze_is_remembered_until_the_next_run() {
        let project = FakeProject::new();
        project.answer("analyze.1.err", "  Disk is full\n");
        project.answer("analyze.1.code", "1");
        let claim = || AnalyzeRun::claim(project.path(), FakeProject::binary(), false);
        assert!(claim().await.unwrap().execute().await.is_err());
        let failed = state(&project).await;
        assert!(!failed.analyzing);
        assert_eq!(failed.analyze_error.unwrap().message, "Disk is full");

        claim().await.unwrap().execute().await.unwrap();
        assert_eq!(state(&project).await.analyze_error, None);
    }

    #[tokio::test]
    async fn a_failed_analyze_is_forgotten_when_a_terminal_builds_the_index() {
        let project = FakeProject::new();
        project.answer("analyze.err", "  Disk is full\n");
        project.answer("analyze.code", "1");
        let run = AnalyzeRun::claim(project.path(), FakeProject::binary(), false).await;
        assert!(run.unwrap().execute().await.is_err());
        assert!(state(&project).await.analyze_error.is_some());

        project.write_index(&git(&project.root, &["rev-parse", "HEAD"]));
        let repaired = state(&project).await;
        assert_eq!(repaired.state, GitnexusState::Fresh);
        assert_eq!(repaired.analyze_error, None);
    }
}
