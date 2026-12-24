//! Reads a pack from a folder on this computer: its own folder, or the download that all cities
//! share. Nothing of it is run, and links are not followed.
use super::git::{File, Files};
use super::source::{is_remote, repository};
use std::io;
use std::path::{Path, PathBuf};

const MAX_FILES: usize = 5_000;
const MAX_BYTES: u64 = 50 * 1024 * 1024;

/// The folder with the files that Gas City uses, if they are on this computer.
pub(super) fn folder_of(source: &str, commit: &str, gc_home: Option<&Path>) -> Option<PathBuf> {
    let folder = if is_remote(source) {
        let (url, folder) = repository(source);
        let name = super::inventory::hex(format!("{url}{commit}").as_bytes());
        let download = gc_home?.join("cache").join("repos").join(name);
        if folder.is_empty() {
            download
        } else {
            download.join(folder)
        }
    } else {
        PathBuf::from(source)
    };
    folder.join("pack.toml").is_file().then_some(folder)
}

pub(super) fn read(folder: &Path) -> io::Result<Files> {
    let mut files = Files::new();
    add(folder, "", &mut files, &mut (MAX_FILES, MAX_BYTES))?;
    Ok(files)
}

fn add(folder: &Path, inside: &str, files: &mut Files, left: &mut (usize, u64)) -> io::Result<()> {
    for entry in std::fs::read_dir(folder)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        let about = entry.metadata()?;
        let path = entry.path();
        let name = format!("{inside}{name}");
        if about.is_dir() {
            add(&path, &format!("{name}/"), files, left)?;
            continue;
        }
        let (count, bytes) = left;
        if *count == 0 || *bytes < about.len() {
            return Err(io::Error::other("The pack has too many or too large files"));
        }
        *count -= 1;
        *bytes -= about.len();
        let file = if about.is_symlink() {
            let target = std::fs::read_link(&path)?;
            File {
                mode: "120000".into(),
                content: target.to_string_lossy().into_owned().into_bytes(),
            }
        } else if about.is_file() {
            File {
                mode: mode(&about).into(),
                content: std::fs::read(&path)?,
            }
        } else {
            continue;
        };
        files.insert(name, file);
    }
    Ok(())
}

#[cfg(unix)]
fn mode(about: &std::fs::Metadata) -> &'static str {
    use std::os::unix::fs::PermissionsExt;
    if about.permissions().mode() & 0o100 == 0 {
        "100644"
    } else {
        "100755"
    }
}

#[cfg(not(unix))]
fn mode(_: &std::fs::Metadata) -> &'static str {
    "100644"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_download_of_gas_city_is_found_by_address_and_commit() {
        let home = tempfile::tempdir().unwrap();
        let commit = "8a8ad3614b86742a3d0c6fff363c71316dc6df6f";
        let find = |source: &str| folder_of(source, commit, Some(home.path()));
        assert_eq!(find("file:///srv/packs//tools/hi"), None);
        // The name that gc 1.5.3 gives to this address and commit.
        let name = "0a6a0d010629f2621e462612933ccbb1266f18da11cda64bf57637bd7d6c1864";
        let folder = home.path().join("cache/repos").join(name).join("tools/hi");
        std::fs::create_dir_all(folder.join("commands")).unwrap();
        std::fs::create_dir_all(folder.join(".git")).unwrap();
        std::fs::write(folder.join(".git/config"), "").unwrap();
        std::fs::write(folder.join("pack.toml"), "[pack]").unwrap();
        std::fs::write(folder.join("commands/run.sh"), "echo").unwrap();
        assert_eq!(find("file:///srv/packs//tools/hi"), Some(folder.clone()));
        assert_eq!(find("file:///srv/packs//other"), None);
        assert_eq!(
            folder_of(&folder.to_string_lossy(), "", None),
            Some(folder.clone())
        );
        let files = read(&folder).unwrap();
        let names: Vec<_> = files.keys().map(String::as_str).collect();
        assert_eq!(names, ["commands/run.sh", "pack.toml"]);
        assert_eq!(files["pack.toml"].mode, "100644");
    }

    #[cfg(unix)]
    #[test]
    fn links_are_not_followed() {
        let folder = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink("/etc", folder.path().join("away")).unwrap();
        let files = read(folder.path()).unwrap();
        assert_eq!(files["away"].mode, "120000");
        assert_eq!(files["away"].content, b"/etc");
    }
}
