//! Confirmed OpenSpec customization. No arbitrary commands or file paths cross IPC.
use super::{spawn_managed_with_limit, Duration, OpenSpec, Path, PathBuf, Value};
use crate::commands::spec_review::{files::openspec_root, hex_hash, write_atomically};
use serde::Deserialize;
use serde_json::json;
use std::fs;

const WORKFLOWS: &[&str] = &[
    "propose",
    "explore",
    "new",
    "continue",
    "apply",
    "update",
    "ff",
    "sync",
    "archive",
    "bulk-archive",
    "verify",
    "onboard",
];

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
struct Input {
    name: String,
    source: String,
    workflows: Vec<String>,
    text: String,
    original: String,
    token: String,
}

fn name(s: &str) -> bool {
    s.len() <= 64
        && s.starts_with(|c: char| c.is_ascii_alphanumeric())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn repository(s: &str) -> bool {
    let Some(rest) = s.strip_prefix("https://") else {
        return false;
    };
    let Some((host, path)) = rest.split_once('/') else {
        return false;
    };
    host.contains('.')
        && host.split('.').all(name)
        && path.len() <= 512
        && path.split('/').all(|part| part.split('.').all(name))
}

fn commands(op: &str, input: &Input) -> Result<Vec<Vec<String>>, String> {
    let n = input.name.as_str();
    let s = input.source.as_str();
    let shell = matches!(n, "bash" | "fish" | "zsh" | "powershell");
    let args = match op {
        "profile" => {
            let mut seen = std::collections::HashSet::new();
            if input.workflows.is_empty()
                || input
                    .workflows
                    .iter()
                    .any(|w| !WORKFLOWS.contains(&w.as_str()) || !seen.insert(w))
            {
                return Err("Choose one or more distinct workflows.".into());
            }
            return Ok(vec![
                vec![
                    "config".into(),
                    "set".into(),
                    "workflows".into(),
                    json!(input.workflows).to_string(),
                ],
                vec![
                    "config".into(),
                    "set".into(),
                    "profile".into(),
                    "custom".into(),
                ],
            ]);
        }
        "scope" if matches!(n, "global" | "project") => vec!["config", "set", "skillsScope", n],
        "telemetry" if matches!(n, "true" | "false") => {
            vec!["config", "set", "telemetry.enabled", n]
        }
        "store" if name(n) => vec!["config", "set", "defaultStore", n, "--string"],
        "unset" if matches!(n, "defaultStore" | "skillsScope" | "telemetry.enabled") => {
            vec!["config", "unset", n]
        }
        "completion" if shell => vec!["completion", "install", n],
        "uninstall" if shell => vec!["completion", "uninstall", n, "--yes"],
        "install" if n.is_empty() => vec!["install"],
        "install"
            if n.len() <= 32
                && n.split('.').count() == 3
                && n.split('.')
                    .all(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit())) =>
        {
            vec!["install", n]
        }
        "cloud" => vec![
            "init",
            "--tools",
            "github-copilot",
            "--copilot-cloud",
            "--scope",
            "project",
            "--no-animation",
        ],
        "configuration" | "document" => return Ok(vec![]),
        "fork" if name(n) && name(s) => vec!["schema", "fork", s, n, "--json"],
        "preset" if name(n) && repository(s) => vec!["preset", "add", n, s],
        "update" if repository(s) => vec!["preset", "update", s],
        "extract" if name(n) => vec!["preset", "extract", n, "./openspec-presets"],
        "template" if name(n) && name(s) => return Ok(vec![]),
        _ => return Err("Choose a supported action and check its inputs.".into()),
    };
    Ok(vec![args.into_iter().map(String::from).collect()])
}

