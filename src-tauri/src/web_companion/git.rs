//! Browser-only Git identity. Never invoke Git, load its config, follow a
//! worktree pointer or expose remotes, subjects, authors or working tree paths.
use super::ServerContext;
use serde_json::Value;

pub(super) async fn summary(ctx: &ServerContext, args: Value) -> Result<Value, String> {
    let root = super::api::scoped_project(ctx, &args).await?;
    #[cfg(unix)]
    {
        tokio::task::spawn_blocking(move || local::read(&root.directory).unwrap_or(Value::Null))
            .await
            .map_err(|_| "Cannot read Git information.".to_owned())
    }
    #[cfg(not(unix))]
    {
        let _ = root;
        Ok(Value::Null)
    }
}

#[cfg(unix)]
pub(super) mod local {
    use serde_json::{json, Value};
    use std::ffi::CString;
    use std::fs::File;
    use std::io::Read;
    use std::os::fd::{AsRawFd, FromRawFd};
    use std::os::unix::fs::MetadataExt;

    const PACKED_LIMIT: u64 = 1024 * 1024;

    // Pin each directory while opening its child. A canonicalize-then-open
    // check would still let a checkout swap a directory for a symlink.
    pub(in crate::web_companion) fn child(
        parent: &File,
        name: &str,
        directory: bool,
    ) -> Option<File> {
        if matches!(name, "" | "." | "..") || name.contains('/') {
            return None;
        }
        let name = CString::new(name).ok()?;
        let mut flags =
            libc::O_RDONLY | libc::O_CLOEXEC | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY;
        if directory {
            flags |= libc::O_DIRECTORY;
        }
        // SAFETY: parent and the NUL-terminated name live through openat.
        let fd = unsafe { libc::openat(parent.as_raw_fd(), name.as_ptr(), flags) };
        if fd < 0 {
            return None;
        }
        // SAFETY: openat returned a new descriptor owned only by this File.
        Some(unsafe { File::from_raw_fd(fd) })
    }

    fn text(parent: &File, name: &str, limit: u64) -> Option<String> {
        let file = child(parent, name, false)?;
        let metadata = file.metadata().ok()?;
        if !metadata.is_file() || metadata.nlink() != 1 || metadata.len() > limit {
            return None;
        }
        let mut buffer = String::new();
        file.take(limit + 1).read_to_string(&mut buffer).ok()?;
        (buffer.len() as u64 <= limit).then_some(buffer)
    }

    fn short_id(raw: &str) -> Option<&str> {
        let hash = raw.trim_end_matches(['\r', '\n']);
        (matches!(hash.len(), 40 | 64) && hash.bytes().all(|c| c.is_ascii_hexdigit()))
            .then(|| &hash[..12])
    }

    fn loose(git: &File, reference: &str) -> Option<String> {
        let (directories, name) = reference.rsplit_once('/')?;
        let mut parent = git.try_clone().ok()?;
        for component in directories.split('/') {
            parent = child(&parent, component, true)?;
        }
        text(&parent, name, 80)
    }

    pub(super) fn read(project: &File) -> Option<Value> {
        let git = child(project, ".git", true)?;
        let head = text(&git, "HEAD", 1024)?;
        if let Some(commit) = short_id(&head) {
            return Some(json!({"branch": null, "commit": commit}));
        }
        let reference = head.trim_end_matches(['\r', '\n']).strip_prefix("ref: ")?;
        let branch = reference.strip_prefix("refs/heads/")?;
        if branch.len() > 255
            || branch.split('/').count() > 16
            || branch
                .split('/')
                .any(|s| s.is_empty() || s.starts_with('.') || s.ends_with(".lock"))
            || branch.contains("..")
            || branch.contains("@{")
            || branch.ends_with('.')
            || branch.chars().any(|c| {
                c.is_control()
                    || c.is_whitespace()
                    || "~^:?*[\\".contains(c)
                    || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
            })
        {
            return None;
        }
        let commit = match loose(&git, reference) {
            Some(id) => short_id(&id).map(str::to_owned),
            None => text(&git, "packed-refs", PACKED_LIMIT).and_then(|packed| {
                packed.lines().find_map(|line| {
                    let (hash, name) = line.split_once(' ')?;
                    if name != reference {
                        return None;
                    }
                    short_id(hash).map(str::to_owned)
                })
            }),
        };
        Some(json!({"branch": branch, "commit": commit}))
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::{fs, os::unix::fs::symlink};

        const HASH: &str = "0123456789abcdef0123456789abcdef01234567";

        #[test]
        fn unborn_loose_packed_and_detached_heads() {
            let temp = tempfile::tempdir().unwrap();
            let root = &File::open(temp.path()).unwrap();
            let git = temp.path().join(".git");
            fs::create_dir_all(git.join("refs/heads/topic")).unwrap();
            fs::write(git.join("HEAD"), "ref: refs/heads/topic/one\n").unwrap();
            assert_eq!(
                read(root),
                Some(json!({"branch":"topic/one", "commit":null}))
            );
            fs::write(
                git.join("packed-refs"),
                format!("{HASH} refs/heads/topic/one-more\n{HASH} refs/heads/topic/one\n"),
            )
            .unwrap();
            assert_eq!(read(root).unwrap()["commit"], "0123456789ab");
            fs::write(git.join("refs/heads/topic/one"), "a".repeat(64)).unwrap();
            assert_eq!(read(root).unwrap()["commit"], "aaaaaaaaaaaa");
            fs::write(git.join("HEAD"), HASH).unwrap();
            assert_eq!(
                read(root),
                Some(json!({"branch":null, "commit":"0123456789ab"}))
            );
        }

        #[test]
        fn no_redirects_traversal_or_unbounded_reads() {
            let temp = tempfile::tempdir().unwrap();
            let root = &File::open(temp.path()).unwrap();
            let git = temp.path().join(".git");
            let outside = tempfile::tempdir().unwrap();
            fs::write(outside.path().join("HEAD"), HASH).unwrap();
            symlink(outside.path(), &git).unwrap();
            assert_eq!(read(root), None);
            fs::remove_file(&git).unwrap();
            fs::write(&git, format!("gitdir: {}", outside.path().display())).unwrap();
            assert_eq!(read(root), None);
            fs::remove_file(&git).unwrap();
            fs::create_dir_all(git.join("refs")).unwrap();
            symlink(outside.path(), git.join("refs/heads")).unwrap();
            fs::write(git.join("HEAD"), "ref: refs/heads/HEAD").unwrap();
            fs::write(
                git.join("packed-refs"),
                format!(
                    "{HASH} refs/heads/HEAD\n{}",
                    "x".repeat(PACKED_LIMIT as usize)
                ),
            )
            .unwrap();
            assert!(read(root).unwrap()["commit"].is_null());
            for input in [
                "ref: refs/heads/../../config",
                "ref: refs/heads/line\nbreak",
                "ref: refs/remotes/origin/main",
                "ref: refs/heads/abc\u{202e}def",
                "password",
            ] {
                fs::write(git.join("HEAD"), input).unwrap();
                assert_eq!(read(root), None);
            }
            fs::remove_file(git.join("HEAD")).unwrap();
            symlink(outside.path().join("HEAD"), git.join("HEAD")).unwrap();
            assert_eq!(read(root), None);
        }
    }
}
