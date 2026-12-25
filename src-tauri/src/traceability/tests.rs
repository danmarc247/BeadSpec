//! Tests against real git repositories and a script that stands in for `gh`.
use super::*;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

struct Repo {
    dir: tempfile::TempDir,
    clock: std::cell::Cell<u32>,
}

impl Repo {
    fn new() -> Self {
        let repo = Self {
            dir: tempfile::tempdir().unwrap(),
            clock: std::cell::Cell::new(0),
        };
        std::fs::create_dir(repo.root()).unwrap();
        repo.git(&["init", "-q", "-b", "main"]);
        repo
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("work")
    }

    /// Run git independent of the user's configuration, one minute after the last call.
    fn git(&self, args: &[&str]) -> String {
        self.clock.set(self.clock.get() + 60);
        let date = format!("{} +0000", 1_700_000_000 + self.clock.get());
        let output = std::process::Command::new("git")
            .args(args)
            .current_dir(self.root())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.com")
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.com")
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .output()
            .unwrap();
        let error = String::from_utf8_lossy(&output.stderr);
        assert!(output.status.success(), "git {args:?}: {error}");
        String::from_utf8(output.stdout).unwrap().trim().to_owned()
    }

    fn write(&self, path: &str, content: impl AsRef<[u8]>) {
        let path = self.root().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    fn commit(&self, message: &str) -> String {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "--allow-empty", "-m", message]);
        self.git(&["rev-parse", "HEAD"])
    }

    /// A program in the test folder that notes that it ran.
    fn spy(&self, name: &str) -> String {
        let marker = self.dir.path().join("ran");
        self.script(name, &format!("echo {name} >> '{}'", marker.display()))
    }

    fn script(&self, name: &str, body: &str) -> String {
        let path = self.dir.path().join(name);
        crate::test_programs::write_program(&path, format!("#!/bin/sh\n{body}\n"));
        path.to_str().unwrap().to_owned()
    }

    fn ran(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.path().join("ran")).ok()
    }

    fn workspace(&self) -> Workspace {
        Workspace::open(self.root().to_str().unwrap()).unwrap()
    }

    async fn linked(&self, target: &Target) -> LinkedCommits {
        linked_commits(&self.workspace(), target, 0, 100)
            .await
            .unwrap()
    }

    async fn patch(&self, hash: &str, path: &str) -> FilePatch {
        commit_file_patch(&self.workspace(), hash, path, None)
            .await
            .unwrap()
    }
}

fn issue(id: &str) -> Target {
    Target {
        issue_ids: vec![id.into()],
        ..Target::default()
    }
}

fn subjects(linked: &LinkedCommits) -> Vec<&str> {
    linked.commits.iter().map(|c| c.subject.as_str()).collect()
}

fn texts(patch: &FilePatch) -> Vec<(LineKind, &str)> {
    let lines = patch.hunks.iter().flat_map(|hunk| &hunk.lines);
    lines.map(|line| (line.kind, line.text.as_str())).collect()
}

#[tokio::test]
async fn an_issue_gets_only_the_commits_that_name_it_exactly() {
    let repo = Repo::new();
    repo.commit("Add table (x.1)");
    repo.commit("Unrelated x.10 work");
    repo.commit("Child x.1.2");
    repo.commit("Fix range\n\nTouching ranges are fine.\n\nRefs: x.1");
    repo.git(&["checkout", "-q", "-b", "side"]);
    repo.commit("x.1: on another branch");
    repo.git(&["checkout", "-q", "main"]);

    let linked = repo.linked(&issue("x.1")).await;
    let expected = ["x.1: on another branch", "Fix range", "Add table (x.1)"];
    assert_eq!(subjects(&linked), expected);
    assert_eq!((linked.total, linked.capped), (3, false));
    assert_eq!(
        linked.commits[1].body,
        "Touching ranges are fine.\n\nRefs: x.1"
    );
    assert_eq!(linked.commits[1].author, "Test");
    let reason = LinkReason::IssueId {
        id: "x.1".into(),
        place: MentionPlace::Message,
    };
    assert_eq!(linked.commits[0].reasons, [reason]);

    let page = linked_commits(&repo.workspace(), &issue("x.1"), 1, 1).await;
    let page = page.unwrap();
    assert_eq!((subjects(&page), page.total), (vec!["Fix range"], 3));
}

#[tokio::test]
async fn hashes_from_a_text_find_the_commits_among_them() {
    let repo = Repo::new();
    let first = repo.commit("First\n\nWith a reason.");
    let second = repo.commit("Second");
    let hashes = [
        "deadbeef".to_owned(),
        second[..7].to_owned(),
        "d".repeat(40),
        "--all".to_owned(),
        first.clone(),
        "HEAD".to_owned(),
    ];
    let found = find_commits(&repo.workspace(), &hashes).await.unwrap();
    let found: Vec<_> = found
        .iter()
        .map(|commit| (&commit.hash, commit.subject.as_str(), commit.body.as_str()))
        .collect();
    assert_eq!(
        found,
        [(&second, "Second", ""), (&first, "First", "With a reason.")]
    );
    let none = find_commits(&repo.workspace(), &["deadbeef".to_owned()]).await;
    assert!(none.unwrap().is_empty());
}

