//! Confirmed OpenSpec customization. No arbitrary commands or file paths cross IPC.
use super::program::{read_there, ProjectFiles};
use super::{OpenSpec, Path, PathBuf, Value};
use crate::commands::spec_review::files::{openspec_root, replace_there};
use crate::commands::spec_review::{hex_hash, write_atomically};
use crate::ssh::SshWorkspace;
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

/// The files that the input can mean, below `openspec/`. The first one that exists counts.
fn candidates(input: &Input, op: &str) -> Result<Vec<String>, String> {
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
        return Ok(vec![format!("changes/{}/{}", input.source, input.name)]);
    }
    if op == "configuration" {
        return Ok(vec!["config.yaml".into(), "config.yml".into()]);
    }
    if !name(&input.name) || !name(&input.source) {
        return Err("Enter a schema and template name.".into());
    }
    Ok(vec![format!(
        "schemas/{}/templates/{}.md",
        input.source, input.name
    )])
}

fn document(root: &Path, input: &Input, op: &str) -> Result<(PathBuf, String), String> {
    let paths: Vec<PathBuf> = candidates(input, op)?
        .iter()
        .map(|path| {
            path.split('/')
                .fold(root.to_owned(), |dir, part| dir.join(part))
        })
        .collect();
    let path = paths
        .iter()
        .find(|path| path.symlink_metadata().is_ok())
        .ok_or("This file does not exist in the project.")?;
    if path.canonicalize().ok().as_ref() != Some(path) {
        return Err("Choose an existing file without links.".into());
    }
    read_local(path).map(|text| (path.clone(), text))
}

/// Where a file is.
enum Target<'a> {
    Here(PathBuf),
    There(&'a SshWorkspace, String),
}

async fn open<'a>(
    files: &ProjectFiles<'a>,
    input: &Input,
    op: &str,
) -> Result<(Target<'a>, String), String> {
    match files {
        ProjectFiles::Here(dir) => {
            let (path, text) = document(&own_root(dir)?, input, op)?;
            Ok((Target::Here(path), text))
        }
        ProjectFiles::There(ssh) => {
            let paths: Vec<String> = candidates(input, op)?
                .iter()
                .map(|path| format!("openspec/{path}"))
                .collect();
            let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
            let (path, text) = read_there(ssh, &paths, 256 * 1024).await?;
            Ok((Target::There(ssh, path), text))
        }
    }
}

fn own_root(dir: &Path) -> Result<PathBuf, String> {
    openspec_root(dir).ok_or_else(|| "Select an OpenSpec project.".into())
}

const LINKABLE: [&str; 7] = [
    "openspec/schemas",
    "openspec/changes",
    "openspec-presets",
    "openspec-presets/presets",
    "openspec-presets/schemas",
    ".github",
    ".github/workflows",
];

/// Prints the project configurations, each followed by NUL. `$1` is the name of a new schema or
/// empty, and the folders that must not be links follow.
const SSH_CONFIGURATIONS: &str = r#"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ -d openspec ] && [ ! -L openspec ] || fail "Select an OpenSpec project."
[ -z "$1" ] || { [ ! -e "openspec/schemas/$1" ] && [ ! -L "openspec/schemas/$1" ]; } ||
    fail "Choose a new schema name."
shift
for folder; do [ ! -L "$folder" ] || fail "Manage linked project folders in the terminal."; done
for file in openspec/config.yaml openspec/config.yml; do
    [ -e "$file" ] || [ -L "$file" ] || continue
    [ -f "$file" ] && [ ! -L "$file" ] || fail "Choose a regular file without links."
    LC_ALL=C tr -d '\000' < "$file"; printf '\000'
done
"#;

