//! Where a pack may come from, by the rules of `gc import add` in Gas City 1.5.3.
use std::path::{Path, PathBuf};

const REMOTE: [&str; 6] = [
    "git@",
    "ssh://",
    "https://",
    "http://",
    "file://",
    "github.com/",
];

/// The words of git and of Gas City when a server refuses an unknown visitor. A private
/// repository on GitHub does not exist for one.
const NO_ACCESS: [&str; 11] = [
    "authentication required for",
    "authentication failed for",
    "Authentication failed for",
    "could not read Username",
    "could not read Password",
    "terminal prompts disabled",
    "returned error: 401",
    "returned error: 403",
    "Permission denied (publickey",
    "Host key verification failed",
    "Repository not found",
];

pub(super) fn is_remote(source: &str) -> bool {
    REMOTE.iter().any(|start| source.starts_with(start))
}

pub(super) fn needs_access(message: &str) -> bool {
    NO_ACCESS.iter().any(|words| message.contains(words))
}

/// Refuses what `gc` would refuse, and everything with a password or token in it: the address
/// is written into the settings of the city.
pub(super) fn check(source: &str) -> Result<(), String> {
    let bad = |reason: &str| Err(reason.to_owned());
    if source.is_empty() || source.starts_with('-') || source.chars().any(char::is_control) {
        return bad("This address of a pack cannot be used");
    }
    if !is_remote(source) {
        if source.contains("://") || source.contains("::") {
            return bad("Gas City takes addresses with https, http, ssh or file, and folders");
        }
        return match Path::new(source).is_absolute() {
            true => Ok(()),
            false => bad("The folder of the pack needs its full path"),
        };
    }
    if source.contains(char::is_whitespace) {
        return bad("The address has a space in it");
    }
    if source.contains('#') {
        return bad("Leave out the part after #. A version has its own field");
    }
    if source.contains('?') {
        return bad("Leave out the part after ?. Access data belongs into the access list");
    }
    let (scheme, rest) = source.split_once("://").unwrap_or(("", source));
    let host = rest.split('/').next().unwrap_or_default();
    let secret = match host.rsplit_once('@') {
        Some((user, _)) => scheme != "ssh" && !scheme.is_empty() || user.contains(':'),
        None => false,
    };
    if secret {
        return bad("Leave out the user name and password. They belong into the access list");
    }
    if scheme == "file" && !rest.starts_with('/') {
        return bad("A file address starts with file:/// and the full path");
    }
    if source.split('/').any(|part| part == "..") {
        return bad("The address must not contain ..");
    }
    Ok(())
}

/// A folder with its full path, because the change is first tried in a copy of the city. `~/` is
/// the home folder and `//` the folder of the city, as in Gas City.
pub(super) fn resolve(source: &str, city: &Path, home: Option<PathBuf>) -> Result<String, String> {
    let source = source.trim();
    if is_remote(source)
        || source.starts_with('-')
        || source.contains("::")
        || source.contains("://")
    {
        return Ok(source.to_owned());
    }
    if source.is_empty() {
        return Err("Enter the address or the folder of the pack".into());
    }
    let folder = if let Some(rest) = source.strip_prefix("~/") {
        home.ok_or("The home folder is not known")?.join(rest)
    } else if let Some(rest) = source.strip_prefix("//") {
        city.join(rest)
    } else {
        city.join(source)
    };
    if !folder.join("pack.toml").is_file() {
        return Err(format!("There is no pack.toml in {}", folder.display()));
    }
    let folder = dunce::canonicalize(&folder).map_err(|error| error.to_string())?;
    Ok(folder.to_string_lossy().into_owned())
}