#[tokio::test]
async fn stashes_are_not_history() {
    let repo = Repo::new();
    repo.write("a", "1");
    repo.commit("Start");
    repo.write("a", "2");
    repo.git(&["stash", "push", "-q", "-m", "x.1 half done"]);
    assert_eq!(repo.linked(&issue("x.1")).await.total, 0);
}

#[tokio::test]
async fn a_branch_label_links_what_is_not_on_the_default_branch() {
    let repo = Repo::new();
    repo.commit("Start");
    repo.git(&["checkout", "-q", "-b", "feat/a"]);
    repo.commit("Work");
    repo.git(&["checkout", "-q", "main"]);
    let labelled = |branch: &str| Target {
        branches: vec![branch.into()],
        ..issue("x.1")
    };
    let linked = repo.linked(&labelled("feat/a")).await;
    assert_eq!(subjects(&linked), ["Work"]);
    let branch = || "feat/a".to_owned();
    assert_eq!(
        linked.commits[0].reasons,
        [LinkReason::Branch { branch: branch() }]
    );
    // Every issue here has a label for the branch it was created on.
    for other in ["main", "feat", "gone", "--all", "feat/*"] {
        assert_eq!(repo.linked(&labelled(other)).await.total, 0, "{other}");
    }

    repo.git(&["merge", "-q", "--no-ff", "feat/a"]);
    let merged = repo.linked(&labelled("feat/a")).await;
    assert_eq!(subjects(&merged), ["Merge branch 'feat/a'"]);
    assert!(merged.commits[0].is_merge);
    assert_eq!(
        merged.commits[0].reasons,
        [LinkReason::BranchMerge { branch: branch() }]
    );
}

#[tokio::test]
async fn an_ssh_alias_leads_to_the_repository_on_github() {
    let repo = Repo::new();
    let calls = repo.dir.path().join("ssh-calls");
    let ssh = repo.script(
        "ssh",
        &format!(
            "echo \"$*\" >> '{}'\n[ \"$3\" = github-work ] || {{ echo \"hostname $3\"; exit; }}\n\
             printf 'user git\\nhostname ssh.github.com\\nport 443\\n'",
            calls.display()
        ),
    );
    let workspace = || repo.workspace().with_ssh(&ssh);
    repo.git(&["remote", "add", "origin", "git@github-work:acme/harbor.git"]);
    let name = Some("acme/harbor".to_owned());
    assert_eq!(github_repository(&workspace()).await, name);
    repo.git(&[
        "remote",
        "set-url",
        "origin",
        "ssh://github-work/acme/harbor",
    ]);
    assert_eq!(github_repository(&workspace()).await, name);
    let asked = std::fs::read_to_string(&calls).unwrap();
    assert_eq!(asked, "-G -- github-work\n".repeat(2));

    // Another server stays one, and only SSH addresses can have an alias.
    for other in [
        "git@git.example.com:acme/harbor",
        "https://github-work/acme/harbor",
    ] {
        repo.git(&["remote", "set-url", "origin", other]);
        assert_eq!(github_repository(&workspace()).await, None, "{other}");
    }
    let without_ssh = repo.workspace().with_ssh("/nonexistent/ssh");
    repo.git(&["remote", "set-url", "origin", "git@github-work:acme/harbor"]);
    assert_eq!(github_repository(&without_ssh).await, None);
}

#[tokio::test]
async fn a_merged_fork_with_the_same_branch_name_is_not_linked() {
    let repo = Repo::new();
    repo.commit("Start");
    let origin = "git@github-work:acme/harbor.git";
    repo.git(&["remote", "add", "origin", origin]);
    for (number, owner) in [(1, "acme"), (2, "someone"), (3, "harbor-org")] {
        repo.git(&["checkout", "-q", "-b", "side", "main"]);
        repo.commit("Work");
        repo.git(&["checkout", "-q", "main"]);
        let message = format!("Merge pull request #{number} from {owner}/feat/a");
        repo.git(&["merge", "-q", "--no-ff", "-m", &message, "side"]);
        repo.git(&["branch", "-q", "-D", "side"]);
    }
    let target = Target {
        branches: vec!["feat/a".into()],
        ..issue("x.1")
    };
    let own = "Merge pull request #1 from acme/feat/a";
    assert_eq!(subjects(&repo.linked(&target).await), [own]);

    // The project was forked from here, and has the merges of that time.
    let upstream = "https://github.com/harbor-org/harbor";
    repo.git(&["remote", "add", "upstream", upstream]);
    let linked = repo.linked(&target).await;
    let before = "Merge pull request #3 from harbor-org/feat/a";
    assert_eq!(subjects(&linked), [before, own]);
}

