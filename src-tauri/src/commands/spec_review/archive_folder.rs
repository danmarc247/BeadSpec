//! Deletes archived changes. Their requirements stay in the main specs.
use std::path::Path;
use std::sync::Arc;

use super::files::openspec_root;
use super::remote::RemoteFolder;
use super::{blocking, check_change_name};
use crate::db::pool::ProjectRegistry;

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize, specta::Type)]
pub struct DeletedChange {
    /// The folder below `openspec/changes/archive`.
    pub name: String,
    /// Why it is still there, or partly there.
    pub error: Option<String>,
}

const NOT_ARCHIVED: &str = "There is no such folder in the archive, or it is a link.";

fn delete(project: &Path, name: &str) -> Result<(), String> {
    check_change_name(name)?;
    let archive = openspec_root(project)
        .ok_or("This project has no openspec folder of its own")?
        .join("changes")
        .join("archive");
    // A link on the way would lead to the files of something else.
    let is_own = archive.canonicalize().ok().as_ref() == Some(&archive);
    let folder = archive.join(name);
    if !is_own || !folder.symlink_metadata().is_ok_and(|meta| meta.is_dir()) {
        return Err(NOT_ARCHIVED.into());
    }
    std::fs::remove_dir_all(&folder).map_err(|error| error.to_string())
}

/// Prints nothing for a folder that is gone, and otherwise the reason, each followed by NUL.
const SSH_DELETE: &str = r#"
for name; do
    folder=openspec/changes/archive/$name
    if [ -L openspec ] || [ -L openspec/changes ] || [ -L openspec/changes/archive ] ||
        [ -L "$folder" ] || [ ! -d "$folder" ]; then
        printf 'There is no such folder in the archive, or it is a link.'
    else
        rm -rf -- "$folder" 2>&1
    fi
    printf '\000'
done
"#;

async fn delete_there(
    remote: &RemoteFolder,
    names: Vec<String>,
) -> Result<Vec<DeletedChange>, String> {
    for name in &names {
        check_change_name(name)?;
    }
    let args: Vec<&str> = names.iter().map(String::as_str).collect();
    let output = remote.script(SSH_DELETE, &args).await?;
    let mut reasons = output.split('\0');
    Ok(names
        .into_iter()
        .map(|name| {
            let reason = reasons
                .next()
                .unwrap_or("The host did not say what happened.")
                .trim();
            DeletedChange {
                name,
                error: (!reason.is_empty()).then(|| reason.to_owned()),
            }
        })
        .collect())
}

/// Delete these folders below `openspec/changes/archive`. There is no undo.
#[tauri::command]
pub async fn delete_archived_changes(
    project_path: String,
    names: Vec<String>,
    registry: tauri::State<'_, Arc<ProjectRegistry>>,
    settings: tauri::State<'_, Arc<std::sync::Mutex<crate::settings::AppSettings>>>,
) -> Result<Vec<DeletedChange>, String> {
    crate::permissions::require_write_state(&settings, &project_path)?;
    if !registry.is_open_without_beads(&project_path).await {
        registry.get(&project_path).await?;
    }
    let folder = crate::openspec_home::folder(&project_path).await?;
    if let Some(remote) = RemoteFolder::parse(&folder)? {
        return delete_there(&remote, names).await;
    }
    blocking(move || {
        Ok(names
            .into_iter()
            .map(|name| DeletedChange {
                error: delete(Path::new(&folder), &name).err(),
                name,
            })
            .collect())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for path in [
            "archive/2026-01-02-old/specs/auth",
            "archive/2026-02-03-it's new",
            "active",
        ] {
            let folder = dir.path().join("openspec/changes").join(path);
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join("proposal.md"), "text").unwrap();
        }
        dir
    }

    #[test]
    fn deletes_only_folders_of_the_archive() {
        let dir = project();
        let changes = dir.path().join("openspec/changes");
        for name in [
            "../active",
            "..",
            "active",
            "",
            "archive",
            "2026-01-02-old/specs",
        ] {
            assert!(delete(dir.path(), name).is_err(), "{name}");
        }
        assert!(changes.join("active/proposal.md").is_file());
        delete(dir.path(), "2026-01-02-old").unwrap();
        assert!(!changes.join("archive/2026-01-02-old").exists());
        assert!(changes.join("archive/2026-02-03-it's new").is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn follows_no_links() {
        let (dir, other) = (project(), project());
        let archive = dir.path().join("openspec/changes/archive");
        let there = other.path().join("openspec/changes/archive");
        std::os::unix::fs::symlink(there.join("2026-01-02-old"), archive.join("linked")).unwrap();
        assert!(delete(dir.path(), "linked").is_err());
        std::fs::remove_dir_all(&archive).unwrap();
        std::os::unix::fs::symlink(&there, &archive).unwrap();
        assert!(delete(dir.path(), "2026-01-02-old").is_err());
        assert!(there
            .join("2026-01-02-old/specs/auth/proposal.md")
            .is_file());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn deletes_on_a_host_and_names_what_is_missing() {
        use super::super::remote::test_host;
        let (dir, bin) = (project(), tempfile::tempdir().unwrap());
        let address = test_host::address(bin.path(), dir.path());
        let remote = RemoteFolder::parse(&address).unwrap().unwrap();
        let names = ["2026-02-03-it's new", "gone"].map(str::to_owned).to_vec();
        let deleted = delete_there(&remote, names).await.unwrap();
        assert_eq!(deleted[0].error, None);
        assert_eq!(deleted[1].error.as_deref(), Some(NOT_ARCHIVED));
        let archive = dir.path().join("openspec/changes/archive");
        assert!(!archive.join("2026-02-03-it's new").exists());
        assert!(archive.join("2026-01-02-old").is_dir());
        assert!(delete_there(&remote, vec!["../active".into()])
            .await
            .is_err());
    }
}