/// The address that Gas City gives to git, and the folder in the repository.
pub(super) fn repository(source: &str) -> (String, String) {
    let source = source.split('#').next().unwrap_or_default();
    let (scheme, rest) = match source.split_once("://") {
        Some((scheme, rest)) => (format!("{scheme}://"), rest),
        None => (String::new(), source),
    };
    let parts: Vec<&str> = rest.splitn(6, '/').collect();
    if let ["github.com", owner, name, mode @ ("tree" | "blob"), _, folder @ ..] = &parts[..] {
        let folder = folder.first().map_or("", |folder| folder.trim_matches('/'));
        let folder = match *mode {
            "blob" if folder == "pack.toml" => "",
            "blob" => folder.strip_suffix("/pack.toml").unwrap_or(folder),
            _ => folder,
        };
        let url = format!("{scheme}github.com/{owner}/{name}.git");
        return (url, folder.to_owned());
    }
    let (clone, folder) = rest.split_once("//").unwrap_or((rest, ""));
    let scheme = if scheme.is_empty() && clone.starts_with("github.com/") {
        "https://"
    } else {
        &scheme
    };
    let url = format!("{scheme}{clone}");
    (
        url.trim_end_matches('/').to_owned(),
        folder.trim_matches('/').to_owned(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_source_of_gas_city_is_taken_and_none_with_a_secret() {
        for source in [
            "https://github.com/demo/tide-packs/tree/main/tide-review",
            "https://git.example.org/team/packs.git//review",
            "http://git.example.org/team/packs.git",
            "ssh://git@git.example.org:2222/team/packs.git//review",
            "git@git.example.org:team/packs.git",
            "github.com/demo/tide-packs",
            "file:///srv/packs//review",
        ] {
            assert_eq!(check(source), Ok(()), "{source}");
        }
        for source in [
            "",
            "--help",
            "ext::sh -c x",
            "ftp://example.org/a",
            "packs/review",
            "https://me:secret@example.org/a",
            "https://token@example.org/a",
            "ssh://git:secret@example.org/a",
            "https://example.org/a?token=secret",
            "https://example.org/a#v1",
            "https://example.org/a b",
            "https://example.org/a//../b",
            "file://share/packs",
            "https://example.org/a\nb",
        ] {
            assert!(check(source).is_err(), "{source}");
        }
    }

    #[test]
    fn a_folder_gets_its_full_path_and_needs_a_pack() {
        let temp = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        for folder in ["town/packs/one", "home/two", "three"] {
            std::fs::create_dir_all(root.join(folder)).unwrap();
            std::fs::write(root.join(folder).join("pack.toml"), "").unwrap();
        }
        let town = root.join("town");
        let resolve = |source: &str| resolve(source, &town, Some(root.join("home")));
        for (source, folder) in [
            ("//packs/one", "town/packs/one"),
            ("packs/one", "town/packs/one"),
            ("~/two", "home/two"),
            ("../three", "three"),
        ] {
            // Compared as paths, because Windows has two separators.
            assert_eq!(resolve(source).map(PathBuf::from), Ok(root.join(folder)));
        }
        assert!(resolve("packs").unwrap_err().contains("no pack.toml"));
        assert!(resolve(" ").is_err());
        let remote = "git@git.example.org:team/packs.git";
        assert_eq!(resolve(remote).as_deref(), Ok(remote));
    }

    #[test]
    fn the_repository_is_the_one_that_gas_city_downloads() {
        for (source, url, folder) in [
            (
                "https://github.com/demo/packs/tree/main/a/b",
                "https://github.com/demo/packs.git",
                "a/b",
            ),
            (
                "github.com/demo/packs/blob/main/a/pack.toml",
                "github.com/demo/packs.git",
                "a",
            ),
            ("github.com/demo/packs", "https://github.com/demo/packs", ""),
            (
                "ssh://git@example.org/packs.git//a/",
                "ssh://git@example.org/packs.git",
                "a",
            ),
            ("file:///srv/packs//a", "file:///srv/packs", "a"),
            ("git@example.org:packs.git", "git@example.org:packs.git", ""),
        ] {
            assert_eq!(repository(source), (url.into(), folder.into()), "{source}");
        }
    }
}