#[tokio::test]
async fn files_whose_names_are_not_utf_8_can_be_opened() {
    use std::os::unix::ffi::OsStrExt;
    let repo = Repo::new();
    repo.write("content", "one\n");
    let blob = repo.git(&["hash-object", "-w", "content"]);
    repo.write("content", "two\n");
    let other = repo.git(&["hash-object", "-w", "content"]);
    // Straight into the index, because macOS has no such files.
    for (name, blob) in [
        (&b"caf\xE9 [1].txt"[..], &blob),
        (&b"caf\xE8 [1].txt"[..], &other),
        ("café.txt".as_bytes(), &blob),
        (br"plain\xE9.txt", &other),
    ] {
        let mut entry = format!("100644,{blob},").into_bytes();
        entry.extend(name);
        let status = std::process::Command::new("git")
            .args(["update-index", "--add", "--cacheinfo"])
            .arg(std::ffi::OsStr::from_bytes(&entry))
            .current_dir(repo.root())
            .status();
        assert!(status.unwrap().success());
    }
    repo.git(&["commit", "-q", "-m", "Names"]);
    let hash = repo.git(&["rev-parse", "HEAD"]);
    let files = commit_files(&repo.workspace(), &hash).await.unwrap().files;
    let mut paths: Vec<_> = files.iter().map(|file| file.path.as_str()).collect();
    paths.sort_unstable();
    let texts_by_path = [
        (r"caf\xE8 [1].txt", "two"),
        (r"caf\xE9 [1].txt", "one"),
        ("café.txt", "one"),
        (r"plain\xE9.txt", "two"),
    ];
    assert_eq!(paths, texts_by_path.map(|(path, _)| path));
    assert!(files.iter().all(|file| file.additions == 1));
    for (path, text) in texts_by_path {
        let patch = repo.patch(&hash, path).await;
        assert_eq!(texts(&patch), [(LineKind::Added, text)], "{path}");
    }
}

#[tokio::test]
async fn the_remote_says_which_branch_is_the_default() {
    let repo = Repo::new();
    repo.commit("Start");
    repo.git(&["checkout", "-q", "-b", "develop"]);
    repo.commit("Everyday work");
    let head = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["remote", "add", "origin", "https://github.com/acme/harbor"]);
    repo.git(&["update-ref", "refs/remotes/origin/develop", &head]);
    let origin_head = "refs/remotes/origin/HEAD";
    repo.git(&["symbolic-ref", origin_head, "refs/remotes/origin/develop"]);
    let target = Target {
        branches: vec!["develop".into()],
        ..issue("x.1")
    };
    assert_eq!(repo.linked(&target).await.total, 0);
}

#[tokio::test]
async fn a_change_gets_commits_by_files_issues_and_name() {
    let repo = Repo::new();
    repo.write("openspec/changes/add-x/proposal.md", "why");
    repo.commit("Propose");
    repo.write("openspec/changes/add-x-more/proposal.md", "why");
    repo.commit("Another proposal about add-x");
    repo.commit("Build it (x.1)");
    repo.commit("Notes for openspec:add-x");
    std::fs::create_dir_all(repo.root().join("openspec/changes/archive")).unwrap();
    let archived = "openspec/changes/archive/2026-01-02-add-x";
    repo.git(&["mv", "openspec/changes/add-x", archived]);
    repo.commit("Archive");

    let target = Target {
        issue_ids: vec!["x.1".into(), "x.2".into()],
        change: Some(ChangeTarget {
            name: "2026-01-02-add-x".into(),
            slug: "add-x".into(),
        }),
        ..Target::default()
    };
    let linked = repo.linked(&target).await;
    let expected = [
        "Archive",
        "Notes for openspec:add-x",
        "Build it (x.1)",
        "Propose",
    ];
    assert_eq!(subjects(&linked), expected);
    let folder = "openspec/changes/add-x".to_owned();
    assert_eq!(
        linked.commits[3].reasons,
        [LinkReason::ChangeFiles { folder }]
    );
}

#[tokio::test]
async fn an_external_reference_links_its_commit_and_its_key() {
    let repo = Repo::new();
    let hash = repo.commit("Unnamed");
    repo.commit("Closes ABC-12");
    repo.commit("Closes ABC-123");
    let with = |reference: &str| Target {
        external_ref: Some(reference.into()),
        ..issue("x.1")
    };
    let address = format!("https://github.com/acme/harbor/commit/{hash}");
    let linked = repo.linked(&with(&address)).await;
    assert_eq!(subjects(&linked), ["Unnamed"]);
    let linked = repo.linked(&with("ABC-12")).await;
    assert_eq!(subjects(&linked), ["Closes ABC-12"]);
    let missing = format!("https://github.com/acme/harbor/commit/{}", "a".repeat(40));
    assert_eq!(repo.linked(&with(&missing)).await.total, 0);

    repo.git(&["remote", "add", "origin", "git@github.com:me/harbor.git"]);
    let other = "https://github.com/acme/harbor/pull/3";
    let linked = repo.linked(&with(&format!("{other}/files"))).await;
    assert_eq!(linked.other_pull_request.as_deref(), Some(other));
    let own = "https://github.com/me/harbor/pull/3";
    assert_eq!(repo.linked(&with(own)).await.other_pull_request, None);
}

