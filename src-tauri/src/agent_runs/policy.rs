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

    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    let is_safe_readonly = matches!(
        tokens.as_slice(),
        ["git", "status" | "diff" | "log" | "show" | "branch", ..]
            | [
                "openspec",
                "validate" | "status" | "list" | "instructions",
                ..
            ]
    );
    let is_safe_workspace_git = matches!(
        tokens.as_slice(),
        ["git", "add" | "commit", ..] | ["openspec", ..]
    );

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
}
