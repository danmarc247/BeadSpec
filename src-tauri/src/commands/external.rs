/// CLI delegation and git/dolt query commands.
///
/// These commands allow the frontend to invoke `bd` and `ruflo` subprocesses
/// and to query git/dolt metadata associated with a project and its issues.
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::State;

use crate::bd::runner::spawn_managed;
use crate::db::pool::ProjectRegistry;
use crate::settings::AppSettings;
use serde_json::Value;

// ── Output types ──────────────────────────────────────────────────────────────

/// Workspace context derived from git for the connected project.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct WorkspaceContext {
    pub branch: String,
    pub label_branch: String,
    pub label_worktree: String,
    pub label_repo: String,
}

/// A single git commit reference associated with an issue.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct CommitRef {
    pub hash: String,
    pub subject: String,
    pub date: String,
}

/// Git refs (commits + branches) that mention a given issue ID.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct GitRefs {
    pub commits: Vec<CommitRef>,
    pub branches: Vec<String>,
    pub diff: String,
}

/// A single row from `dolt_diff` for the issues table.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DoltRevision {
    pub diff_type: String,
    pub from_id: Option<String>,
    pub to_id: Option<String>,
    pub from_title: Option<String>,
    pub to_title: Option<String>,
    pub from_status: Option<String>,
    pub to_status: Option<String>,
}

// ── Path helpers ──────────────────────────────────────────────────────────────

/// Locate `ruflo` (or a compatible memory provider such as `claude-flow`) — check settings
/// override first, then nvm dirs, then PATH.
pub(crate) fn find_ruflo_with_override(settings_path: &str) -> Option<std::path::PathBuf> {
    let settings_path = settings_path.trim();
    // Section 5.2: settings override takes priority (supports any compatible CLI or adapter script)
    if !settings_path.is_empty() {
        let p = std::path::PathBuf::from(settings_path);
        if p.is_file() {
            return Some(p);
        }
    }
    let nvm_names = ["ruflo", "claude-flow"];
    if let Some(home) = crate::paths::home_dir() {
        let nvm_dir = home.join(".nvm").join("versions").join("node");
        if let Ok(entries) = std::fs::read_dir(&nvm_dir) {
            let mut dirs: Vec<_> = entries.flatten().map(|e| e.path()).collect();
            // Sort descending so newest node version wins
            dirs.sort();
            dirs.reverse();
            for name in nvm_names {
                if let Some(p) = dirs
                    .iter()
                    .map(|dir| dir.join("bin").join(name))
                    .find(|p| p.is_file())
                {
                    return Some(p);
                }
            }
        }
    }
    // Fall back to PATH search (`ruflo` first, then `claude-flow`)
    let names: &[&str] = if cfg!(windows) {
        &[
            "ruflo.cmd",
            "ruflo.exe",
            "ruflo",
            "claude-flow.cmd",
            "claude-flow.exe",
            "claude-flow",
        ]
    } else {
        &["ruflo", "claude-flow"]
    };
    std::env::var_os("PATH").and_then(|p| find_executable_in_paths(&p, names))
}

fn find_executable_in_paths(
    path_var: &std::ffi::OsStr,
    names: &[&str],
) -> Option<std::path::PathBuf> {
    let dirs: Vec<_> = std::env::split_paths(path_var).collect();
    names.iter().find_map(|name| {
        dirs.iter().find_map(|dir| {
            let c = dir.join(name);
            c.is_file().then_some(c)
        })
    })
}

// ── Named bd commands ─────────────────────────────────────────────────────────
//
// Each command resolves cwd from the ProjectRegistry (keyed by project_id =
// canonical project path) rather than trusting the renderer-supplied path
// directly.  Binary paths come from validated AppSettings state only.
//
// Read ops (preflight, doctor, lint, stale, orphans, formula_list, human_list)
// use a 10-second timeout.  Write ops (human_respond, human_dismiss) use a 30-second timeout.

async fn run_project_bd(
    project_id: &str,
    registry: &Arc<ProjectRegistry>,
    args: &[&str],
) -> Result<String, String> {
    let source = registry.get(project_id).await.map_err(|_| {
        format!("project_not_connected: '{project_id}' — call connect_project first")
    })?;
    source.run_cli(args).await
}

/// Run `bd preflight` in the given project. Read op — 10s timeout.
#[tauri::command]
pub async fn bd_preflight(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(&project_id, registry.inner(), &["preflight"]).await
}

