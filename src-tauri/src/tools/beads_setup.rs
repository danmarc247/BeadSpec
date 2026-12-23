//! Starts a Beads work list in a folder that has none, after the user saw the command.

use serde::Serialize;

use super::exec::{self, ActionSlot, ExecEnd};
use super::plan::ExecutablePlan;
use super::probe::{probe_environment, TargetEnvironment, ThisComputer};
use super::ToolId;
use crate::locations::{self, ProjectLocation};
use crate::settings::BinaryPaths;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BeadsSetupPlan {
    pub address: String,
    pub environment_label: String,
    /// Without `bd` there, nothing can be set up yet.
    pub beads_installed: bool,
    pub command_preview: String,
    /// The start of every issue id, such as `harbor` in `harbor-a3f`.
    pub prefix: String,
    /// Beads keeps its files in Git, and starts a repository where there is none.
    pub starts_git: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct BeadsSetupResult {
    pub succeeded: bool,
    /// One plain sentence about what happened.
    pub message: String,
    pub output: String,
    pub truncated: bool,
}

/// Beads names its database after the prefix, and accepts only plain names for it.
fn prefix_for(folder: &str) -> String {
    let mut prefix = String::new();
    for c in folder.chars() {
        if c.is_ascii_alphanumeric() {
            prefix.push(c.to_ascii_lowercase());
        } else if !prefix.is_empty() && !prefix.ends_with('-') {
            prefix.push('-');
        }
        if prefix.len() == 24 {
            break;
        }
    }
    let prefix = prefix.trim_end_matches('-');
    match prefix.chars().next() {
        Some(first) if first.is_ascii_alphabetic() => prefix.to_owned(),
        Some(_) => format!("p{prefix}"),
        None => "work".into(),
    }
}

/// No files for coding agents and no Git hooks: the user asked for a work list only.
fn init_command(program: &str, prefix: &str) -> ExecutablePlan {
    let args = [
        "init",
        "--non-interactive",
        "--skip-agents",
        "--skip-hooks",
        "--prefix",
        prefix,
    ];
    ExecutablePlan::Argv {
        program: program.to_owned(),
        args: args.map(str::to_owned).to_vec(),
    }
}

struct Prepared {
    target: TargetEnvironment,
    here: ThisComputer,
    location: ProjectLocation,
    executable: ExecutablePlan,
    plan: BeadsSetupPlan,
}

async fn prepare(address: &str, binary_paths: &BinaryPaths) -> Result<Prepared, String> {
    let location = locations::check(address)
        .await
        .map_err(|problem| problem.detail)?;
    if location.capabilities.has_beads {
        return Err("This folder has a Beads work list already. Nothing was changed.".into());
    }
    let target = TargetEnvironment::resolve(Some(&location.address))?;
    let here = ThisComputer::new(binary_paths.clone());
    let env = probe_environment(&target, &here, &[ToolId::Bd]).await?;
    let bd = env.tools.get(&ToolId::Bd).cloned().unwrap_or_default();
    let prefix = prefix_for(&location.name);
    // On another computer the PATH that was searched is set again before the command runs.
    let program = match (&target, bd.resolved_path) {
        (TargetEnvironment::Local, Some(path)) => path,
        _ => "bd".into(),
    };
    Ok(Prepared {
        plan: BeadsSetupPlan {
            address: location.address.clone(),
            environment_label: env.environment_label,
            beads_installed: bd.installed,
            command_preview: init_command("bd", &prefix).preview(),
            starts_git: !location.capabilities.has_git,
            prefix: prefix.clone(),
        },
        executable: init_command(&program, &prefix),
        target,
        here,
        location,
    })
}

pub async fn preview(address: &str, binary_paths: &BinaryPaths) -> Result<BeadsSetupPlan, String> {
    prepare(address, binary_paths)
        .await
        .map(|prepared| prepared.plan)
}

/// Runs the command the user confirmed, and nothing else.
pub async fn run(
    address: &str,
    confirmed_command: &str,
    binary_paths: &BinaryPaths,
) -> Result<BeadsSetupResult, String> {
    let slot = ActionSlot::take()?;
    let prepared = prepare(address, binary_paths).await?;
    if !prepared.plan.beads_installed {
        return Err("Beads is not installed there yet. Nothing was run.".into());
    }
    if prepared.plan.command_preview != confirmed_command {
        return Err(
            "Something changed since the command was shown. Nothing was run. Check again.".into(),
        );
    }
    let folder = &prepared.location.address;
    let run = exec::execute_in_project(
        &prepared.target,
        &prepared.here,
        folder,
        &prepared.executable,
        &slot,
    )
    .await?;
    let (succeeded, message) = match run.end {
        ExecEnd::Cancelled => (
            false,
            "Stopped. The folder may be only partly set up.".into(),
        ),
        ExecEnd::TimedOut => (
            false,
            "Stopped, because the command did not finish in 30 minutes.".into(),
        ),
        // An exit code of 0 is not proof, so the folder is looked at again.
        ExecEnd::Exited(Some(0)) => match locations::check(folder).await {
            Ok(after) if after.capabilities.has_beads => {
                (true, "The work list is ready.".to_owned())
            }
            _ => (
                false,
                "The command finished, but there is no work list in the folder.".into(),
            ),
        },
        ExecEnd::Exited(Some(code)) => {
            (false, format!("The command failed with exit code {code}."))
        }
        ExecEnd::Exited(None) => (false, "The command was ended by the system.".into()),
    };
    Ok(BeadsSetupResult {
        succeeded,
        message,
        output: run.output,
        truncated: run.truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_folder_name_gives_a_prefix_that_beads_accepts() {
        for (folder, prefix) in [
            ("harbor", "harbor"),
            ("My App 2", "my-app-2"),
            ("2024 plan", "p2024-plan"),
            ("--force", "force"),
            ("$(id); x", "id-x"),
            ("日本", "work"),
            (
                "a-very-long-folder-name-that-goes-on",
                "a-very-long-folder-name",
            ),
        ] {
            assert_eq!(prefix_for(folder), prefix, "{folder}");
        }
    }

    #[tokio::test]
    async fn a_folder_with_a_work_list_is_left_alone() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join(".beads")).unwrap();
        let error = preview(folder.path().to_str().unwrap(), &BinaryPaths::default())
            .await
            .unwrap_err();
        assert!(error.contains("already"));
    }

    #[cfg(unix)]
    mod with_a_fake_bd {
        use super::*;
        use crate::tools::exec::tests::TURN;

        fn fake_bd(folder: &std::path::Path, init: &str) -> BinaryPaths {
            let bd = folder.join("bd");
            std::fs::write(folder.join("init"), init).unwrap();
            if !bd.exists() {
                let fake = concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/tests/fixtures/fake-bd-init.sh"
                );
                std::os::unix::fs::symlink(fake, &bd).unwrap();
            }
            BinaryPaths {
                bd: bd.to_string_lossy().into_owned(),
                ..BinaryPaths::default()
            }
        }

        #[tokio::test]
        async fn only_the_confirmed_command_runs_and_only_in_that_folder() {
            let _turn = TURN.lock().await;
            let tools = tempfile::tempdir().unwrap();
            let project = tempfile::tempdir().unwrap();
            let folder = project.path().join("Harbor Office");
            std::fs::create_dir(&folder).unwrap();
            let address = folder.to_str().unwrap();
            let paths = fake_bd(tools.path(), "mkdir .beads; echo \"$@\"");

            let plan = preview(address, &paths).await.unwrap();
            assert!(plan.beads_installed && plan.starts_git);
            assert_eq!(
                plan.command_preview,
                "bd init --non-interactive --skip-agents --skip-hooks --prefix harbor-office"
            );
            assert!(run(address, "bd init", &paths).await.is_err());
            assert!(!folder.join(".beads").exists());

            let result = run(address, &plan.command_preview, &paths).await.unwrap();
            assert!(result.succeeded, "{result:?}");
            assert!(folder.join(".beads").is_dir());
            assert_eq!(format!("bd {}", result.output), plan.command_preview);
        }

        #[tokio::test]
        async fn a_failure_is_reported_with_its_output() {
            let _turn = TURN.lock().await;
            let tools = tempfile::tempdir().unwrap();
            let project = tempfile::tempdir().unwrap();
            let address = project.path().to_str().unwrap();
            for (init, message) in [
                ("echo 'disk is full' >&2; exit 3", "exit code 3"),
                ("echo 'disk is full'", "no work list"),
            ] {
                let paths = fake_bd(tools.path(), init);
                let plan = preview(address, &paths).await.unwrap();
                let result = run(address, &plan.command_preview, &paths).await.unwrap();
                assert!(!result.succeeded);
                assert!(result.message.contains(message), "{}", result.message);
                assert_eq!(result.output, "disk is full");
            }
        }
    }
}
