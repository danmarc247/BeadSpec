//! OpenSpec writes, on the computer of the project. The renderer selects an operation, never a program,
//! source URL or command line. Users select local folders for external stores.
pub(super) mod stores;
use super::program::{read_there, ProjectFiles};
use super::{cli_problem, OpenSpec};
use crate::commands::spec_review::{files::openspec_root, hex_hash};
use serde_json::{json, Value};
use std::path::Path;

fn named(value: &str) -> bool {
    value.len() <= 64
        && value.starts_with(|c: char| c.is_ascii_lowercase())
        && value.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

fn valid_tools(value: &str) -> bool {
    if matches!(value, "none" | "all") {
        return true;
    }
    let tools: Vec<&str> = serde_json::from_str(include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../src/lib/openspec/toolIds.json"
    )))
    .expect("OpenSpec tool IDs");
    let mut seen = std::collections::HashSet::new();
    value
        .split(',')
        .all(|id| tools.contains(&id) && seen.insert(id))
}

fn arguments<'a>(operation: &str, value: &'a str) -> Result<Vec<&'a str>, String> {
    Ok(match operation {
        "init" if valid_tools(value) => {
            let mut args = vec![
                "init",
                "--tools",
                value,
                "--scope",
                "project",
                "--no-animation",
            ];
            if value == "all" || value.split(',').any(|tool| tool == "github-copilot") {
                args.push("--no-copilot-cloud");
            }
            args
        }
        "export" if value.strip_suffix(".code-workspace").is_some_and(named) => {
            vec!["context", "--code-workspace", value, "--json"]
        }
        "register" if named(value) => {
            vec!["store", "register", ".", "--id", value, "--yes", "--json"]
        }
        "unregister" if named(value) => vec!["store", "unregister", value, "--json"],
        "forget" if named(value) => vec!["workset", "remove", value, "--yes", "--json"],
        "update" if matches!(value, "" | "unanswered") => vec!["update"],
        "update" if value == "force" => vec!["update", "--force"],
        "core" if value.is_empty() => vec!["config", "profile", "core"],
        "schema" if named(value) => vec![
            "schema",
            "init",
            value,
            "--description",
            value,
            "--artifacts",
            "proposal,specs,design,tasks",
            "--no-default",
            "--json",
        ],
        "fork" if named(value) => vec!["schema", "fork", "spec-driven", value, "--json"],
        "workset" if named(value) => vec!["workset", "create", value, "--member", ".", "--json"],
        "preset" if named(value) => vec!["preset", "add", value, "./openspec-presets"],
        _ => {
            return Err(
                "Choose an OpenSpec action and use a lowercase name with single hyphens.".into(),
            )
        }
    })
}

fn check_project(dir: &Path, operation: &str, name: &str) -> Result<(), String> {
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("Select a local project folder.".into());
    }
    if operation == "export" && dir.join(name).symlink_metadata().is_ok() {
        return Err("That workspace already exists. Choose another name.".into());
    }
    if operation == "register"
        && (dir.join(".openspec-store").is_symlink()
            || dir.join(".openspec-store/store.yaml").is_symlink())
    {
        return Err("The store metadata must be inside this project.".into());
    }
    let spec = dir.join("openspec");
    if operation == "init" && !spec.is_symlink() && !spec.exists() {
        return Ok(());
    }
    let root = openspec_root(dir).ok_or("Select a project with its own openspec folder.")?;
    if root.join("config.yaml").is_symlink() || root.join("schemas").is_symlink() {
        return Err("Manage linked configuration or schemas in the terminal.".into());
    }
    if matches!(operation, "schema" | "fork")
        && root.join("schemas").join(name).symlink_metadata().is_ok()
    {
        return Err("That schema already exists. Choose another name.".into());
    }
    Ok(())
}

/// The same as `check_project`, for the folder on an SSH host.
const CHECK: &str = r#"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ "$1" != init ] || [ -e openspec ] || [ -L openspec ] || exit 0
[ -d openspec ] && [ ! -L openspec ] || fail "Select a project with its own openspec folder."
[ ! -L openspec/config.yaml ] && [ ! -L openspec/schemas ] ||
    fail "Manage linked configuration or schemas in the terminal."
case $1 in
    schema|fork) [ ! -e "openspec/schemas/$2" ] && [ ! -L "openspec/schemas/$2" ] ||
        fail "That schema already exists. Choose another name." ;;
    export) [ ! -e "$2" ] && [ ! -L "$2" ] ||
        fail "That workspace already exists. Choose another name." ;;
esac
"#;

