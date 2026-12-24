//! Copies a workflow that others share, for example from a downloaded repository, into the project
//! or into the folder for all projects.
use std::path::{Path, PathBuf};

use super::planning::schema_name;
use super::program::ProjectFiles;
use super::{string, OpenSpec};
use crate::commands::spec_review::files::openspec_root;
use crate::openspec_yaml::{self as yaml, Node};

const MOST_FILES: usize = 200;
const MOST_BYTES: u64 = 5 * 1024 * 1024;

/// Where OpenSpec looks for the workflows of all projects.
fn shared_folder() -> Option<PathBuf> {
    let folder = |name: &str| {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let local = if cfg!(windows) {
        folder("LOCALAPPDATA")
    } else {
        crate::paths::home_dir().map(|home| home.join(".local/share"))
    };
    Some(folder("XDG_DATA_HOME").or(local)?.join("openspec/schemas"))
}

/// The files of the workflow, relative to its folder.
fn files(source: &Path) -> Result<Vec<PathBuf>, String> {
    let mut found = Vec::new();
    let mut size = 0;
    let mut pending = vec![PathBuf::new()];
    while let Some(dir) = pending.pop() {
        let failed = |error: std::io::Error| format!("Cannot read the folder: {error}");
        for entry in std::fs::read_dir(source.join(&dir)).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            let path = dir.join(entry.file_name());
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            let meta = entry.metadata().map_err(failed)?;
            if meta.is_dir() {
                pending.push(path);
            } else if meta.is_file() {
                size += meta.len();
                found.push(path);
            } else {
                return Err(format!(
                    "{} is a link. Copy the file instead.",
                    path.display()
                ));
            }
            if found.len() > MOST_FILES || size > MOST_BYTES {
                return Err("This folder has more than 200 files or 5 MB. Choose the folder of one workflow.".into());
            }
        }
    }
    Ok(found)
}

fn copy(source: &Path, schemas: &Path) -> Result<(String, PathBuf), String> {
    let text = std::fs::read_to_string(source.join("schema.yaml"))
        .map_err(|_| "Choose the folder of a workflow. It contains a file schema.yaml.")?;
    let name = yaml::setting(&text, "name")
        .map_err(|error| format!("Cannot read schema.yaml. {error}"))?;
    let name = name.as_ref().and_then(Node::text).unwrap_or_default();
    if !schema_name(name) {
        return Err(
            "The name in schema.yaml has to consist of letters, digits and hyphens.".into(),
        );
    }
    let files = files(source)?;
    let target = schemas.join(name);
    let failed = |error: std::io::Error| format!("Cannot copy the workflow: {error}");
    std::fs::create_dir_all(schemas).map_err(failed)?;
    std::fs::create_dir(&target).map_err(|error| match error.kind() {
        std::io::ErrorKind::AlreadyExists => {
            format!("There is a workflow “{name}” already. Nothing was copied.")
        }
        _ => failed(error),
    })?;
    let copied = files.iter().try_for_each(|file| {
        let to = target.join(file);
        std::fs::create_dir_all(to.parent().unwrap_or(&target))?;
        std::fs::copy(source.join(file), to).map(drop)
    });
    copied.map_err(|error| {
        let _ = std::fs::remove_dir_all(&target);
        failed(error)
    })?;
    Ok((name.to_owned(), target))
}

/// Returns the name of the workflow. One that OpenSpec does not accept is not kept.
pub(super) async fn import(
    cli: &OpenSpec,
    source: &Path,
    for_all_projects: bool,
) -> Result<String, String> {
    let ProjectFiles::Here(project) = cli.files() else {
        return Err("The folder is on this computer, and the project is on another one. Copy the folder to openspec/schemas there.".into());
    };
    let schemas = if for_all_projects {
        if !matches!(cli, OpenSpec::Local { .. }) {
            return Err("Copy it into the project. The folder for all projects is inside the WSL distribution.".into());
        }
        shared_folder().ok_or("The folder for all projects was not found")?
    } else {
        let root = openspec_root(&project).ok_or("This project does not use OpenSpec yet")?;
        let schemas = root.join("schemas");
        if schemas.is_symlink() {
            return Err("openspec/schemas is a link. Copy the workflow to where it points.".into());
        }
        schemas
    };
    import_into(cli, source, &schemas).await
}

async fn import_into(cli: &OpenSpec, source: &Path, schemas: &Path) -> Result<String, String> {
    let (name, target) = copy(source, schemas)?;
    let report = cli.json(&["schema", "validate", &name, "--json"]).await;
    let problem = match report {
        Ok(report) if report["valid"] == true => return Ok(name),
        Ok(report) => {
            let issues = report["issues"].as_array().into_iter().flatten();
            let issues: Vec<String> = issues.map(|issue| string(&issue["message"])).collect();
            if issues.is_empty() {
                string(&report["error"])
            } else {
                issues.join("\n")
            }
        }
        Err(error) => error,
    };
    let _ = std::fs::remove_dir_all(&target);
    Err(format!(
        "OpenSpec does not accept this workflow. It was not kept.\n{problem}"
    ))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::test_programs::write_program;

    #[tokio::test]
    async fn copies_a_workflow_that_openspec_accepts() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("downloaded");
        std::fs::create_dir_all(source.join("templates")).unwrap();
        std::fs::create_dir_all(source.join(".git")).unwrap();
        std::fs::write(source.join(".git/config"), "x").unwrap();
        std::fs::write(source.join("templates/tasks.md"), "# Tasks").unwrap();
        let program = dir.path().join("cli");
        write_program(
            &program,
            "#!/bin/sh\necho '{\"valid\":true,\"issues\":[]}'\n",
        );
        let cli = OpenSpec::Local {
            program: program.clone(),
            dir: dir.path().into(),
        };
        let schemas = dir.path().join("openspec/schemas");
        std::fs::create_dir_all(dir.path().join("openspec")).unwrap();

        let missing = import(&cli, &source, false).await.unwrap_err();
        assert!(missing.contains("schema.yaml"), "{missing}");
        std::fs::write(source.join("schema.yaml"), "name: ../x\nversion: 1\n").unwrap();
        assert!(import(&cli, &source, false).await.is_err());
        std::fs::write(source.join("schema.yaml"), "name: quick-fix\nversion: 1\n").unwrap();
        assert_eq!(import(&cli, &source, false).await.unwrap(), "quick-fix");
        assert!(schemas.join("quick-fix/templates/tasks.md").is_file());
        assert!(!schemas.join("quick-fix/.git").exists());

        let again = import(&cli, &source, false).await.unwrap_err();
        assert!(again.contains("already"), "{again}");
        assert!(schemas.join("quick-fix/schema.yaml").is_file());

        std::fs::remove_dir_all(schemas.join("quick-fix")).unwrap();
        write_program(&program, "#!/bin/sh\necho '{\"valid\":false,\"issues\":[{\"level\":\"error\",\"message\":\"No artifacts\"}]}'\nexit 1\n");
        let refused = import(&cli, &source, false).await.unwrap_err();
        assert!(refused.contains("No artifacts"), "{refused}");
        assert!(!schemas.join("quick-fix").exists());
    }
}