#[tokio::test]
async fn places_without_history_are_explained() {
    let empty = Repo::new();
    assert_eq!(empty.linked(&issue("x.1")).await.total, 0);

    let folder = tempfile::tempdir().unwrap();
    let workspace = Workspace::open(folder.path().to_str().unwrap()).unwrap();
    let error = linked_commits(&workspace, &issue("x.1"), 0, 10).await;
    assert_eq!(error.unwrap_err().kind, TraceErrorKind::NotARepository);

    let workspace = empty.workspace().with_tools("/missing/git", "gh");
    let error = linked_commits(&workspace, &issue("x.1"), 0, 10).await;
    assert_eq!(error.unwrap_err().kind, TraceErrorKind::GitMissing);
    assert!(Workspace::open("/missing/project").is_err());
}

#[tokio::test]
async fn lists_and_shows_every_kind_of_file_change() {
    let repo = Repo::new();
    repo.write("keep.txt", "one\ntwo\nthree\n");
    repo.write("move.txt", "a\nb\nc\nd\ne\nf\ng\nh\n");
    repo.write("drop ü.txt", "x\n");
    repo.write("tool.sh", "echo\n");
    let first = repo.commit("Start");
    repo.write("keep.txt", "one\n2\nthree\n");
    repo.write("moved [1].txt", "a\nb\nc\nd\ne\nf\ng\nH\n");
    std::fs::remove_file(repo.root().join("move.txt")).unwrap();
    std::fs::remove_file(repo.root().join("drop ü.txt")).unwrap();
    repo.write("logo.png", [0u8, 1, 2, 0]);
    let tool = repo.root().join("tool.sh");
    std::fs::set_permissions(tool, std::fs::Permissions::from_mode(0o755)).unwrap();
    let second = repo.commit("Change");

    let listed = commit_files(&repo.workspace(), &second).await.unwrap();
    assert_eq!((listed.total, listed.incomplete), (5, false));
    let file = |path: &str| {
        let found = listed.files.iter().find(|file| file.path == path);
        found.unwrap_or_else(|| panic!("{path} in {listed:?}"))
    };
    let kept = file("keep.txt");
    assert_eq!((kept.additions, kept.deletions), (1, 1));
    assert_eq!(file("drop ü.txt").status, FileStatus::Deleted);
    assert!(file("logo.png").is_binary);
    let mode = file("tool.sh").mode_change.as_deref();
    assert_eq!(mode, Some("100644 → 100755"));
    let moved = file("moved [1].txt");
    assert_eq!(moved.status, FileStatus::Renamed);
    assert_eq!(moved.old_path.as_deref(), Some("move.txt"));

    use LineKind::{Added, Context, Removed};
    let patch = repo.patch(&second, "keep.txt").await;
    let expected = [
        (Context, "one"),
        (Removed, "two"),
        (Added, "2"),
        (Context, "three"),
    ];
    assert_eq!(texts(&patch), expected);
    let old = moved.old_path.as_deref();
    let patch = commit_file_patch(&repo.workspace(), &second, &moved.path, old).await;
    assert_eq!(texts(&patch.unwrap())[3..], [(Removed, "h"), (Added, "H")]);

    let root = commit_files(&repo.workspace(), &first).await.unwrap();
    assert_eq!(root.total, 4);
    assert_eq!(
        texts(&repo.patch(&first, "tool.sh").await),
        [(Added, "echo")]
    );
}

#[tokio::test]
async fn a_merge_shows_what_it_brought_in() {
    let repo = Repo::new();
    repo.commit("Start");
    repo.git(&["checkout", "-q", "-b", "side"]);
    repo.write("new.txt", "x\n");
    repo.commit("Work");
    repo.git(&["checkout", "-q", "main"]);
    repo.write("other.txt", "y\n");
    repo.commit("Meanwhile");
    repo.git(&["merge", "-q", "--no-ff", "side"]);
    let merge = repo.git(&["rev-parse", "HEAD"]);
    let listed = commit_files(&repo.workspace(), &merge).await.unwrap();
    let paths: Vec<&str> = listed.files.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(paths, ["new.txt"]);
}

#[tokio::test]
async fn git_settings_do_not_change_what_is_shown() {
    let repo = Repo::new();
    repo.write("a.txt", "one\n");
    let first = repo.commit("Start");
    repo.git(&["checkout", "-q", "-b", "side"]);
    repo.write("a.txt", "two\n");
    repo.git(&["add", "a.txt"]);
    let module = format!("160000,{first},module");
    repo.git(&["update-index", "--add", "--cacheinfo", &module]);
    repo.git(&["commit", "-q", "-m", "Change"]);
    let change = repo.git(&["rev-parse", "HEAD"]);
    repo.git(&["checkout", "-q", "main"]);
    repo.git(&["merge", "-q", "--no-ff", "side"]);
    let merge = repo.git(&["rev-parse", "HEAD"]);
    for (name, value) in [
        ("color.diff", "always"),
        ("diff.orderFile", "/missing/order"),
        ("log.diffMerges", "combined"),
        ("diff.ignoreSubmodules", "all"),
    ] {
        repo.git(&["config", name, value]);
        for hash in [&change, &merge] {
            let listed = commit_files(&repo.workspace(), hash).await.unwrap();
            assert_eq!(listed.total, 2, "{name}");
            assert_eq!(repo.patch(hash, "a.txt").await.total_lines, 2, "{name}");
        }
        repo.git(&["config", "--unset", name]);
    }
}

