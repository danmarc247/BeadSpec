//! Confirmed OpenSpec customization. No arbitrary commands or file paths cross IPC.
use super::program::ProjectFiles;
use super::{OpenSpec, Path, PathBuf, Value};
use crate::commands::spec_review::files::openspec_root;
use crate::commands::spec_review::hex_hash;
use serde::Deserialize;
use serde_json::json;
use std::fs;

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
struct Input {
    name: String,
    source: String,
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
    let args = match op {
        "preset" if name(n) && repository(s) => vec!["preset", "add", n, s],
        "update" if repository(s) => vec!["preset", "update", s],
        "extract" if name(n) => vec!["preset", "extract", n, "./openspec-presets"],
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

fn own_root(dir: &Path) -> Result<PathBuf, String> {
    openspec_root(dir).ok_or_else(|| "Select an OpenSpec project.".into())
}

const LINKABLE: [&str; 5] = [
    "openspec/schemas",
    "openspec/changes",
    "openspec-presets",
    "openspec-presets/presets",
    "openspec-presets/schemas",
];

/// Prints the project configurations, each followed by NUL. The arguments are folders that must
/// not be links.
const SSH_CONFIGURATIONS: &str = r#"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ -d openspec ] && [ ! -L openspec ] || fail "Select an OpenSpec project."
for folder; do [ ! -L "$folder" ] || fail "Manage linked project folders in the terminal."; done
for file in openspec/config.yaml openspec/config.yml; do
    [ -e "$file" ] || [ -L "$file" ] || continue
    [ -f "$file" ] && [ ! -L "$file" ] || fail "Choose a regular file without links."
    LC_ALL=C tr -d '\000' < "$file"; printf '\000'
done
"#;

/// The project configurations before a command that can change them.
async fn configurations(files: &ProjectFiles<'_>) -> Result<Vec<String>, String> {
    let dir = match files {
        ProjectFiles::Here(dir) => dir,
        ProjectFiles::There(ssh) => {
            let mut args = vec!["sh", "-c", SSH_CONFIGURATIONS, "beadspec"];
            args.extend(LINKABLE);
            let output = ssh.text(&args).await?;
            return Ok(output.split_terminator('\0').map(str::to_owned).collect());
        }
    };
    let root = own_root(dir)?;
    if LINKABLE.iter().any(|path| dir.join(path).is_symlink()) {
        return Err("Manage linked project folders in the terminal.".into());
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
    let op = action.strip_prefix("preview-").unwrap_or(action);
    let steps = commands(op, &input)?;
    let detail = match op {
        "extract" | "preset" | "update" => {
            json!({"currentProjectConfiguration": configurations(&files).await?})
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
            ..Default::default()
        };
        assert!(commands("preset", &input).is_ok());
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
        for action in ["fork", "extract", "reset"] {
            assert!(commands(action, &input).is_err());
        }
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_command_that_changes_the_configuration_shows_it_first() {
        use crate::commands::spec_review::remote::test_host;
        let (tmp, bin) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let config = tmp.path().join("openspec/config.yml");
        fs::create_dir_all(config.parent().unwrap()).unwrap();
        let here = OpenSpec::Local {
            program: bin.path().join("openspec"),
            dir: tmp.path().into(),
        };
        let there = OpenSpec::at(&test_host::address(bin.path(), tmp.path()), "").unwrap();
        let input = json!({"name":"mine"}).to_string();
        for cli in [here, there] {
            fs::write(&config, "schema: a").unwrap();
            let preview = customize(&cli, "preview-extract", &input).await.unwrap();
            assert!(
                preview.contains(r#""currentProjectConfiguration":["schema: a"]"#),
                "{preview}"
            );
            fs::remove_file(&config).unwrap();
            std::os::unix::fs::symlink("/etc/hostname", &config).unwrap();
            assert!(customize(&cli, "preview-extract", &input).await.is_err());
            fs::remove_file(&config).unwrap();
        }
    }
}