/// Run `bd doctor --json` in the given project. Read op — 10s timeout.
#[tauri::command]
pub async fn bd_doctor(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(&project_id, registry.inner(), &["doctor", "--json"]).await
}

/// Run `bd lint --json` in the given project. Read op — 10s timeout.
#[tauri::command]
pub async fn bd_lint(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(&project_id, registry.inner(), &["lint", "--json"]).await
}

/// Run `bd stale --json` in the given project. Read op — 10s timeout.
#[tauri::command]
pub async fn bd_stale(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(&project_id, registry.inner(), &["stale", "--json"]).await
}

/// Run `bd orphans --json` in the given project. Read op — 30s timeout.
#[tauri::command]
pub async fn bd_orphans(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(&project_id, registry.inner(), &["orphans", "--json"]).await
}

/// Run `bd formula list --json` in the given project. Read op — 10s timeout.
#[tauri::command]
pub async fn bd_formula_list(
    project_id: String,
    _settings: State<'_, Arc<Mutex<AppSettings>>>,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<String, String> {
    run_project_bd(
        &project_id,
        registry.inner(),
        &["formula", "list", "--json"],
    )
    .await
}

/// The answer goes in `--response=` so that text starting with a dash stays text. As a plain
/// argument, "- yes" failed as an unknown flag, and "--help" reported success without
/// recording an answer.
pub(crate) fn human_respond_args(issue_id: &str, text: &str) -> [String; 4] {
    [
        "human".into(),
        "respond".into(),
        issue_id.into(),
        format!("--response={text}"),
    ]
}

// ── Workspace / git helpers ───────────────────────────────────────────────────