#[tokio::test]
async fn a_file_that_became_a_link_shows_both_sides() {
    let repo = Repo::new();
    repo.write("a", "one\n");
    repo.commit("Start");
    std::fs::remove_file(repo.root().join("a")).unwrap();
    std::os::unix::fs::symlink("target", repo.root().join("a")).unwrap();
    let hash = repo.commit("Link");
    let patch = repo.patch(&hash, "a").await;
    let expected = [(LineKind::Removed, "one"), (LineKind::Added, "target")];
    assert_eq!(texts(&patch), expected);
    // A pull request has only the patch text to tell what happened.
    let files = diff::parse_patch(&repo.git(&["show", "--format=", &hash]), u32::MAX);
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].0.status, FileStatus::TypeChanged);
}

#[tokio::test]
async fn paths_work_when_the_project_is_a_subfolder() {
    let repo = Repo::new();
    repo.write("app/a.txt", "x\n");
    repo.write("b.txt", "y\n");
    repo.write("app/openspec/changes/add-x/tasks.md", "t\n");
    let hash = repo.commit("Start");
    let folder = repo.root().join("app");
    let workspace = Workspace::open(folder.to_str().unwrap()).unwrap();
    assert_eq!(commit_files(&workspace, &hash).await.unwrap().total, 3);
    for path in ["app/a.txt", "b.txt"] {
        let patch = commit_file_patch(&workspace, &hash, path, None).await;
        assert_eq!(patch.unwrap().total_lines, 1, "{path}");
    }
    let target = Target {
        change: Some(ChangeTarget {
            name: "add-x".into(),
            slug: "add-x".into(),
        }),
        ..Target::default()
    };
    let linked = linked_commits(&workspace, &target, 0, 10).await.unwrap();
    assert_eq!(linked.total, 1);
}

#[tokio::test]
async fn a_very_large_diff_is_cut_and_says_so() {
    let repo = Repo::new();
    repo.write("big.txt", "line\n".repeat(30_000));
    repo.write("huge.txt", "0123456789\n".repeat(900_000));
    let hash = repo.commit("Big");
    let patch = repo.patch(&hash, "big.txt").await;
    assert_eq!((patch.shown_lines, patch.total_lines), (2_000, 30_000));
    assert!(!patch.incomplete);
    let patch = repo.patch(&hash, "huge.txt").await;
    assert_eq!(patch.shown_lines, 2_000);
    assert!(patch.incomplete && patch.total_lines > 2_000);
}

#[tokio::test]
async fn arguments_cannot_become_options() {
    let repo = Repo::new();
    let hash = repo.commit("Start");
    let workspace = repo.workspace();
    for bad in ["--output=x", "HEAD", "main", "", "abc123"] {
        assert!(commit_files(&workspace, bad).await.is_err(), "{bad}");
        assert!(commit_file_patch(&workspace, bad, "a", None).await.is_err());
    }
    for path in ["--output=stolen", ":(exclude)a", "*"] {
        let patch = commit_file_patch(&workspace, &hash, path, None).await;
        assert_eq!(patch.unwrap(), FilePatch::default());
    }
    assert!(commit_file_patch(&workspace, &hash, "", None)
        .await
        .is_err());
    assert!(!repo.root().join("stolen").exists());
}

#[tokio::test]
async fn no_program_from_the_project_runs() {
    let repo = Repo::new();
    repo.write(".gitattributes", "*.txt diff=evil\n");
    repo.write("a.txt", "one\n");
    repo.commit("Start");
    repo.write("a.txt", "two\n");
    let hash = repo.commit("Change (x.1)");
    // A signed commit, so that checking signatures would have something to do.
    let raw = repo.git(&["cat-file", "commit", &hash]);
    let signature = "gpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n";
    let signed = format!("{}\n", raw.replacen("\n\n", &format!("\n{signature}"), 1));
    repo.write("../signed", signed);
    let path = repo.dir.path().join("signed");
    let hash = repo.git(&["hash-object", "-t", "commit", "-w", path.to_str().unwrap()]);
    repo.git(&["update-ref", "refs/heads/main", &hash]);
    for setting in [
        "diff.external",
        "diff.evil.command",
        "diff.evil.textconv",
        "core.pager",
        "pager.show",
        "pager.log",
        "core.fsmonitor",
        "gpg.program",
        "core.sshCommand",
        "credential.helper",
    ] {
        repo.git(&["config", setting, &repo.spy(setting)]);
    }
    repo.git(&["config", "log.showSignature", "true"]);
    repo.git(&["config", "diff.noprefix", "true"]);
    // Prove that the traps work: plain git does run them.
    let plain = std::process::Command::new("git")
        .args(["show", "--ext-diff", &hash])
        .current_dir(repo.root())
        .output();
    plain.unwrap();
    let ran = repo.ran().unwrap();
    assert!(
        ran.contains("gpg.program") && ran.contains("diff.evil"),
        "{ran}"
    );
    std::fs::remove_file(repo.dir.path().join("ran")).unwrap();

    assert_eq!(repo.linked(&issue("x.1")).await.total, 1);
    let listed = commit_files(&repo.workspace(), &hash).await.unwrap();
    assert_eq!(listed.total, 1);
    assert_eq!(repo.patch(&hash, "a.txt").await.total_lines, 2);
    let refs = refs_for_issue(&repo.workspace(), "x.1").await.unwrap();
    assert!(refs.diff.contains("+two"));
    assert_eq!(repo.ran(), None);
}

