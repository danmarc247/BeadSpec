//! Strict Rust permission policy evaluated before any agent tool action runs.
//!
//! BeadSpec+ never delegates permission enforcement solely to external CLI flags.
//! Every tool action is normalized into [`ToolAction`] and checked here against
//! the workspace root, sensitive-path rules, shell-metacharacter rules, and the
//! active [`PermissionMode`].

use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use super::protocol::{PermissionMode, PolicyDecision, ToolAction};

/// Sensitive repository and agent-configuration paths that are never auto-written.
const SENSITIVE_SEGMENTS: &[&str] = &[
    ".git",
    ".beads",
    ".claude",
    ".codex",
    ".gemini",
    ".opencode",
    ".agents",
    ".github",
    ".mcp.json",
    ".env",
];

/// Result of evaluating a single tool request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PolicyEvaluation {
    pub decision: PolicyDecision,
    pub reason: String,
    /// Stable approval key if the user chooses "Allow in this run".
    pub grant_key: Option<String>,
}

/// Evaluates `action` against `permission_mode`, `workspace_root`, and any exact grants
/// already approved by the user for this run.
pub fn decide_tool_action(
    action: &ToolAction,
    permission_mode: PermissionMode,
    workspace_root: &Path,
    allowed_in_run: &HashSet<String>,
) -> PolicyEvaluation {
    match action {
        ToolAction::Read { path } => evaluate_read(path, workspace_root),
        ToolAction::Write { path } => {
            evaluate_write(path, permission_mode, workspace_root, allowed_in_run)
        }
        ToolAction::Command { command, cwd } => evaluate_command(
            command,
            cwd.as_deref(),
            permission_mode,
            workspace_root,
            allowed_in_run,
        ),
        ToolAction::Other { name, detail } => {
            if permission_mode == PermissionMode::PlanOnly {
                PolicyEvaluation {
                    decision: PolicyDecision::Deny,
                    reason: format!("Plan-only mode denies tool “{name}”."),
                    grant_key: None,
                }
            } else {
                let key = format!("other:{name}:{detail}");
                if allowed_in_run.contains(&key) {
                    PolicyEvaluation {
                        decision: PolicyDecision::Allow,
                        reason: format!("Allowed earlier in this run: {name}."),
                        grant_key: Some(key),
                    }
                } else {
                    PolicyEvaluation {
                        decision: PolicyDecision::Ask,
                        reason: format!(
                            "Unknown or custom tool action “{name}” requires approval."
                        ),
                        grant_key: Some(key),
                    }
                }
            }
        }
    }
}

fn evaluate_read(raw_path: &str, workspace_root: &Path) -> PolicyEvaluation {
    match resolve_within_workspace(raw_path, workspace_root) {
        Ok(_) => PolicyEvaluation {
            decision: PolicyDecision::Allow,
            reason: "Reading files inside the workspace is allowed.".into(),
            grant_key: None,
        },
        Err(reason) => PolicyEvaluation {
            decision: PolicyDecision::Deny,
            reason,
            grant_key: None,
        },
    }
}