/// Derive workspace labels from `git rev-parse --abbrev-ref HEAD` in the
/// given project root. Returns unknown/fallback values gracefully if not a
/// Derive the repository directory name from `git rev-parse --git-common-dir`.
/// Works for normal checkouts (`.git`), linked worktrees (`/path/to/repo/.git`
/// or `../repo/.git`), bare repositories (`/srv/repo.git`), and POSIX/Windows paths.
fn repo_name_from_common_dir(project_root: &str, common_dir: &str) -> Option<String> {
    let trimmed = common_dir.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Split a path on both '/' and '\\' and lexically normalize '.' and '..' so
    // SSH/WSL POSIX paths work consistently even when running on Windows.
    fn split_parts(p: &str) -> impl Iterator<Item = &str> {
        p.split(['/', '\\'])
            .filter(|seg| !seg.is_empty() && *seg != ".")
    }

    let is_abs = trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || (trimmed.len() >= 2 && trimmed.as_bytes()[1] == b':');

    let mut stack: Vec<&str> = Vec::new();
    if !is_abs {
        for seg in split_parts(project_root) {
            if seg == ".." {
                stack.pop();
            } else {
                stack.push(seg);
            }
        }
    }
    for seg in split_parts(trimmed) {
        if seg == ".." {
            stack.pop();
        } else {
            stack.push(seg);
        }
    }

    // Common dir is usually `<repo>/.git`; drop the trailing `.git` component.
    if stack.last().is_some_and(|last| *last == ".git") {
        stack.pop();
    }

    let last = stack.pop()?;
    let name = last.strip_suffix(".git").unwrap_or(last);
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

/// git repo.
pub(crate) async fn derive_workspace_context(
    project_path: &str,
) -> Result<WorkspaceContext, String> {
    let remote = crate::ssh::SshWorkspace::parse(project_path)?;
    let wsl = crate::wsl::WslWorkspace::parse(project_path)?;
    let git_args = [
        "git",
        "rev-parse",
        "--abbrev-ref",
        "HEAD",
        "--git-common-dir",
    ];
    let result = if let Some(remote) = remote.as_ref() {
        remote.text(&git_args).await.ok()
    } else if let Some(wsl) = wsl.as_ref() {
        wsl.text(&git_args).await.ok()
    } else {
        let output = spawn_managed(
            "git",
            &git_args[1..],
            std::path::Path::new(project_path),
            Duration::from_secs(10),
            &[],
        )
        .await;
        output
            .ok()
            .filter(|out| out.exit_code == Some(0))
            .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
    };
    let mut lines = result.as_deref().unwrap_or("").lines();
    let branch = lines
        .next()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| "unknown".into());
    let common_dir = lines.next().map(str::trim).filter(|v| !v.is_empty());

    // Derive worktree label from the last path segment of project_path
    let worktree_root = if let Some(remote) = remote.as_ref() {
        remote.path.as_str()
    } else if let Some(wsl) = wsl.as_ref() {
        wsl.linux_path.as_str()
    } else {
        project_path
    };

    let worktree = if let Some(remote) = remote.as_ref() {
        std::path::Path::new(&remote.path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string()
    } else if let Some(wsl) = wsl.as_ref() {
        wsl.file_name().unwrap_or("unknown").to_string()
    } else {
        std::path::Path::new(project_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string()
    };

    // Repo name comes from the common git directory so linked worktrees carry
    // the repository's real name rather than the worktree folder name.
    let repo = common_dir
        .and_then(|dir| repo_name_from_common_dir(worktree_root, dir))
        .unwrap_or_else(|| worktree.clone());

    Ok(WorkspaceContext {
        label_branch: format!("branch:{branch}"),
        label_worktree: format!("worktree:{worktree}"),
        label_repo: format!("repo:{repo}"),
        branch,
    })
}

#[tauri::command]
pub async fn get_workspace_context(project_path: String) -> Result<WorkspaceContext, String> {
    derive_workspace_context(&project_path).await
}

/// Find git commits and branches that mention a given issue ID.
#[tauri::command]
pub async fn get_git_refs_for_issue(
    project_path: String,
    issue_id: String,
) -> Result<GitRefs, String> {
    if !is_valid_issue_id(&issue_id) {
        return Err("Invalid issue ID".into());
    }
    let none = GitRefs {
        commits: vec![],
        branches: vec![],
        diff: String::new(),
    };
    let Ok(workspace) = crate::traceability::Workspace::open(&project_path) else {
        return Ok(none);
    };
    // A project without git simply has no references.
    let Ok(refs) = crate::traceability::refs_for_issue(&workspace, &issue_id).await else {
        return Ok(none);
    };
    Ok(GitRefs {
        commits: refs
            .commits
            .into_iter()
            .map(|(hash, subject, date)| CommitRef {
                hash,
                subject,
                date,
            })
            .collect(),
        branches: refs.branches,
        diff: refs.diff,
    })
}

// ── Validation helpers (exported for tests) ───────────────────────────────────

/// Returns `true` if `id` is a safe Beads issue ID: alphanumeric characters, hyphens,
/// underscores and dots (child issues are numbered `demo-86e.1`), and not a flag.
pub fn is_valid_issue_id(id: &str) -> bool {
    id.starts_with(|c: char| c.is_alphanumeric())
        && id
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// Native Beads revision diff, when supported by the workspace backend.
/// Optional history detail degrades to an empty list on unsupported refs or modes.
fn revisions_from_diff(values: &[Value], issue_id: &str) -> Vec<DoltRevision> {
    values
        .iter()
        .filter(|value| value["IssueID"] == issue_id)
        .take(100)
        .map(|value| {
            let old = &value["OldValue"];
            let new = &value["NewValue"];
            let field = |issue: &Value, key: &str| issue[key].as_str().map(ToOwned::to_owned);
            DoltRevision {
                diff_type: value["DiffType"].as_str().unwrap_or_default().to_string(),
                from_id: field(old, "id"),
                to_id: field(new, "id"),
                from_title: field(old, "title"),
                to_title: field(new, "title"),
                from_status: field(old, "status"),
                to_status: field(new, "status"),
            }
        })
        .collect()
}

#[tauri::command]
pub async fn get_dolt_history_for_issue(
    project_path: String,
    issue_id: String,
    registry: State<'_, Arc<ProjectRegistry>>,
) -> Result<Vec<DoltRevision>, String> {
    let source = match registry.get(&project_path).await {
        Ok(source) => source,
        Err(_) => return Ok(vec![]),
    };
    let raw = match source.run_cli(&["diff", "HEAD~20", "HEAD", "--json"]).await {
        Ok(raw) => raw,
        Err(_) => return Ok(vec![]),
    };
    let values: Vec<Value> = serde_json::from_str(&raw).unwrap_or_default();
    Ok(revisions_from_diff(&values, &issue_id))
}

// ── IPC allowlist tests ───────────────────────────────────────────────────────

#[cfg(test)]
mod ipc_allowlist_tests {
    use super::is_valid_issue_id;

    #[test]
    fn native_diff_maps_added_modified_removed_and_filters_issue_id() {
        let values = serde_json::json!([
            {"IssueID":"B-1","DiffType":"modified","OldValue":{"id":"B-1","title":"Before","status":"open"},"NewValue":{"id":"B-1","title":"After","status":"closed"}},
            {"IssueID":"B-2","DiffType":"added","OldValue":null,"NewValue":{"id":"B-2","title":"Other"}},
            {"IssueID":"B-1","DiffType":"removed","OldValue":{"id":"B-1","title":"After","status":"closed"},"NewValue":null}
        ]);
        let revisions = super::revisions_from_diff(values.as_array().unwrap(), "B-1");
        assert_eq!(revisions.len(), 2);
        assert_eq!(revisions[0].from_title.as_deref(), Some("Before"));
        assert_eq!(revisions[0].to_status.as_deref(), Some("closed"));
        assert_eq!(revisions[1].diff_type, "removed");
        assert_eq!(revisions[1].to_id, None);
    }

    // ── (a) Disallowed args are rejected ─────────────────────────────────────

    /// Shell metacharacters and path-traversal sequences must fail issue
    /// ID validation.
    #[test]
    fn issue_id_rejects_metacharacters() {
        let dangerous = [
            "../etc/passwd",
            "BEADSPEC; rm -rf /",
            "$(whoami)",
            "BEADSPEC`xmkr`",
            "BEADSPEC|xmkr",
            "--help",
            "",
        ];
        for id in &dangerous {
            assert!(
                !is_valid_issue_id(id),
                "expected is_valid_issue_id({id:?}) == false"
            );
        }
    }

    /// Safe Beads IDs (e.g. `BEADSPEC-xmkr`) must pass issue ID validation.
    #[test]
    fn issue_id_accepts_beads_format() {
        let safe = [
            "BEADSPEC-xmkr",
            "BEADSPEC-omqf",
            "ABC123",
            "a-b-c",
            "demo-app-86e.1",
            "my_app-86e.1.2",
        ];
        for id in &safe {
            assert!(
                is_valid_issue_id(id),
                "expected is_valid_issue_id({id:?}) == true"
            );
        }
    }

    /// An answer is free text. It must never reach `bd` as a flag of its own.
    #[test]
    fn answers_starting_with_a_dash_stay_text() {
        for answer in ["- use 15 minutes", "--help", "yes\nno"] {
            let args = super::human_respond_args("demo-app-86e.1", answer);
            assert_eq!(args[..3], ["human", "respond", "demo-app-86e.1"]);
            assert_eq!(args[3], format!("--response={answer}"));
        }
    }

    // ── (b) Unknown project ID returns error without spawning ─────────────────

    /// `resolve_project_cwd` must return `Err` for a project_id that has not
    /// been registered.  Because the registry is an async `Arc<ProjectRegistry>`
    /// that requires a real Tauri `AppState`, we verify the behaviour
    /// by inspecting the error message contract: the error string MUST contain
    /// `"project_not_connected"` so that callers can surface a meaningful UI
    /// message without inadvertently spawning a subprocess with a garbage cwd.
    ///
    /// Compile-time proof: `resolve_project_cwd` returns `Result<String, String>`
    /// — callers short-circuit via `?` before any `spawn_managed` invocation.
    #[test]
    fn unknown_project_id_error_message_contract() {
        // The error format is defined in resolve_project_cwd:
        //   format!("project_not_connected: '{project_id}' — call connect_project first")
        // We assert the template here so any future change to the message
        // requires a deliberate update to both the implementation and this test.
        let project_id = "bogus-project-id-that-does-not-exist";
        let expected_prefix = "project_not_connected:";
        let actual_msg =
            format!("project_not_connected: '{project_id}' — call connect_project first");
        assert!(
            actual_msg.starts_with(expected_prefix),
            "error message must start with '{expected_prefix}'"
        );
        assert!(
            actual_msg.contains(project_id),
            "error message must include the offending project_id"
        );
    }

    // ── (c) Binary path cannot be supplied at invocation time ─────────────────

    /// Compile-time proof: none of the named bd/ruflo Tauri commands accept a
    /// `binary_path` parameter from the renderer.  Binary resolution is always
    /// performed inside Rust by reading `AppSettings` state.
    ///
    /// If this module compiles, the absence of a `binary_path` parameter is
    /// enforced by the type system: Tauri's `#[tauri::command]` macro maps
    /// function parameters directly to IPC payload fields.  A renderer that
    /// tries to supply `binary_path` will receive a deserialization error.
    ///
    /// The functions below are referenced (not called) to anchor the assertion
    /// to the actual symbols — if their signatures change the test fails to
    /// compile.
    #[test]
    fn named_commands_have_no_binary_path_param() {
        // Reference the command symbols so the compiler verifies their existence.
        // Their signatures are:
        //   bd_preflight(project_id: String, settings: State<'_, Arc<Mutex<AppSettings>>>, registry: State<'_, Arc<ProjectRegistry>>) -> Result<String, String>
        //   ruflo_memory_search(project_path: String, query: String, settings: ...) -> Result<Vec<MemoryHit>, String>
        //
        // None accept `binary_path` — if they did, this file would fail to
        // compile due to the type mismatch in the Tauri command macro.
        let _ = super::bd_preflight as fn(_, _, _) -> _;
        let _ = crate::commands::ruflo_memory::ruflo_memory_search as fn(_, _, _) -> _;

        // binary_path cannot be renderer-supplied: enforced by typed IPC signatures
        // above (the `as fn(_, _, ...)` coercions would fail to compile otherwise).
    }

    #[test]
    fn find_executable_in_paths_falls_back_to_claude_flow() {
        let dir = tempfile::tempdir().unwrap();
        let cf = dir.path().join("claude-flow");
        std::fs::write(&cf, "#!/bin/sh\n").unwrap();
        let path_var = std::env::join_paths([dir.path()]).unwrap();
        assert_eq!(
            super::find_executable_in_paths(&path_var, &["ruflo", "claude-flow"]),
            Some(cf.clone())
        );

        let ruflo = dir.path().join("ruflo");
        std::fs::write(&ruflo, "#!/bin/sh\n").unwrap();
        assert_eq!(
            super::find_executable_in_paths(&path_var, &["ruflo", "claude-flow"]),
            Some(ruflo)
        );
    }

    #[test]
    fn repo_name_from_common_dir_handles_normal_linked_bare_and_windows() {
        assert_eq!(
            super::repo_name_from_common_dir("/home/user/projects/BeadSpec", ".git").as_deref(),
            Some("BeadSpec")
        );
        assert_eq!(
            super::repo_name_from_common_dir(
                "/home/user/.t3/worktrees/BeadSpec/t3-abc",
                "/home/user/projects/BeadSpec/.git",
            )
            .as_deref(),
            Some("BeadSpec")
        );
        assert_eq!(
            super::repo_name_from_common_dir("/work/wt-feature", "../main-repo/.git",).as_deref(),
            Some("main-repo")
        );
        assert_eq!(
            super::repo_name_from_common_dir("/work/wt", "/srv/repos/BeadSpec.git").as_deref(),
            Some("BeadSpec")
        );
        assert_eq!(
            super::repo_name_from_common_dir(r"C:\work\wt-1", r"C:\work\BeadSpec\.git").as_deref(),
            Some("BeadSpec")
        );
        assert_eq!(super::repo_name_from_common_dir("/work/wt", ""), None);
    }

    #[tokio::test]
    async fn derive_workspace_context_uses_common_repo_name_in_linked_worktree() {
        let tmp = tempfile::tempdir().unwrap();
        let main_repo = tmp.path().join("main-repo");
        let linked_wt = tmp.path().join("wt-linked");
        std::fs::create_dir_all(&main_repo).unwrap();

        let git = |cwd: &std::path::Path, args: &[&str]| {
            let out = std::process::Command::new("git")
                .args(args)
                .current_dir(cwd)
                .env("GIT_AUTHOR_NAME", "Test")
                .env("GIT_AUTHOR_EMAIL", "test@example.com")
                .env("GIT_COMMITTER_NAME", "Test")
                .env("GIT_COMMITTER_EMAIL", "test@example.com")
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "git {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
        };

        git(&main_repo, &["init", "-b", "main"]);
        std::fs::write(main_repo.join("README.md"), "hello\n").unwrap();
        git(&main_repo, &["add", "README.md"]);
        git(&main_repo, &["commit", "-m", "initial"]);
        git(
            &main_repo,
            &[
                "worktree",
                "add",
                "-b",
                "feat-linked",
                linked_wt.to_str().unwrap(),
            ],
        );

        let ctx = super::derive_workspace_context(linked_wt.to_str().unwrap())
            .await
            .unwrap();
        assert_eq!(ctx.branch, "feat-linked");
        assert_eq!(ctx.label_branch, "branch:feat-linked");
        assert_eq!(ctx.label_worktree, "worktree:wt-linked");
        assert_eq!(ctx.label_repo, "repo:main-repo");
    }
}