#[tokio::test]
async fn a_partial_clone_does_not_fetch() {
    let origin = Repo::new();
    origin.write("a.txt", "one\n");
    origin.commit("Start");
    origin.write("a.txt", "two\n");
    let hash = origin.commit("Change");
    origin.git(&["config", "uploadpack.allowFilter", "true"]);
    let clone = origin.dir.path().join("clone");
    let source = format!("file://{}", origin.root().display());
    let target = clone.to_str().unwrap();
    let args = ["clone", "-q", "--bare", "--filter=blob:none", &source];
    origin.git(&[&args[..], &[target]].concat());
    let workspace = Workspace::open(target).unwrap();
    let error = commit_file_patch(&workspace, &hash, "a.txt", None).await;
    assert_eq!(error.unwrap_err().kind, TraceErrorKind::Failed);
}

#[tokio::test]
async fn the_issue_header_uses_the_same_exact_matching() {
    let repo = Repo::new();
    repo.write("a.txt", "x\n");
    repo.commit("Work (x.1)");
    repo.write("b.txt", "y\n");
    repo.commit("Work (x.10)");
    for branch in ["fix/x.1-login", "fix/x.10-other"] {
        repo.git(&["branch", branch]);
    }
    let refs = refs_for_issue(&repo.workspace(), "x.1").await.unwrap();
    assert_eq!(refs.branches, ["fix/x.1-login"]);
    assert_eq!(refs.commits.len(), 1);
    assert!(refs.diff.contains("a.txt") && !refs.diff.contains("b.txt"));
}

#[tokio::test]
#[ignore = "timing; run by hand"]
async fn twenty_thousand_commits() {
    let repo = Repo::new();
    let mut stream = String::new();
    for i in 0..20_000 {
        let message = format!("Commit {i} for x.{}\n\nSome words about it.", i % 500);
        let folder = if i % 400 == 0 {
            "openspec/changes/add-x"
        } else {
            "src"
        };
        stream += &format!(
            "commit refs/heads/main\ncommitter T <t@example.com> {} +0000\ndata {}\n{message}\n\
             M 100644 inline {folder}/f{}.txt\ndata 2\n{}\n\n",
            1_600_000_000 + i,
            message.len(),
            i % 300,
            i % 10
        );
    }
    let file = repo.dir.path().join("stream");
    std::fs::write(&file, stream).unwrap();
    let import = std::process::Command::new("git")
        .args(["fast-import", "--quiet"])
        .stdin(std::fs::File::open(&file).unwrap())
        .current_dir(repo.root())
        .status();
    assert!(import.unwrap().success());
    let mut change = issue("x.1");
    change.change = Some(ChangeTarget {
        name: "add-x".into(),
        slug: "add-x".into(),
    });
    for (name, target) in [("issue", issue("x.1")), ("change", change)] {
        for _ in 0..3 {
            let start = std::time::Instant::now();
            let total = repo.linked(&target).await.total;
            eprintln!("{name}: {total} commits in {:?}", start.elapsed());
        }
    }
}

mod pull_requests {
    use super::*;
    use serde_json::{json, Value};

    /// A repository on GitHub with a `gh` that logs its arguments and prints `answer`.
    fn repo_with_gh(answer: &str, error: &str, code: i32) -> (Repo, Workspace) {
        let repo = Repo::new();
        let origin = "https://user:secret@github.com/me/harbor.git";
        repo.git(&["remote", "add", "origin", origin]);
        let parent = "https://github.com/acme/harbor.git";
        repo.git(&["remote", "add", "upstream", parent]);
        repo.write("../answer", answer);
        repo.write("../error", error);
        let dir = repo.dir.path().display().to_string();
        let gh = repo.script(
            "gh",
            &format!(
                "printf '%s\\n' \"$@\" > '{dir}/args'\ncat '{dir}/answer'\n\
                 cat '{dir}/error' >&2\nexit {code}"
            ),
        );
        let workspace = repo.workspace().with_tools("git", &gh);
        (repo, workspace)
    }

    fn args(repo: &Repo) -> String {
        std::fs::read_to_string(repo.dir.path().join("args")).unwrap()
    }

    fn node(number: u32, title: &str, branch: &str) -> Value {
        json!({"number": number, "title": title, "body": "", "state": "OPEN", "isDraft": false,
            "url": format!("https://github.com/me/harbor/pull/{number}"),
            "author": {"login": "maya"}, "createdAt": "2026-01-02T03:04:05Z", "mergedAt": null,
            "headRefName": branch, "baseRefName": "main", "isCrossRepository": false,
            "additions": 1, "deletions": 2, "changedFiles": 3,
            "repository": {"nameWithOwner": "me/harbor"}})
    }