fn evaluate_write(
    raw_path: &str,
    permission_mode: PermissionMode,
    workspace_root: &Path,
    allowed_in_run: &HashSet<String>,
) -> PolicyEvaluation {
    let resolved = match resolve_within_workspace(raw_path, workspace_root) {
        Ok(path) => path,
        Err(reason) => {
            return PolicyEvaluation {
                decision: PolicyDecision::Deny,
                reason,
                grant_key: None,
            }
        }
    };

    if permission_mode == PermissionMode::PlanOnly {
        return PolicyEvaluation {
            decision: PolicyDecision::Deny,
            reason: "Plan-only mode denies all file writes.".into(),
            grant_key: None,
        };
    }

    let relative = resolved
        .strip_prefix(canonical_root(workspace_root))
        .unwrap_or(&resolved);
    let key = format!("write:{}", relative.to_string_lossy());

    if is_sensitive_path(relative) {
        if allowed_in_run.contains(&key) {
            return PolicyEvaluation {
                decision: PolicyDecision::Allow,
                reason: "Sensitive path write was approved earlier in this run.".into(),
                grant_key: Some(key),
            };
        }
        return PolicyEvaluation {
            decision: PolicyDecision::Ask,
            reason: format!(
                "Writing to sensitive path “{}” requires explicit approval.",
                relative.display()
            ),
            grant_key: Some(key),
        };
    }

    match permission_mode {
        PermissionMode::PlanOnly => unreachable!(),
        PermissionMode::AskBeforeWrite => {
            if allowed_in_run.contains(&key) {
                PolicyEvaluation {
                    decision: PolicyDecision::Allow,
                    reason: "Write was approved earlier in this run.".into(),
                    grant_key: Some(key),
                }
            } else {
                PolicyEvaluation {
                    decision: PolicyDecision::Ask,
                    reason: format!(
                        "Ask-before-write mode requires approval before writing “{}”.",
                        relative.display()
                    ),
                    grant_key: Some(key),
                }
            }
        }
        PermissionMode::WorkspaceWrite => PolicyEvaluation {
            decision: PolicyDecision::Allow,
            reason: "Writing inside the active workspace is allowed.".into(),
            grant_key: Some(key),
        },
    }
}

fn evaluate_command(
    command: &str,
    cwd: Option<&str>,
    permission_mode: PermissionMode,
    workspace_root: &Path,
    allowed_in_run: &HashSet<String>,
) -> PolicyEvaluation {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return PolicyEvaluation {
            decision: PolicyDecision::Deny,
            reason: "Empty command is denied.".into(),
            grant_key: None,
        };
    }
    if let Some(dir) = cwd.filter(|value| !value.trim().is_empty()) {
        if let Err(reason) = resolve_within_workspace(dir, workspace_root) {
            return PolicyEvaluation {
                decision: PolicyDecision::Deny,
                reason: format!("Command working directory denied: {reason}"),
                grant_key: None,
            };
        }
    }

    if permission_mode == PermissionMode::PlanOnly {
        return PolicyEvaluation {
            decision: PolicyDecision::Deny,
            reason: "Plan-only mode denies running shell commands.".into(),
            grant_key: None,
        };
    }

    let key = format!("cmd:{trimmed}");
    if has_shell_metacharacters(trimmed) {
        if allowed_in_run.contains(&key) {
            return PolicyEvaluation {
                decision: PolicyDecision::Allow,
                reason: "Command with shell operators was approved earlier in this run.".into(),
                grant_key: Some(key),
            };
        }
        return PolicyEvaluation {
            decision: PolicyDecision::Ask,
            reason: "Commands using shell operators, pipes, redirections, or subshells require explicit approval.".into(),
            grant_key: Some(key),
        };
    }

    let folder = cwd.filter(|value| !value.trim().is_empty()).map_or_else(
        || workspace_root.to_path_buf(),
        |dir| workspace_root.join(dir),
    );
    let stays_inside = |arg: &str| {
        resolve_within_workspace(&folder.join(arg).to_string_lossy(), workspace_root).is_ok()
    };
    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    let is_safe_readonly = is_read_only(&tokens, &stays_inside);
    let is_safe_workspace_git = match tokens.as_slice() {
        ["git", "add" | "commit", ..] => true,
        ["openspec", "archive" | "new" | "show" | "templates" | "schemas", args @ ..] => {
            args.iter().all(|arg| {
                is_literal(arg)
                    && !arg.starts_with("--store")
                    && (arg.starts_with('-') || stays_inside(arg))
            })
        }
        _ => false,
    };

    if is_safe_readonly {
        return PolicyEvaluation {
            decision: PolicyDecision::Allow,
            reason: "Read-only Git/OpenSpec command is allowed.".into(),
            grant_key: Some(key),
        };
    }

    if permission_mode == PermissionMode::WorkspaceWrite && is_safe_workspace_git {
        return PolicyEvaluation {
            decision: PolicyDecision::Allow,
            reason: "Workspace Git/OpenSpec command is allowed in workspace-write mode.".into(),
            grant_key: Some(key),
        };
    }

    if allowed_in_run.contains(&key) {
        return PolicyEvaluation {
            decision: PolicyDecision::Allow,
            reason: "Command was approved earlier in this run.".into(),
            grant_key: Some(key),
        };
    }

    PolicyEvaluation {
        decision: PolicyDecision::Ask,
        reason: format!("Running “{trimmed}” requires explicit approval."),
        grant_key: Some(key),
    }
}

