//! Safe, bounded execution of server-generated tool action plans.

use std::time::Duration;

use crate::bd::runner::{spawn_managed_with_limit, ManagedOutput};

use super::plan::ExecutablePlan;
use super::probe::TargetEnvironment;

const ACTION_TIMEOUT: Duration = Duration::from_secs(180);
const ACTION_OUTPUT_LIMIT: usize = 256 * 1024;

#[derive(Debug, Clone)]
pub struct ExecOutcome {
    pub success: bool,
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

pub(crate) async fn execute_plan(
    target: &TargetEnvironment,
    plan: &ExecutablePlan,
) -> Result<ExecOutcome, String> {
    let output = match (target, plan) {
        (_, ExecutablePlan::Unsupported { reason }) => return Err(reason.clone()),
        (TargetEnvironment::Local, ExecutablePlan::Argv { program, args }) => {
            run_local_argv(program, args).await?
        }
        (TargetEnvironment::Local, ExecutablePlan::PosixShell { script }) => {
            if cfg!(windows) {
                return Err("POSIX shell installer is not supported on Windows".into());
            }
            let cwd = std::env::temp_dir();
            spawn_managed_with_limit(
                "sh",
                &["-c", script],
                &cwd,
                ACTION_TIMEOUT,
                &[],
                ACTION_OUTPUT_LIMIT,
            )
            .await
            .map_err(|e| format!("Failed to run installer: {e}"))?
        }
        (TargetEnvironment::Wsl(wsl), ExecutablePlan::Argv { program, args }) => {
            let mut argv: Vec<&str> = Vec::with_capacity(args.len() + 1);
            argv.push(program.as_str());
            argv.extend(args.iter().map(String::as_str));
            wsl.with_path("/")?
                .run_with_options(&argv, &[], ACTION_TIMEOUT, ACTION_OUTPUT_LIMIT)
                .await?
        }
        (TargetEnvironment::Wsl(wsl), ExecutablePlan::PosixShell { script }) => {
            wsl.with_path("/")?
                .run_with_options(
                    &["sh", "-c", script],
                    &[],
                    ACTION_TIMEOUT,
                    ACTION_OUTPUT_LIMIT,
                )
                .await?
        }
        (TargetEnvironment::Ssh(ssh), ExecutablePlan::Argv { program, args }) => {
            let mut argv: Vec<&str> = Vec::with_capacity(args.len() + 1);
            argv.push(program.as_str());
            argv.extend(args.iter().map(String::as_str));
            ssh.with_path("/")?
                .run_with_timeout(&argv, ACTION_TIMEOUT)
                .await?
        }
        (TargetEnvironment::Ssh(ssh), ExecutablePlan::PosixShell { script }) => {
            ssh.with_path("/")?
                .run_with_timeout(&["sh", "-c", script], ACTION_TIMEOUT)
                .await?
        }
    };

    Ok(managed_to_outcome(output))
}

async fn run_local_argv(program: &str, args: &[String]) -> Result<ManagedOutput, String> {
    let cwd = std::env::temp_dir();
    #[cfg(windows)]
    {
        // npm / scoop on Windows are `.cmd` shims which CreateProcess cannot execute by bare name.
        if matches!(program, "npm" | "scoop") {
            let mut cmd_args: Vec<&str> = Vec::with_capacity(args.len() + 2);
            cmd_args.push("/C");
            cmd_args.push(program);
            cmd_args.extend(args.iter().map(String::as_str));
            return spawn_managed_with_limit(
                "cmd.exe",
                &cmd_args,
                &cwd,
                ACTION_TIMEOUT,
                &[],
                ACTION_OUTPUT_LIMIT,
            )
            .await
            .map_err(|e| format!("Failed to run {program}: {e}"));
        }
    }

    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    spawn_managed_with_limit(
        program,
        &arg_refs,
        &cwd,
        ACTION_TIMEOUT,
        &[],
        ACTION_OUTPUT_LIMIT,
    )
    .await
    .map_err(|e| format!("Failed to run {program}: {e}"))
}

fn managed_to_outcome(output: ManagedOutput) -> ExecOutcome {
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    ExecOutcome {
        success: output.exit_code == Some(0),
        exit_code: output.exit_code,
        stdout,
        stderr,
        truncated: output.truncated,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[tokio::test]
    async fn executes_temp_fake_script_safely_and_captures_output() {
        use std::os::unix::fs::PermissionsExt;

        let dir = tempfile::tempdir().unwrap();
        let script_path = dir.path().join("fake-tool.sh");
        std::fs::write(
            &script_path,
            "#!/bin/sh\necho \"installed fake-tool 2.0.0\"\necho \"warn: demo\" >&2\n",
        )
        .unwrap();
        let mut perms = std::fs::metadata(&script_path).unwrap().permissions();
        perms.set_mode(0o755);
        std::fs::set_permissions(&script_path, perms).unwrap();

        let plan = ExecutablePlan::Argv {
            program: script_path.to_string_lossy().into_owned(),
            args: vec![],
        };
        let outcome = execute_plan(&TargetEnvironment::Local, &plan)
            .await
            .unwrap();
        assert!(outcome.success);
        assert_eq!(outcome.exit_code, Some(0));
        assert!(outcome.stdout.contains("installed fake-tool 2.0.0"));
        assert!(outcome.stderr.contains("warn: demo"));
        assert!(!outcome.truncated);
    }

    #[tokio::test]
    async fn unsupported_plan_returns_error_without_spawning() {
        let plan = ExecutablePlan::Unsupported {
            reason: "npm missing".into(),
        };
        let err = execute_plan(&TargetEnvironment::Local, &plan)
            .await
            .unwrap_err();
        assert_eq!(err, "npm missing");
    }
}