    fn answer(repository: Value, searches: Value) -> String {
        let mut data = searches;
        let mut own = json!({"nameWithOwner": "me/harbor",
            "parent": {"nameWithOwner": "acme/harbor"}});
        own.as_object_mut()
            .unwrap()
            .extend(repository.as_object().unwrap().clone());
        data["repository"] = own;
        json!({"data": data}).to_string()
    }

    #[tokio::test]
    async fn only_pull_requests_with_a_fact_are_listed() {
        let mut foreign_branch = node(4, "Other", "feat/a");
        foreign_branch["isCrossRepository"] = true.into();
        let mut parents = node(9, "x.1 in the parent", "feat/a");
        parents["repository"]["nameWithOwner"] = "acme/harbor".into();
        let mut described = node(6, "Merged", "z");
        described["body"] = "Part of x.1.".into();
        described["state"] = "MERGED".into();
        let hash = "a".repeat(40);
        let text = answer(
            json!({
                "branch0": {"totalCount": 2, "nodes": [node(3, "By branch", "feat/a"), foreign_branch]},
                "commit0": {"associatedPullRequests": {"nodes": [node(5, "By commit", "b"), parents]}},
                "external": node(7, "By reference", "c"),
            }),
            json!({"search0": {"issueCount": 3,
                "nodes": [node(1, "Do x.10", "d"), node(2, "Do x.1", "e"), described]}}),
        );
        let (repo, workspace) = repo_with_gh(&text, "", 0);
        let target = Target {
            branches: vec!["feat/a".into()],
            external_ref: Some("gh-7".into()),
            ..issue("x.1")
        };
        let commits = [hash.clone()];
        let found = linked_pull_requests(&workspace, &target, &commits).await;
        let found = found.unwrap();
        assert_eq!(found.repository, "me/harbor");
        assert_eq!(found.fork_of.as_deref(), Some("acme/harbor"));
        let numbers: Vec<u32> = found.pull_requests.iter().map(|p| p.number).collect();
        assert_eq!(numbers, [7, 6, 5, 3, 2]);
        assert_eq!(found.pull_requests[1].state, PullRequestState::Merged);
        let reasons: Vec<_> = found.pull_requests.iter().map(|p| &p.reasons).collect();
        let named = |place| LinkReason::IssueId {
            id: "x.1".into(),
            place,
        };
        let reference = "gh-7".to_owned();
        assert_eq!(*reasons[0], [LinkReason::ExternalRef { reference }]);
        assert_eq!(*reasons[1], [named(MentionPlace::Description)]);
        assert_eq!(*reasons[2], [LinkReason::Commit { hash }]);
        assert_eq!(*reasons[4], [named(MentionPlace::Title)]);

        let args = args(&repo);
        assert!(args.starts_with("api\ngraphql\n--hostname\ngithub.com\n--raw-field\nquery=query("));
        assert!(args.contains("=repo:me/harbor is:pr \"x.1\" in:title,body\n"));
        assert!(!args.contains("mutation") && !args.contains("secret"));
    }

    #[tokio::test]
    async fn a_reference_that_is_not_there_keeps_the_other_results() {
        let text = answer(
            json!({"external": null}),
            json!({"search0": {"issueCount": 1, "nodes": [node(2, "Do x.1", "e")]}}),
        );
        let error = "gh: Could not resolve to an issue or pull request with the number of 9999.";
        let (_repo, workspace) = repo_with_gh(&text, error, 1);
        let target = Target {
            external_ref: Some("gh-9999".into()),
            ..issue("x.1")
        };
        let found = linked_pull_requests(&workspace, &target, &[]).await;
        assert_eq!(found.unwrap().pull_requests.len(), 1);
    }

    #[tokio::test]
    async fn a_part_that_failed_is_not_shown_as_nothing_found() {
        let mut text: Value =
            serde_json::from_str(&answer(json!({}), json!({"search0": null}))).unwrap();
        text["errors"] = json!([{"type": "RATE_LIMITED", "path": ["search0"], "message": "x"}]);
        let error = "gh: API rate limit exceeded for user";
        let (_repo, workspace) = repo_with_gh(&text.to_string(), error, 1);
        let failed = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
        assert_eq!(failed.unwrap_err().kind, TraceErrorKind::RateLimited);

        // The parent can belong to an organization the user may not look into.
        text["errors"] = json!([{"type": "FORBIDDEN", "path": ["repository", "parent"]}]);
        let (_repo, workspace) = repo_with_gh(&text.to_string(), "gh: Forbidden", 1);
        let found = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
        assert!(found.is_ok());
    }

    #[tokio::test]
    async fn every_failure_has_its_own_message() {
        use TraceErrorKind::*;
        // Messages recorded from gh 2.46.
        for (error, code, kind) in [
            ("To get started with GitHub CLI, please run:  gh auth login", 4, SignedOut),
            ("gh: Bad credentials (HTTP 401)", 1, SignedOut),
            ("Post \"https://api.github.com/graphql\": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused", 1, Offline),
            ("error connecting to api.github.com", 1, Offline),
            ("gh: API rate limit exceeded for user", 1, RateLimited),
            ("gh: Could not resolve to a Repository with the name 'me/harbor'.", 1, NoAccess),
            ("something new", 1, Failed),
        ] {
            let (_repo, workspace) = repo_with_gh("", error, code);
            let failed = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
            let failed = failed.unwrap_err();
            assert_eq!(failed.kind, kind, "{error}");
            assert!(failed.detail.unwrap().starts_with(&error[..10]));
        }
        let (repo, _) = repo_with_gh("", "", 0);
        let workspace = repo.workspace().with_tools("git", "/missing/gh");
        let failed = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
        assert_eq!(failed.unwrap_err().kind, GhMissing);
    }