/// Options of `git status`, `diff`, `log` and `show` that only choose what is printed.
/// Everything else asks: `--output` writes a file, `--ext-diff` and `--textconv` run
/// programs, `--no-index` reads outside the repository, and Git accepts shortened names.
const GIT_READ_OPTIONS: &[&str] = &[
    "--abbrev",
    "--abbrev-commit",
    "--after",
    "--ahead-behind",
    "--all",
    "--author",
    "--before",
    "--branch",
    "--branches",
    "--cached",
    "--check",
    "--color",
    "--committer",
    "--compact-summary",
    "--date",
    "--date-order",
    "--decorate",
    "--diff-algorithm",
    "--diff-filter",
    "--exit-code",
    "--find-renames",
    "--first-parent",
    "--follow",
    "--format",
    "--full-index",
    "--function-context",
    "--graph",
    "--grep",
    "--histogram",
    "--ignore-all-space",
    "--ignore-blank-lines",
    "--ignore-space-change",
    "--ignored",
    "--long",
    "--max-count",
    "--merge-base",
    "--merges",
    "--minimal",
    "--name-only",
    "--name-status",
    "--no-abbrev-commit",
    "--no-color",
    "--no-decorate",
    "--no-ext-diff",
    "--no-merges",
    "--no-patch",
    "--no-renames",
    "--no-textconv",
    "--numstat",
    "--oneline",
    "--patch",
    "--patience",
    "--porcelain",
    "--pretty",
    "--quiet",
    "--raw",
    "--remotes",
    "--reverse",
    "--short",
    "--shortstat",
    "--show-stash",
    "--since",
    "--skip",
    "--staged",
    "--stat",
    "--summary",
    "--tags",
    "--topo-order",
    "--unified",
    "--until",
    "--untracked-files",
    "--word-diff",
];

/// Options of `git branch` that keep it a list, also when a name follows.
const GIT_BRANCH_FILTERS: &[&str] = &[
    "--list",
    "--contains",
    "--no-contains",
    "--merged",
    "--no-merged",
    "--points-at",
];

/// Options of `git branch` that only matter for a list. With a name it makes a branch.
const GIT_BRANCH_DISPLAY: &[&str] = &[
    "-a",
    "-r",
    "-l",
    "-v",
    "-vv",
    "-av",
    "-avv",
    "-rv",
    "-rvv",
    "--all",
    "--remotes",
    "--verbose",
    "--show-current",
    "--sort",
    "--format",
    "--color",
    "--no-color",
    "--no-column",
];

const OPENSPEC_READ_OPTIONS: &[&str] = &[
    "--all",
    "--archived",
    "--change",
    "--changes",
    "--concurrency",
    "--json",
    "--no-interactive",
    "--preset",
    "--report",
    "--schema",
    "--sort",
    "--specs",
    "--strict",
    "--type",
];

