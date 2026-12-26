//! Browser inventory of a host-approved city. Never resolve rig paths, load
//! provider settings, consult the global registry, or start a supervisor.
use super::api::ScopedProject;
use super::{api::scoped_project, ServerContext};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use std::io::Read;
use std::path::Path;

const MAX_CONFIG: u64 = 512 * 1024;
const UNAVAILABLE: &str = "Cannot read a local city.toml in this project.";

pub(super) async fn overview(ctx: &ServerContext, args: Value) -> Result<Value, String> {
    let path = scoped_project(ctx, &args).await?;
    tokio::task::spawn_blocking(move || read_project_city(&path))
        .await
        .map_err(|_| UNAVAILABLE.to_owned())?
}

fn read_project_city(project: &ScopedProject) -> Result<Value, String> {
    let root = Path::new(&project.path);
    #[cfg(unix)]
    let file =
        super::git::local::child(&project.directory, "city.toml", false).ok_or(UNAVAILABLE)?;
    #[cfg(not(unix))]
    let file = {
        let path = root.join("city.toml");
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            options.custom_flags(0x00200000); // FILE_FLAG_OPEN_REPARSE_POINT
        }
        if !path.symlink_metadata().is_ok_and(|m| m.is_file()) {
            return Err(UNAVAILABLE.into());
        }
        options.open(path).map_err(|_| UNAVAILABLE)?
    };
    let meta = file.metadata().map_err(|_| UNAVAILABLE)?;
    if !meta.is_file() || meta.len() > MAX_CONFIG {
        return Err(UNAVAILABLE.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink() != 1 {
            return Err(UNAVAILABLE.into());
        }
    }
    let mut text = String::new();
    file.take(MAX_CONFIG + 1)
        .read_to_string(&mut text)
        .map_err(|_| UNAVAILABLE)?;
    if text.len() as u64 > MAX_CONFIG {
        return Err(UNAVAILABLE.into());
    }
    // A parse error can quote commands, prompts and credentials. Do not return it.
    let config: toml::Table =
        toml::from_str(&text).map_err(|_| "Check the syntax of city.toml.")?;
    let workspace = config.get("workspace");
    let name = workspace
        .and_then(|w| w.get("name"))
        .and_then(toml::Value::as_str)
        .and_then(display_name)
        .or_else(|| root.file_name()?.to_str())
        .unwrap_or("Gas City");
    let agents = config.get("agents");
    let agents = agents.and_then(|a| a.get("list")).or(agents);
    let mut providers: BTreeSet<_> = config
        .get("providers")
        .and_then(toml::Value::as_table)
        .into_iter()
        .flatten()
        .filter(|(_, entry)| entry.is_table())
        .filter_map(|(name, _)| display_name(name))
        .collect();
    if let Some(provider) = workspace
        .and_then(|w| w.get("provider"))
        .and_then(toml::Value::as_str)
        .and_then(display_name)
    {
        providers.insert(provider);
    }
    Ok(json!({
        "name": name,
        "agents": names(agents),
        "rigs": names(config.get("rigs")),
        "providers": providers,
    }))
}

fn display_name(name: &str) -> Option<&str> {
    let name = name.trim();
    (!name.is_empty()
        && name.len() <= 128
        && !name.chars().any(char::is_control)
        && !name.contains(['/', '\\', ':', '=']))
    .then_some(name)
}

fn names(items: Option<&toml::Value>) -> BTreeSet<&str> {
    items
        .and_then(toml::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|row| row.get("name")?.as_str().and_then(display_name))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn read_city(root: &Path) -> Result<Value, String> {
        read_project_city(&ScopedProject {
            path: root.to_string_lossy().into_owned(),
            #[cfg(unix)]
            directory: fs::File::open(root).unwrap(),
        })
    }

    #[cfg(unix)]
    #[test]
    fn replacing_the_directory_cannot_redirect_a_read() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("project");
        fs::create_dir(&root).unwrap();
        let project = ScopedProject {
            path: root.to_string_lossy().into_owned(),
            directory: fs::File::open(&root).unwrap(),
        };
        fs::rename(&root, temp.path().join("old")).unwrap();
        fs::create_dir(&root).unwrap();
        fs::write(root.join("city.toml"), "[workspace]\nname = 'private'").unwrap();
        assert!(read_project_city(&project).is_err());
    }

    #[test]
    fn only_projects_public_names_from_city_configuration() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("city.toml");
        fs::write(
            &file,
            r#"
[workspace]
name = "Harbor"
provider = "local"
[providers.local]
command = "/private/tool"
env.TOKEN = "private-token"
[[agents.list]]
name = "Planner"
prompt = "private prompt"
[[rigs]]
name = "Dock"
path = "/private/project"
"#,
        )
        .unwrap();
        assert_eq!(
            read_city(dir.path()).unwrap(),
            json!({
                "name":"Harbor","rigs":["Dock"],"agents":["Planner"],"providers":["local"]
            })
        );
        fs::write(&file, "token = private-token").unwrap();
        assert!(!read_city(dir.path()).unwrap_err().contains("private-token"));
        fs::write(&file, vec![b' '; MAX_CONFIG as usize + 1]).unwrap();
        assert!(read_city(dir.path()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_linked_configuration() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("other.toml");
        let file = dir.path().join("city.toml");
        fs::write(&source, "[workspace]\nname = 'private'").unwrap();
        std::os::unix::fs::symlink(&source, &file).unwrap();
        assert!(read_city(dir.path()).is_err());
        fs::remove_file(&file).unwrap();
        fs::hard_link(&source, &file).unwrap();
        assert!(read_city(dir.path()).is_err());
    }
}
