//! External planning roots. Paths are local folders, never executable names.
use super::{named, registration, OpenSpec};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;

pub(in crate::commands::spec_review::workflow) fn report(
    request: &str,
) -> Result<Vec<&str>, String> {
    let (store, rest) = request.split_once(':').ok_or("Missing store report.")?;
    if !named(store) {
        return Err("Invalid store ID.".into());
    }
    let mut args = match rest {
        "spec" => vec!["list", "--specs"],
        "change" => vec!["list"],
        _ => {
            let (kind, item) = rest.split_once(':').ok_or("Unknown store report.")?;
            if !matches!(kind, "spec" | "change")
                || item.len() > 255
                || !item.starts_with(|c: char| c.is_ascii_alphanumeric())
                || !item
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
            {
                return Err("Invalid store item.".into());
            }
            vec!["show", item, "--type", kind, "--no-interactive"]
        }
    };
    args.extend(["--store", store, "--json"]);
    Ok(args)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Selection {
    name: String,
    folders: Vec<String>,
    editor: String,
}

fn local(folder: &str) -> Result<&Path, String> {
    let path = Path::new(folder);
    if !path.is_absolute()
        || folder.starts_with("//")
        || folder.starts_with('\\')
        || folder
            .chars()
            .any(|c| c.is_control() || r#""%&|<>^!"#.contains(c))
        || path
            .components()
            .any(|part| matches!(part, std::path::Component::ParentDir))
        || !path.is_dir()
    {
        return Err("Choose an existing local folder.".into());
    }
    Ok(path)
}

pub(super) async fn prepare(
    cli: &OpenSpec,
    dir: &Path,
    action: &str,
    value: &str,
) -> Result<(Vec<String>, Value), String> {
    let Selection {
        name,
        folders,
        editor,
    } = serde_json::from_str(value).map_err(|_| "Invalid folder selection.")?;
    if folders.len() > 32 {
        return Err("Choose up to 32 additional folders.".into());
    }
    for path in &folders {
        local(path)?;
    }
    let mut detail = json!({"project": dir, "folders": folders});
    let args: Vec<&str> = match (action, folders.as_slice()) {
        ("setup", [parent]) if named(&name) => {
            let root = Path::new(parent).join(&name);
            if root.symlink_metadata().is_ok() {
                return Err("Choose a new store folder.".into());
            }
            detail["destination"] = json!(root);
            vec![
                "store",
                "setup",
                &name,
                "--path",
                detail["destination"].as_str().ok_or("Invalid folder.")?,
                "--no-init-git",
                "--json",
            ]
        }
        ("bind", [_]) | ("unbind", []) if name.is_empty() => {
            let local_dir = dir.join("openspec/.local");
            let binding = local_dir.join("store-checkout.yaml");
            if local_dir.is_symlink() || binding.is_symlink() {
                return Err("Manage linked store bindings in a terminal.".into());
            }
            if binding.exists() {
                if !binding
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= 65536)
                {
                    return Err("Invalid binding file.".into());
                }
                detail["currentBinding"] = json!(super::hex_hash(
                    &std::fs::read(binding).map_err(|e| e.to_string())?
                ));
            }
            let config = dir.join("openspec/config.yaml");
            let config = if config.exists() {
                config
            } else {
                dir.join("openspec/config.yml")
            };
            if config.is_symlink()
                || !config
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= 1024 * 1024)
            {
                return Err(
                    "Choose a project declaring a dedicated store in its OpenSpec configuration."
                        .into(),
                );
            }
            detail["configuration"] = json!(super::hex_hash(
                &std::fs::read(config).map_err(|e| e.to_string())?
            ));
            if let Some(folder) = folders.first() {
                vec!["store", "bind", folder, "--json"]
            } else {
                vec!["store", "unbind", "--json"]
            }
        }
        ("workset", [_, ..]) if named(&name) => {
            let mut args = vec!["workset", "create", &name, "--member", ".", "--json"];
            for path in &folders {
                if path.contains('=') {
                    return Err("OpenSpec interprets '=' as a member label.".into());
                }
                args.extend(["--member", path]);
            }
            args
        }
        ("open", []) if named(&name) && matches!(editor.as_str(), "code" | "cursor") => {
            let data = cli.json(&["workset", "list", "--json"]).await?;
            let saved = registration(&data, &name, true)?;
            let members = saved["members"]
                .as_array()
                .filter(|rows| !rows.is_empty())
                .ok_or("Missing workset members.")?;
            for member in members {
                local(member["path"].as_str().ok_or("Missing member path.")?)?;
            }
            detail["workset"] = saved;
            vec!["workset", "open", &name, "--tool", &editor]
        }
        _ => return Err("Choose a supported action and valid local folders.".into()),
    };
    let command = args.into_iter().map(str::to_owned).collect();
    Ok((command, detail))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_reads_to_the_requested_store() {
        assert_eq!(
            report("team:spec:my-plan").unwrap(),
            [
                "show",
                "my-plan",
                "--type",
                "spec",
                "--no-interactive",
                "--store",
                "team",
                "--json"
            ]
        );
        for request in [
            "--help:spec",
            "team:delete",
            "team:change:../bad",
            "team:spec:--help",
        ] {
            assert!(report(request).is_err());
        }
    }

    #[tokio::test]
    async fn store_creation_uses_a_new_folder_and_never_initializes_git() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        let cli = OpenSpec::Local {
            program: dir.join("missing"),
            dir: dir.into(),
        };
        let request = json!({"name":"team","folders":[dir],"editor":"code"}).to_string();
        let (args, _) = prepare(&cli, dir, "setup", &request).await.unwrap();
        assert_eq!(args[4], dir.join("team").to_string_lossy());
        assert_eq!(args[5], "--no-init-git");
        std::fs::create_dir(dir.join("team")).unwrap();
        assert!(prepare(&cli, dir, "setup", &request).await.is_err());
        assert!(local("//remote/folder").is_err());
    }
}