/// Whether a command without shell operators only reads inside the workspace.
fn is_read_only(tokens: &[&str], stays_inside: &dyn Fn(&str) -> bool) -> bool {
    let [program, verb, args @ ..] = tokens else {
        return false;
    };
    if !args.iter().all(|arg| is_literal(arg)) {
        return false;
    }
    let end = args.iter().position(|arg| *arg == "--");
    let (before, paths) = args.split_at(end.unwrap_or(args.len()));
    let (options, names): (Vec<&str>, Vec<&str>) =
        before.iter().copied().partition(|arg| arg.starts_with('-'));
    let inside = names
        .iter()
        .chain(paths.iter().skip(1))
        .all(|name| stays_inside(name));

    match (*program, *verb) {
        ("git", "status" | "diff" | "log" | "show") => {
            inside
                && options
                    .iter()
                    .all(|option| is_one_of(option, GIT_READ_OPTIONS) || is_short_option(option))
        }
        ("git", "branch") => {
            let lists = options.iter().any(|o| is_one_of(o, GIT_BRANCH_FILTERS));
            paths.is_empty()
                && (names.is_empty() || lists)
                && options.iter().all(|option| {
                    is_one_of(option, GIT_BRANCH_FILTERS) || is_one_of(option, GIT_BRANCH_DISPLAY)
                })
        }
        ("openspec", "validate" | "status" | "list" | "instructions") => {
            inside && options.iter().all(|o| is_one_of(o, OPENSPEC_READ_OPTIONS))
        }
        _ => false,
    }
}

/// Compares the full name of an option, without its `=value`.
fn is_one_of(option: &str, names: &[&str]) -> bool {
    names.contains(&option.split('=').next().unwrap_or(option))
}

/// Whether the shell passes this word on unchanged, so that it means what it says.
fn is_literal(word: &str) -> bool {
    !word.starts_with('~')
        && !word.contains([
            '"', '\'', '\\', '$', '*', '?', '[', ']', '{', '}', '(', ')', '!',
        ])
}

/// One dash and letters or digits, such as `-p`, `-20` or `-U5`. None of these write
/// or run anything in `git status`, `diff`, `log` and `show`.
fn is_short_option(option: &str) -> bool {
    option
        .strip_prefix('-')
        .is_some_and(|rest| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric()))
}

fn has_shell_metacharacters(command: &str) -> bool {
    command.contains(';')
        || command.contains('&')
        || command.contains('|')
        || command.contains('>')
        || command.contains('<')
        || command.contains("$(")
        || command.contains('`')
        || command.contains('\n')
        || command.contains('\r')
}

fn is_sensitive_path(relative: &Path) -> bool {
    for component in relative.components() {
        if let Component::Normal(segment) = component {
            let lower = segment.to_string_lossy().to_ascii_lowercase();
            if SENSITIVE_SEGMENTS
                .iter()
                .any(|sensitive| lower == *sensitive || lower.starts_with(".env."))
            {
                return true;
            }
        }
    }
    false
}

fn canonical_root(workspace_root: &Path) -> PathBuf {
    dunce::canonicalize(workspace_root).unwrap_or_else(|_| workspace_root.to_path_buf())
}

/// Resolves `raw_path` relative to `workspace_root` and ensures neither lexical `..`
/// components nor filesystem symlinks escape `workspace_root`.
pub fn resolve_within_workspace(raw_path: &str, workspace_root: &Path) -> Result<PathBuf, String> {
    if raw_path.trim().is_empty() || raw_path.contains('\0') {
        return Err("Path cannot be empty or contain control characters.".into());
    }
    let root = canonical_root(workspace_root);
    let candidate = Path::new(raw_path);
    let joined = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else {
        root.join(candidate)
    };

    // Walk up until we find an existing ancestor so symlink escapes are caught even for new files.
    let mut existing = joined.as_path();
    let mut tail_parts: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        let Some(name) = existing.file_name() else {
            break;
        };
        tail_parts.push(name.to_os_string());
        let Some(parent) = existing.parent() else {
            break;
        };
        existing = parent;
    }

    let resolved_ancestor =
        dunce::canonicalize(existing).unwrap_or_else(|_| normalize_lexically(existing));
    let mut final_path = resolved_ancestor;
    for part in tail_parts.into_iter().rev() {
        final_path.push(part);
    }
    let final_path = normalize_lexically(&final_path);

    if !final_path.starts_with(&root) {
        return Err(format!(
            "Path “{raw_path}” escapes the workspace folder and is denied."
        ));
    }
    Ok(final_path)
}