/// The project configurations before a command that can change them.
async fn configurations(files: &ProjectFiles<'_>, new_schema: &str) -> Result<Vec<String>, String> {
    let dir = match files {
        ProjectFiles::Here(dir) => dir,
        ProjectFiles::There(ssh) => {
            let mut args = vec!["sh", "-c", SSH_CONFIGURATIONS, "beadspec", new_schema];
            args.extend(LINKABLE);
            let output = ssh.text(&args).await?;
            return Ok(output.split_terminator('\0').map(str::to_owned).collect());
        }
    };
    let root = own_root(dir)?;
    if LINKABLE.iter().any(|path| dir.join(path).is_symlink()) {
        return Err("Manage linked project folders in the terminal.".into());
    }
    if !new_schema.is_empty() {
        let schema = root.join("schemas").join(new_schema);
        if schema.symlink_metadata().is_ok() {
            return Err("Choose a new schema name.".into());
        }
    }
    ["config.yaml", "config.yml"]
        .iter()
        .map(|name| root.join(name))
        .filter(|path| path.symlink_metadata().is_ok())
        .map(|path| read_local(&path))
        .collect()
}

pub(super) async fn customize(cli: &OpenSpec, action: &str, value: &str) -> Result<String, String> {
    let files = cli.files();
    if let ProjectFiles::Here(dir) = &files {
        own_root(dir)?;
    }
    if value.len() > 1024 * 1024 {
        return Err("The request is too large.".into());
    }
    let input: Input = serde_json::from_str(value).map_err(|_| "Invalid customization options.")?;
    if let Some(op @ ("configuration" | "document" | "template")) = action.strip_prefix("read-") {
        let (_, text) = open(&files, &input, op).await?;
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
            let (target, text) = open(&files, &input, op).await?;
            if hex_hash(text.as_bytes()) != input.original
                || input.text.trim().is_empty()
                || input.text.len() > 256 * 1024
            {
                return Err("Reload the file and provide nonempty text up to 256 KiB.".into());
            }
            let path = match &target {
                Target::Here(path) => path.to_string_lossy().into_owned(),
                Target::There(_, path) => path.clone(),
            };
            let detail = json!({"path":path,"before":text,"after":input.text});
            file = Some((target, text));
            detail
        }
        "cloud" | "fork" | "extract" | "preset" | "update" => {
            let new_schema = if op == "fork" { &input.name } else { "" };
            json!({"currentProjectConfiguration": configurations(&files, new_schema).await?})
        }
        _ => Value::Null,
    };
    let token = hex_hash(
        json!([cli.place(), op, steps, detail])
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
    if let Some((target, before)) = file {
        match target {
            Target::There(ssh, path) => {
                if !replace_there(ssh, &path, &before, &input.text).await? {
                    return Err("The file changed. Review the action again.".into());
                }
            }
            Target::Here(path) => {
                write_atomically(&path, input.text.as_bytes()).map_err(|e| e.to_string())?;
            }
        }
        return Ok("File saved.".into());
    }
    let mut result = vec![];
    for step in steps {
        let args: Vec<_> = step.iter().map(String::as_str).collect();
        let out = cli.output(&args).await?;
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

    #[cfg(unix)]
    #[tokio::test]
    async fn a_configuration_on_an_ssh_host_is_edited_there() {
        use crate::commands::spec_review::remote::test_host;
        let (tmp, bin) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let config = tmp.path().join("openspec/config.yml");
        fs::create_dir_all(config.parent().unwrap()).unwrap();
        fs::write(&config, "old").unwrap();
        let cli = OpenSpec::at(&test_host::address(bin.path(), tmp.path()), "").unwrap();
        let read = customize(&cli, "read-configuration", "{}").await.unwrap();
        let mut input: Value = serde_json::from_str(&read).unwrap();
        assert_eq!(input["text"], "old");
        input["text"] = json!("new");
        let preview = customize(&cli, "preview-configuration", &input.to_string())
            .await
            .unwrap();
        input["token"] = serde_json::from_str::<Value>(&preview).unwrap()["token"].clone();
        customize(&cli, "configuration", &input.to_string())
            .await
            .unwrap();
        assert_eq!(fs::read_to_string(&config).unwrap(), "new");

        let fork = json!({"name":"mine","source":"spec-driven"}).to_string();
        let preview = customize(&cli, "preview-fork", &fork).await.unwrap();
        assert!(
            preview.contains(r#""currentProjectConfiguration":["new"]"#),
            "{preview}"
        );
        fs::remove_file(&config).unwrap();
        std::os::unix::fs::symlink("/etc/hostname", &config).unwrap();
        assert!(customize(&cli, "read-configuration", "{}").await.is_err());
        assert!(customize(&cli, "preview-fork", &fork).await.is_err());
    }
}
