//! OpenSpec writes, on the computer of the project. The renderer selects an operation, never a program,
//! source URL or command line.
use super::program::ProjectFiles;
use super::{cli_problem, OpenSpec};
use crate::commands::spec_review::{files::openspec_root, hex_hash};
use serde_json::{json, Value};
use std::path::Path;

fn arguments(operation: &str, answer: &str) -> Result<Vec<&'static str>, String> {
    match (operation, answer) {
        ("update", "" | "unanswered") => Ok(vec!["update"]),
        ("update", "force") => Ok(vec!["update", "--force"]),
        _ => Err("Choose an answer for the update.".into()),
    }
}

fn check_project(dir: &Path) -> Result<(), String> {
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("Select a local project folder.".into());
    }
    let root = openspec_root(dir).ok_or("Select a project with its own openspec folder.")?;
    if root.join("config.yaml").is_symlink() || root.join("schemas").is_symlink() {
        return Err("Manage linked configuration or schemas in the terminal.".into());
    }
    Ok(())
}

/// The same as `check_project`, for the folder on an SSH host.
const CHECK: &str = r#"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ -d openspec ] && [ ! -L openspec ] || fail "Select a project with its own openspec folder."
[ ! -L openspec/config.yaml ] && [ ! -L openspec/schemas ] ||
    fail "Manage linked configuration or schemas in the terminal."
"#;

/// Updates the instructions of the coding agents. `preview-update` with the answer shows the plan,
/// `update` with the answer and the token of the plan runs it.
pub(super) async fn manage(cli: &OpenSpec, action: &str, value: &str) -> Result<String, String> {
    let (operation, answer, confirmation) = match action.strip_prefix("preview-") {
        Some(operation) => (operation, value, None),
        None => {
            let (answer, token) = value.rsplit_once('#').ok_or("Preview the update first.")?;
            (action, answer, Some(token))
        }
    };
    let args = arguments(operation, answer)?;
    match cli.files() {
        ProjectFiles::Here(dir) => check_project(&dir)?,
        ProjectFiles::There(ssh) => {
            ssh.text(&["sh", "-c", CHECK]).await?;
        }
    }
    let plan = [&args[..], &["--dry-run", "--json"]].concat();
    let detail = cli.json(&plan).await?;
    // Without a terminal nothing is asked, so the answer has to be chosen before.
    let allowed = (detail["asks"] == false || answer == "unanswered")
        && detail["failures"].as_array().is_some_and(Vec::is_empty)
        && detail["changes"].is_array();
    finish(cli, args, detail, allowed, confirmation).await
}

async fn finish(
    cli: &OpenSpec,
    args: Vec<&str>,
    detail: Value,
    allowed: bool,
    confirmation: Option<&str>,
) -> Result<String, String> {
    let command = format!("openspec {}", args.join(" "));
    let token = hex_hash(json!([cli.place(), args, detail]).to_string().as_bytes());
    let Some(confirmation) = confirmation else {
        return Ok(
            json!({"command":command,"detail":detail,"allowed":allowed,"token":token}).to_string(),
        );
    };
    if !allowed || confirmation != token {
        return Err(
            "The preview changed or needs input. Review it again or use the terminal.".into(),
        );
    }
    let output = cli.output(&args).await?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    if output.exit_code != Some(0) {
        if let Some(problem) = serde_json::from_slice::<Value>(&output.stdout)
            .ok()
            .and_then(|v| cli_problem(&v))
        {
            return Err(problem.message);
        }
        return Err(format!(
            "OpenSpec failed. {} {}",
            stderr.trim(),
            stdout.trim()
        ));
    }
    Ok(stdout.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricts_commands_and_answers() {
        assert!(arguments("remove", "team").is_err());
        assert!(arguments("update", "--force").is_err());
        assert_eq!(arguments("update", "unanswered").unwrap(), ["update"]);
        assert_eq!(arguments("update", "force").unwrap(), ["update", "--force"]);
        assert!(arguments("custom", "name").is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn an_update_that_would_ask_needs_an_answer_first() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("openspec")).unwrap();
        let program = root.join("openspec-fake");
        crate::test_programs::write_program(
            &program,
            r#"#!/bin/sh
case "$*" in
  "update --dry-run --json") echo '{"asks":true,"changes":[],"failures":[]}' ;;
  "update --force --dry-run --json") echo '{"asks":false,"changes":[],"failures":[]}' ;;
  *) echo "ran $*" ;;
esac
"#,
        );
        let cli = OpenSpec::Local {
            program,
            dir: root.into(),
        };
        let preview = |answer: &'static str| {
            let cli = &cli;
            async move {
                let text = manage(cli, "preview-update", answer).await.unwrap();
                serde_json::from_str::<Value>(&text).unwrap()
            }
        };
        let asking = preview("").await;
        assert_eq!(asking["allowed"], false);
        let token = asking["token"].as_str().unwrap();
        assert!(manage(&cli, "update", &format!("#{token}")).await.is_err());

        assert!(manage(&cli, "update", "force#stale").await.is_err());
        for (answer, ran) in [
            ("unanswered", "ran update"),
            ("force", "ran update --force"),
        ] {
            let chosen = preview(answer).await;
            assert_eq!(chosen["allowed"], true);
            let token = chosen["token"].as_str().unwrap();
            let result = manage(&cli, "update", &format!("{answer}#{token}")).await;
            assert_eq!(result.unwrap(), ran);
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn manages_a_project_on_an_ssh_host_there() {
        use crate::commands::spec_review::remote::test_host;
        let (tmp, bin) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        crate::test_programs::write_program(
            &bin.path().join("openspec"),
            "#!/bin/sh\necho \"$*\"; mkdir -p openspec; ln -s ../other.yaml openspec/config.yaml\n",
        );
        let cli = OpenSpec::at(&test_host::address(bin.path(), tmp.path()), "").unwrap();
        assert!(manage(&cli, "preview-update", "").await.is_err());
        std::fs::create_dir(tmp.path().join("openspec")).unwrap();
        std::os::unix::fs::symlink("../other.yaml", tmp.path().join("openspec/config.yaml"))
            .unwrap();
        let linked = manage(&cli, "preview-update", "").await.unwrap_err();
        assert!(linked.contains("linked configuration"), "{linked}");
    }
}