fn normalize_lexically(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plan_only_allows_workspace_reads_and_denies_writes_and_commands() {
        let dir = tempfile::tempdir().unwrap();
        let grants = HashSet::new();

        let read = decide_tool_action(
            &ToolAction::Read {
                path: "README.md".into(),
            },
            PermissionMode::PlanOnly,
            dir.path(),
            &grants,
        );
        assert_eq!(read.decision, PolicyDecision::Allow);

        let write = decide_tool_action(
            &ToolAction::Write {
                path: "src/app.ts".into(),
            },
            PermissionMode::PlanOnly,
            dir.path(),
            &grants,
        );
        assert_eq!(write.decision, PolicyDecision::Deny);

        let cmd = decide_tool_action(
            &ToolAction::Command {
                command: "git status".into(),
                cwd: None,
            },
            PermissionMode::PlanOnly,
            dir.path(),
            &grants,
        );
        assert_eq!(cmd.decision, PolicyDecision::Deny);
    }

    #[test]
    fn denies_path_traversal_and_symlink_escapes_in_every_mode() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let grants = HashSet::new();

        for mode in [
            PermissionMode::PlanOnly,
            PermissionMode::AskBeforeWrite,
            PermissionMode::WorkspaceWrite,
        ] {
            let escaped = decide_tool_action(
                &ToolAction::Write {
                    path: "../outside.txt".into(),
                },
                mode,
                root.path(),
                &grants,
            );
            assert_eq!(escaped.decision, PolicyDecision::Deny);

            let abs_outside = decide_tool_action(
                &ToolAction::Write {
                    path: outside.path().join("secret.txt").to_string_lossy().into(),
                },
                mode,
                root.path(),
                &grants,
            );
            assert_eq!(abs_outside.decision, PolicyDecision::Deny);
        }

        #[cfg(unix)]
        {
            let link = root.path().join("escape_link");
            std::os::unix::fs::symlink(outside.path(), &link).unwrap();
            let symlink_write = decide_tool_action(
                &ToolAction::Write {
                    path: "escape_link/pwn.txt".into(),
                },
                PermissionMode::WorkspaceWrite,
                root.path(),
                &grants,
            );
            assert_eq!(symlink_write.decision, PolicyDecision::Deny);
        }
    }

    #[test]
    fn sensitive_paths_and_shell_chaining_always_require_approval() {
        let dir = tempfile::tempdir().unwrap();
        let grants = HashSet::new();

        for sensitive in [
            ".git/config",
            ".beads/config.yaml",
            ".claude/settings.json",
            ".mcp.json",
        ] {
            let eval = decide_tool_action(
                &ToolAction::Write {
                    path: sensitive.into(),
                },
                PermissionMode::WorkspaceWrite,
                dir.path(),
                &grants,
            );
            assert_eq!(eval.decision, PolicyDecision::Ask, "{sensitive}");
        }

        for chained in [
            "git status && rm -rf .",
            "git status; echo hi",
            "openspec validate | tee out.txt",
            "git commit -m $(whoami)",
            "git status\nwhoami",
        ] {
            let eval = decide_tool_action(
                &ToolAction::Command {
                    command: chained.into(),
                    cwd: None,
                },
                PermissionMode::WorkspaceWrite,
                dir.path(),
                &grants,
            );
            assert_eq!(eval.decision, PolicyDecision::Ask, "{chained}");
        }
    }

    #[test]
    fn workspace_write_and_exact_run_grants_work() {
        let dir = tempfile::tempdir().unwrap();
        let mut grants = HashSet::new();

        let normal_write = decide_tool_action(
            &ToolAction::Write {
                path: "src/index.ts".into(),
            },
            PermissionMode::WorkspaceWrite,
            dir.path(),
            &grants,
        );
        assert_eq!(normal_write.decision, PolicyDecision::Allow);

        let ask_write = decide_tool_action(
            &ToolAction::Write {
                path: "src/index.ts".into(),
            },
            PermissionMode::AskBeforeWrite,
            dir.path(),
            &grants,
        );
        assert_eq!(ask_write.decision, PolicyDecision::Ask);

        let pkg = decide_tool_action(
            &ToolAction::Command {
                command: "bun test".into(),
                cwd: None,
            },
            PermissionMode::WorkspaceWrite,
            dir.path(),
            &grants,
        );
        assert_eq!(pkg.decision, PolicyDecision::Ask);
        grants.insert(pkg.grant_key.unwrap());

        let pkg_again = decide_tool_action(
            &ToolAction::Command {
                command: "bun test".into(),
                cwd: None,
            },
            PermissionMode::WorkspaceWrite,
            dir.path(),
            &grants,
        );
        assert_eq!(pkg_again.decision, PolicyDecision::Allow);
    }

    fn command_decision(command: &str, mode: PermissionMode) -> PolicyDecision {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("docs")).unwrap();
        let action = ToolAction::Command {
            command: command.into(),
            cwd: Some("docs".into()),
        };
        decide_tool_action(&action, mode, dir.path(), &HashSet::new()).decision
    }

    #[test]
    fn commands_that_only_read_run_without_a_question() {
        for command in [
            "git status",
            "git status --short -b",
            "git diff",
            "git diff --stat HEAD~2 -- src/main.rs",
            "git diff main..feature ../README.md",
            "git log --oneline -n 20 --since=2026-01-01",
            "git log -5 --format=%h",
            "git show HEAD:docs/index.md",
            "git branch",
            "git branch -a -vv",
            "git branch --show-current",
            "git branch --list feature/x",
            "git branch --contains HEAD",
            "openspec list --json",
            "openspec validate cancel-berth --strict",
            "openspec status --change cancel-berth",
            "openspec instructions tasks --change cancel-berth --json",
        ] {
            let decision = command_decision(command, PermissionMode::AskBeforeWrite);
            assert_eq!(decision, PolicyDecision::Allow, "{command}");
        }
    }

    #[test]
    fn read_only_commands_with_other_options_ask_first() {
        for command in [
            "git branch -D main",
            "git branch new-branch",
            "git branch -v new-branch",
            "git branch -l new-branch",
            "git branch --delete main",
            "git branch -m old new",
            "git branch --edit-description",
            "git branch --unset-upstream",
            "git diff --output=../file",
            "git diff --output ../file",
            "git diff --outp=../file",
            "git log -p --output=notes.txt",
            "git show --ext-diff",
            "git log --textconv -p",
            "git diff --no-index a b",
            "git diff /etc/hostname /dev/null",
            "git diff ../../secret /dev/null",
            "git diff -- ../../secret docs",
            // The shell changes these before Git sees them.
            "git diff \"--output=x\"",
            "git diff --out\\put=x",
            "git diff $OPTIONS",
            "git diff *",
            "git diff {--output=x,HEAD}",
            "git log ~/secret",
            "openspec list --store other",
            "openspec validate ../../elsewhere",
        ] {
            for mode in [
                PermissionMode::AskBeforeWrite,
                PermissionMode::WorkspaceWrite,
            ] {
                assert_eq!(
                    command_decision(command, mode),
                    PolicyDecision::Ask,
                    "{command}"
                );
            }
        }
    }

    #[test]
    fn workspace_write_covers_openspec_work_in_this_project_only() {
        for (command, expected) in [
            ("git add src/main.rs", PolicyDecision::Allow),
            ("git commit -m done", PolicyDecision::Allow),
            ("openspec new change cancel-berth", PolicyDecision::Allow),
            ("openspec archive cancel-berth --yes", PolicyDecision::Allow),
            ("openspec config set telemetry true", PolicyDecision::Ask),
            ("openspec init ../../elsewhere", PolicyDecision::Ask),
            ("openspec store remove team", PolicyDecision::Ask),
        ] {
            let decision = command_decision(command, PermissionMode::WorkspaceWrite);
            assert_eq!(decision, expected, "{command}");
        }
    }
}