fn read_local(path: &Path) -> Result<String, String> {
    let meta = path.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 256 * 1024 {
        return Err("Choose a regular file up to 256 KiB without links.".into());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

fn document(root: &Path, input: &Input, op: &str) -> Result<(PathBuf, String), String> {
    if op == "document" {
        crate::commands::spec_review::check_change_name(&input.source)?;
        if !input.name.ends_with(".md")
            || input.name.len() > 512
            || input.name.split('/').any(|part| {
                part.is_empty()
                    || part.starts_with('.')
                    || part.contains([':', '\\'])
                    || part.chars().any(char::is_control)
            })
        {
            return Err("Choose a Markdown document inside an active change.".into());
        }
        let path = root.join("changes").join(&input.source).join(&input.name);
        if path.canonicalize().ok().as_ref() != Some(&path) {
            return Err("Choose an existing document without links.".into());
        }
        return read_local(&path).map(|text| (path, text));
    }
    if op == "configuration" {
        let path = root.join("config.yaml");
        let path = if path.symlink_metadata().is_ok() {
            path
        } else {
            root.join("config.yml")
        };
        return read_local(&path).map(|text| (path, text));
    }
    if !name(&input.name) || !name(&input.source) {
        return Err("Enter a schema and template name.".into());
    }
    let path = root
        .join("schemas")
        .join(&input.source)
        .join("templates")
        .join(format!("{}.md", input.name));
    if path.canonicalize().ok().as_ref() != Some(&path) {
        return Err("Choose an existing template in this project without links.".into());
    }
    let text = read_local(&path)?;
    Ok((path, text))
}

pub(super) async fn customize(cli: &OpenSpec, action: &str, value: &str) -> Result<String, String> {
    let OpenSpec::Local { program, dir } = cli else {
        return Err("Select a local project.".into());
    };
    let root = openspec_root(dir).ok_or("Select an OpenSpec project.")?;
    if value.len() > 1024 * 1024 {
        return Err("The request is too large.".into());
    }
    let input: Input = serde_json::from_str(value).map_err(|_| "Invalid customization options.")?;
    if let Some(op @ ("configuration" | "document" | "template")) = action.strip_prefix("read-") {
        let (_, text) = document(&root, &input, op)?;
        return Ok(json!({"text": text,"original":hex_hash(text.as_bytes())}).to_string());
    }
    let op = action.strip_prefix("preview-").unwrap_or(action);
    let steps = commands(op, &input)?;
    let mut file = None;
    let detail = match op {
        "profile" | "scope" | "telemetry" | "store" | "unset" => {
            let c = cli.json(&["config", "list", "--json"]).await?;
            json!({"profile":c["profile"],"workflows":c["workflows"],"skillsScope":c["skillsScope"],"defaultStore":c["defaultStore"],"telemetryEnabled":c["telemetry"]["enabled"]})
        }
        "template" | "configuration" | "document" => {
            let (path, text) = document(&root, &input, op)?;
            if hex_hash(text.as_bytes()) != input.original
                || input.text.trim().is_empty()
                || input.text.len() > 256 * 1024
            {
                return Err("Reload the file and provide nonempty text up to 256 KiB.".into());
            }
            file = Some(path.clone());
            json!({"path":path,"before":text,"after":input.text})
        }
        "cloud" | "fork" | "extract" | "preset" | "update" => {
            for path in [
                root.join("schemas"),
                root.join("changes"),
                dir.join("openspec-presets"),
                dir.join("openspec-presets/presets"),
                dir.join("openspec-presets/schemas"),
                dir.join(".github"),
                dir.join(".github/workflows"),
            ] {
                if path.is_symlink() {
                    return Err("Manage linked project folders in the terminal.".into());
                }
            }
            let mut configs = vec![];
            for name in ["config.yaml", "config.yml"] {
                let path = root.join(name);
                if path.symlink_metadata().is_ok() {
                    configs.push(read_local(&path)?);
                }
            }
            if op == "fork"
                && root
                    .join("schemas")
                    .join(&input.name)
                    .symlink_metadata()
                    .is_ok()
            {
                return Err("Choose a new schema name.".into());
            }
            json!({"currentProjectConfiguration":configs})
        }
        _ => Value::Null,
    };
    let token = hex_hash(
        json!([program, dir, op, steps, detail])
            .to_string()
            .as_bytes(),
    );
    if action.starts_with("preview-") {
        let commands: Vec<_> = steps
            .iter()
            .map(|args| format!("openspec {}", args.join(" ")))
            .collect();
        return Ok(json!({"commands":commands,"detail":detail,"token":token}).to_string());
    }
    if token != input.token {
        return Err("Settings or inputs changed. Review the action again.".into());
    }
    if let Some(path) = file {
        write_atomically(&path, input.text.as_bytes()).map_err(|e| e.to_string())?;
        return Ok("File saved.".into());
    }
    let mut result = vec![];
    for step in steps {
        let args: Vec<_> = step.iter().map(String::as_str).collect();
        let out = spawn_managed_with_limit(
            &program.to_string_lossy(),
            &args,
            dir,
            Duration::from_secs(120),
            &[("NO_COLOR", "1"), ("GIT_TERMINAL_PROMPT", "0")],
            1024 * 1024,
        )
        .await
        .map_err(|_| "The command stopped. Check for partial changes before retrying.")?;
        if out.truncated {
            return Err("Output too large. Check the result in your terminal.".into());
        }
        let output = format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        if out.exit_code != Some(0) {
            return Err(format!(
                "Operation failed. Check for partial changes. {}",
                output.trim()
            ));
        }
        result.push(output.trim().to_owned());
    }
    Ok(result.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_commands_and_arguments() {
        let mut input = Input {
            name: "alpha".into(),
            source: "https://github.com/acme/plans".into(),
            workflows: vec!["verify".into()],
            ..Default::default()
        };
        assert_eq!(
            commands("profile", &input).unwrap()[0],
            ["config", "set", "workflows", r#"["verify"]"#]
        );
        assert!(commands("preset", &input).is_ok());
        input.workflows.push("verify".into());
        assert!(commands("profile", &input).is_err());
        for source in [
            "https://user:token@host.org/repo",
            "file:///tmp",
            "https://git.example/../tmp",
            "--force",
        ] {
            input.source = source.into();
            assert!(commands("preset", &input).is_err());
        }
        input.name = "--help".into();
        for action in [
            "fork",
            "completion",
            "unset",
            "install",
            "language",
            "template",
            "reset",
        ] {
            assert!(commands(action, &input).is_err());
        }
    }

    #[test]
    fn only_active_change_markdown_can_be_edited() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        fs::create_dir_all(root.join("changes/test")).unwrap();
        fs::write(root.join("changes/test/tasks.md"), "work").unwrap();
        let mut input = Input {
            source: "test".into(),
            name: "tasks.md".into(),
            ..Default::default()
        };
        assert_eq!(document(&root, &input, "document").unwrap().1, "work");
        for bad in [
            "../test/tasks.md",
            "/tmp/test.md",
            "tasks.md:stream",
            "config.yaml",
        ] {
            input.name = bad.into();
            assert!(document(&root, &input, "document").is_err());
        }
    }

    /// The three steps of the page, with the fields that it sends.
    #[tokio::test]
    async fn a_change_document_is_loaded_reviewed_and_saved() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("openspec/changes/add-login/tasks.md");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "- [ ] 1.1 Old").unwrap();
        let cli = OpenSpec::Local {
            program: tmp.path().join("missing"),
            dir: tmp.path().into(),
        };
        let mut input = json!({"name":"tasks.md","source":"add-login","workflows":[]});
        let file: Value = serde_json::from_str(
            &customize(&cli, "read-document", &input.to_string())
                .await
                .unwrap(),
        )
        .unwrap();
        assert_eq!(file["text"], "- [ ] 1.1 Old");
        input["text"] = "- [ ] 1.1 New".into();
        input["original"] = file["original"].clone();
        let preview = customize(&cli, "preview-document", &input.to_string())
            .await
            .unwrap();
        input["token"] = serde_json::from_str::<Value>(&preview).unwrap()["token"].clone();
        customize(&cli, "document", &input.to_string())
            .await
            .unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), "- [ ] 1.1 New");
    }

    #[tokio::test]
    async fn stale_template_does_not_replace_an_edit() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("openspec/schemas/alpha/templates");
        fs::create_dir_all(&root).unwrap();
        let path = root.join("proposal.md");
        fs::write(&path, "old").unwrap();
        let cli = OpenSpec::Local {
            program: tmp.path().join("missing"),
            dir: tmp.path().into(),
        };
        let mut input =
            json!({"source":"alpha","name":"proposal","text":"edited","original":hex_hash(b"old")});
        let preview = customize(&cli, "preview-template", &input.to_string())
            .await
            .unwrap();
        input["token"] = serde_json::from_str::<Value>(&preview).unwrap()["token"].clone();
        fs::write(&path, "elsewhere").unwrap();
        assert!(customize(&cli, "template", &input.to_string())
            .await
            .is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), "elsewhere");
    }
}