    #[tokio::test]
    async fn remotes_elsewhere_are_not_asked_for_pull_requests() {
        let (repo, workspace) = repo_with_gh("", "You are not logged into any accounts", 1);
        repo.git(&[
            "remote",
            "set-url",
            "origin",
            "git@gitlab.com:me/harbor.git",
        ]);
        let failed = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
        let failed = failed.unwrap_err();
        assert_eq!(failed.kind, TraceErrorKind::NotGithub);
        assert!(failed.message.contains("gitlab.com"));
        assert_eq!(args(&repo), "auth\nstatus\n--hostname\ngitlab.com\n");

        // The parent's remote is not a substitute for an own one.
        repo.git(&["remote", "rename", "origin", "backup"]);
        let failed = linked_pull_requests(&workspace, &issue("x.1"), &[]).await;
        assert_eq!(failed.unwrap_err().kind, TraceErrorKind::NoRemote);
    }

    /// The user is signed in to github.corp.example. SSH calls it by another name, either in
    /// the remote or in the configuration.
    #[tokio::test]
    async fn an_enterprise_server_is_found_by_the_name_that_gh_has() {
        let (repo, _) = repo_with_gh(&answer(json!({}), json!({})), "", 0);
        let dir = repo.dir.path().display();
        let gh = repo.script(
            "gh",
            &format!(
                "if [ \"$1\" = auth ]; then [ \"$4\" = github.corp.example ]; exit; fi\n\
                 printf '%s\\n' \"$@\" > '{dir}/args'\ncat '{dir}/answer'"
            ),
        );
        let workspace = |hostname: &str| {
            let ssh = repo.script("ssh", &format!("echo 'hostname {hostname}'"));
            repo.workspace().with_tools("git", &gh).with_ssh(&ssh)
        };
        for (host, hostname) in [
            ("github.corp.example", "10.1.2.3"),
            ("ghe-work", "github.corp.example"),
        ] {
            let origin = format!("git@{host}:acme/harbor.git");
            repo.git(&["remote", "set-url", "origin", &origin]);
            let workspace = workspace(hostname);
            let own = pulls::own_repository(&workspace).await.unwrap();
            assert!(own.is("github.corp.example", "acme", "harbor"), "{own:?}");
            linked_pull_requests(&workspace, &issue("x.1"), &[])
                .await
                .unwrap();
            assert!(args(&repo).contains("--hostname\ngithub.corp.example\n"));
            pull_request_diff(&workspace, 12).await.unwrap();
            assert!(args(&repo).contains("--repo\ngithub.corp.example/acme/harbor\n"));
        }
        // Signed in to neither: the message has the name from the remote.
        let failed = linked_pull_requests(&workspace("10.1.2.3"), &issue("x.1"), &[]).await;
        let failed = failed.unwrap_err();
        assert_eq!(failed.kind, TraceErrorKind::NotGithub);
        assert!(failed.message.contains("ghe-work"), "{}", failed.message);
    }

    #[tokio::test]
    async fn a_diff_comes_from_the_own_repository() {
        let text = "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-x\n+y\n";
        let (repo, workspace) = repo_with_gh(text, "", 0);
        let diff = pull_request_diff(&workspace, 12).await.unwrap();
        assert_eq!((diff.files.len(), diff.patches.len()), (1, 1));
        assert!(!diff.incomplete);
        let expected = "pr\ndiff\n12\n--repo\ngithub.com/me/harbor\n--color\nnever\n";
        assert_eq!(args(&repo), expected);

        let error = "could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of files (300).";
        let (_repo, workspace) = repo_with_gh("", error, 1);
        let failed = pull_request_diff(&workspace, 12).await.unwrap_err();
        assert_eq!(failed.kind, TraceErrorKind::TooLarge);
    }
}

#[test]
fn an_ssh_project_gets_the_same_arguments_and_protection() {
    let repo = Repo::new();
    repo.write("it's here.txt", "one\n");
    repo.commit("First");
    repo.write("it's here.txt", "two\n");
    repo.commit("Second");
    let spy = repo.spy("external");
    repo.git(&["config", "core.pager", &spy]);
    repo.git(&["config", "core.fsmonitor", &spy]);
    let folder = repo.root();
    let command = workspace::remote_git(
        folder.to_str().unwrap(),
        &["diff", "HEAD~1", "HEAD", "--", "it's here.txt"],
    )
    .unwrap();
    let output = std::process::Command::new("sh")
        .args(["-c", &command])
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
    let text = String::from_utf8(output.stdout).unwrap();
    assert!(text.contains("-one\n+two"), "{text}");
    assert_eq!(repo.ran(), None);
}