fn read_preset(dir: &Path, name: &str) -> Result<String, String> {
    let path = dir
        .join("openspec-presets/presets")
        .join(format!("{name}.yaml"));
    let file = path
        .canonicalize()
        .map_err(|_| format!("Cannot read openspec-presets/presets/{name}.yaml"))?;
    let root = dir.canonicalize().map_err(|e| e.to_string())?;
    if file
        != root
            .join("openspec-presets/presets")
            .join(format!("{name}.yaml"))
        || !file
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 128 * 1024)
    {
        return Err("Choose a local preset file of at most 128 KiB without links.".into());
    }
    std::fs::read_to_string(file).map_err(|e| e.to_string())
}

fn registration(data: &Value, id: &str, workset: bool) -> Result<Value, String> {
    let (list, key) = if workset {
        ("worksets", "name")
    } else {
        ("stores", "id")
    };
    data[list]
        .as_array()
        .and_then(|rows| rows.iter().find(|row| row[key] == id))
        .cloned()
        .ok_or_else(|| format!("Registration {id} is no longer available."))
}

fn member_arguments(stores: &Value, members: &[&str]) -> Result<Vec<String>, String> {
    let mut result = Vec::new();
    for &id in members {
        if !named(id) || members.len() > 32 {
            return Err("Choose up to 32 registered stores.".into());
        }
        let entry = registration(stores, id, false)?;
        let folder = entry["root"].as_str().ok_or("Missing store path.")?;
        let path = Path::new(folder);
        if !path.is_absolute()
            || folder.starts_with('\\')
            || folder.starts_with("//")
            || folder
                .chars()
                .any(|c| c.is_control() || r#""%&|<>^!"#.contains(c))
            || !path.is_dir()
        {
            return Err(format!("Store {id} needs a local folder."));
        }
        result.push(format!("{id}={folder}"));
    }
    Ok(result)
}

pub(super) async fn manage(cli: &OpenSpec, action: &str, value: &str) -> Result<String, String> {
    let (operation, name, confirmation) = if let Some(operation) = action.strip_prefix("preview-") {
        (operation, value, None)
    } else {
        let (name, token) = value
            .rsplit_once('#')
            .ok_or("Preview the operation first.")?;
        (action, name, Some(token))
    };
    if let Some(action) = operation.strip_prefix("external-") {
        let OpenSpec::Local { dir, .. } = cli else {
            return Err("This needs a project on this computer.".into());
        };
        check_project(dir, operation, "")?;
        let (args, detail) = stores::prepare(cli, dir, action, name).await?;
        return finish(
            cli,
            args.iter().map(String::as_str).collect(),
            detail,
            true,
            confirmation,
        )
        .await;
    }
    // Only IDs travel from the UI. Re-read the registry at confirmation so
    // changing a registration invalidates the displayed preview.
    let mut parts = name.split(',');
    let (name, members) = if operation == "workset" {
        (parts.next().unwrap_or_default(), parts.collect::<Vec<_>>())
    } else {
        (name, Vec::new())
    };
    let mut args = arguments(operation, name)?;
    let files = cli.files();
    match &files {
        ProjectFiles::Here(dir) => check_project(dir, operation, name)?,
        ProjectFiles::There(ssh) => {
            let args = ["sh", "-c", CHECK, "beadspec", operation, name];
            ssh.text(&args).await?;
        }
    }
    let member_paths = if members.is_empty() {
        Vec::new()
    } else {
        member_arguments(&cli.json(&["store", "list", "--json"]).await?, &members)?
    };
    for member in &member_paths {
        args.extend(["--member", member.as_str()]);
    }
    let detail = match operation {
        "unregister" => registration(&cli.json(&["store", "list", "--json"]).await?, name, false)?,
        "forget" => registration(&cli.json(&["workset", "list", "--json"]).await?, name, true)?,
        "workset" => json!({"additionalFolders": member_paths}),
        "export" => cli.json(&["context", "--json"]).await?,
        "update" => {
            let plan: Vec<&str> = args
                .iter()
                .copied()
                .chain(["--dry-run", "--json"])
                .collect();
            cli.json(&plan).await?
        }
        "preset" => Value::String(match &files {
            ProjectFiles::Here(dir) => read_preset(dir, name)?,
            ProjectFiles::There(ssh) => {
                let file = format!("openspec-presets/presets/{name}.yaml");
                read_there(ssh, &[&file], 128 * 1024).await?.1
            }
        }),
        "core" => {
            let config = cli.json(&["config", "list", "--json"]).await?;
            json!({"previousProfile": config["profile"], "previousWorkflows": config["workflows"]})
        }
        _ => Value::Null,
    };
    let allowed = if operation == "export" {
        detail["root"]["path"].is_string()
    } else {
        operation != "update"
            // Without a terminal nothing is asked, so the answer has to be chosen before.
            || ((detail["asks"] == false || name == "unanswered")
                && detail["failures"].as_array().is_some_and(Vec::is_empty)
                && detail["changes"].is_array())
    };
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
    fn restricts_names_tools_commands_and_destinations() {
        for value in [
            "",
            "--force",
            "../other",
            "x/y",
            "x#abc",
            "x;echo",
            "x--y",
            "x\ny",
            "https://example.org",
        ] {
            for op in ["schema", "fork", "workset", "preset"] {
                assert!(arguments(op, value).is_err());
            }
        }
        assert!(arguments("init", "all")
            .unwrap()
            .contains(&"--no-copilot-cloud"));
        assert!(arguments("init", "codex,claude,zencoder,windsurf").is_ok());
        for malformed in [
            "all,codex",
            "codex,none",
            "codex,codex",
            "codex,--force",
            "",
        ] {
            assert!(arguments("init", malformed).is_err());
        }
        assert_eq!(
            arguments("unregister", "team").unwrap(),
            ["store", "unregister", "team", "--json"]
        );
        assert_eq!(
            arguments("export", "team.code-workspace").unwrap(),
            [
                "context",
                "--code-workspace",
                "team.code-workspace",
                "--json"
            ]
        );
        for name in [
            "../team.code-workspace",
            "team",
            "--help.code-workspace",
            "team.json",
        ] {
            assert!(arguments("export", name).is_err());
        }
        assert!(arguments("remove", "team").is_err());
        assert!(arguments("update", "--force").is_err());
        assert_eq!(arguments("update", "unanswered").unwrap(), ["update"]);
        assert_eq!(arguments("update", "force").unwrap(), ["update", "--force"]);
        assert!(arguments("custom", "name").is_err());
        assert_eq!(
            arguments("preset", "quality").unwrap(),
            ["preset", "add", "quality", "./openspec-presets"]
        );
        assert_eq!(
            arguments("workset", "plan-2").unwrap(),
            ["workset", "create", "plan-2", "--member", ".", "--json"]
        );
    }

    #[test]
    fn resolves_only_registered_members_for_worksets() {
        let project = tempfile::tempdir().unwrap();
        let data = json!({"stores":[{"id":"local","root":project.path()}]});
        assert_eq!(
            member_arguments(&data, &["local"]).unwrap(),
            [format!("local={}", project.path().display())]
        );
        assert!(member_arguments(&data, &["unknown"]).is_err());
        assert!(member_arguments(&data, &["../elsewhere"]).is_err());
        assert!(registration(&data, "local", true).is_err());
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

    #[tokio::test]
    async fn rejects_stale_preset_and_never_replaces_a_schema() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("openspec/schemas/old")).unwrap();
        std::fs::write(root.join("team.code-workspace"), "existing").unwrap();
        assert!(check_project(root, "export", "team.code-workspace").is_err());
        assert!(check_project(root, "fork", "old").is_err());
        std::fs::create_dir_all(root.join("openspec-presets/presets")).unwrap();
        let file = root.join("openspec-presets/presets/lint.yaml");
        std::fs::write(&file, "schema: spec-driven").unwrap();
        let cli = OpenSpec::Local {
            program: root.join("missing"),
            dir: root.into(),
        };
        let preview = manage(&cli, "preview-preset", "lint").await.unwrap();
        let data: Value = serde_json::from_str(&preview).unwrap();
        let token = data["token"].as_str().unwrap();
        std::fs::write(file, "schema: different").unwrap();
        assert!(manage(&cli, "preset", &format!("lint#{token}"))
            .await
            .unwrap_err()
            .contains("preview changed"));
        assert!(manage(&cli, "preset", "lint").await.is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn manages_a_project_on_an_ssh_host_there() {
        use crate::commands::spec_review::remote::test_host;
        let (tmp, bin) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        crate::test_programs::write_program(
            &bin.path().join("openspec"),
            "#!/bin/sh\necho \"$*\"; mkdir -p openspec/schemas/mine\n",
        );
        let cli = OpenSpec::at(&test_host::address(bin.path(), tmp.path()), "").unwrap();
        assert!(manage(&cli, "preview-schema", "mine").await.is_err());
        for (operation, value) in [("init", "none"), ("schema", "new-one")] {
            let preview = manage(&cli, &format!("preview-{operation}"), value).await;
            let preview: Value = serde_json::from_str(&preview.unwrap()).unwrap();
            let token = preview["token"].as_str().unwrap();
            let said = manage(&cli, operation, &format!("{value}#{token}")).await;
            assert!(said.unwrap().contains("init"));
        }
        let taken = manage(&cli, "preview-schema", "mine").await.unwrap_err();
        assert!(taken.contains("already exists"), "{taken}");
    }
}
