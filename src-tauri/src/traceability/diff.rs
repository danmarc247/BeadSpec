//! Reads what a commit changed, and turns git's patch text into lines with numbers.
use super::matching::is_commit_hash;
use super::workspace::readable;
use super::{ChangedFile, CommitFiles, DiffHunk, DiffLine, FilePatch, FileStatus, LineKind};
use super::{TraceError, Workspace};
use std::collections::HashMap;

pub(super) const MAX_FILES: usize = 500;
/// Lines shown per file, with context.
pub(super) const MAX_FILE_LINES: u32 = 2_000;
const MAX_LINE_CHARS: usize = 1_000;
const LIST_LIMIT: usize = 8 * 1024 * 1024;
const PATCH_LIMIT: usize = 4 * 1024 * 1024;

/// How every diff is made. Merges are compared with the branch they were merged into.
/// `--no-ext-diff` and `--no-textconv` keep git from starting programs that the project or
/// the user configured, and `-O/dev/null` from reading a file that sorts the output.
const SHOW: &[&str] = &[
    "show",
    "--format=",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "-O/dev/null",
    "--ignore-submodules=none",
    "-m",
    "--first-parent",
    "-M",
    "--submodule=short",
    "--src-prefix=a/",
    "--dst-prefix=b/",
];

pub(crate) async fn commit_files(
    workspace: &Workspace,
    hash: &str,
) -> Result<CommitFiles, TraceError> {
    if !is_commit_hash(hash) {
        return Err(TraceError::invalid("commit"));
    }
    let mut args = SHOW.to_vec();
    args.extend(["--raw", "--numstat", "-z", hash, "--"]);
    let output = workspace.git(&args, LIST_LIMIT).await?;
    let mut files = parse_file_list(&readable(&output.stdout));
    let total = files.len() as u32;
    files.truncate(MAX_FILES);
    Ok(CommitFiles {
        files,
        total,
        incomplete: output.truncated,
    })
}

pub(crate) async fn commit_file_patch(
    workspace: &Workspace,
    hash: &str,
    path: &str,
    old_path: Option<&str>,
) -> Result<FilePatch, TraceError> {
    if !is_commit_hash(hash) {
        return Err(TraceError::invalid("commit"));
    }
    if [Some(path), old_path]
        .into_iter()
        .flatten()
        .any(|path| path.is_empty() || path.contains('\0'))
    {
        return Err(TraceError::invalid("file path"));
    }
    // From the top of the repository, which can be above the project folder.
    let literal = |path: &str| format!(":(top,literal){path}");
    let paths: Vec<String> = [Some(path), old_path]
        .into_iter()
        .flatten()
        .map(literal)
        .collect();
    let unreadable = [Some(path), old_path].into_iter().flatten();
    let unreadable = unreadable.filter_map(pattern_of_bytes);
    let paths: Vec<String> = paths.into_iter().chain(unreadable).collect();
    // Quoted names keep bytes that are not UTF-8.
    let mut args = vec!["-c", "core.quotepath=on"];
    args.extend(SHOW);
    args.extend(["--patch", "--unified=3", "--inter-hunk-context=0"]);
    args.extend([hash, "--"]);
    args.extend(paths.iter().map(String::as_str));
    let output = workspace.git(&args, PATCH_LIMIT).await?;
    let mut parsed = parse_patch(&output.text(), u32::MAX);
    // With a copied or replaced file, the old path has a patch of its own.
    let index = parsed.iter().position(|(file, _)| file.path == path);
    let mut patch = index
        .map(|index| parsed.swap_remove(index).1)
        .unwrap_or_default();
    patch.incomplete = output.truncated;
    Ok(patch)
}

/// A pattern for a file whose name `readable` had to change: any byte in place of each `\xE9`.
/// It can find other files too, so the caller still compares the names.
fn pattern_of_bytes(path: &str) -> Option<String> {
    let mut pattern = String::from(":(top,glob)");
    let mut found = false;
    let mut rest = path;
    while let Some(first) = rest.chars().next() {
        let is_byte = rest.strip_prefix("\\x").is_some_and(|hex| {
            let digits = hex.as_bytes().get(..2);
            digits.is_some_and(|digits| digits.iter().all(u8::is_ascii_hexdigit))
        });
        if is_byte {
            pattern.push('?');
            found = true;
            rest = &rest[4..];
            continue;
        }
        if matches!(first, '*' | '?' | '[' | ']' | '\\') {
            pattern.push('\\');
        }
        pattern.push(first);
        rest = &rest[first.len_utf8()..];
    }
    found.then_some(pattern)
}

/// The changed lines of several commits, for finding the symbols in them.
pub(super) async fn combined_diff(
    workspace: &Workspace,
    hashes: &[&str],
) -> Result<String, TraceError> {
    let mut args = SHOW.to_vec();
    args.extend(["--patch", "--unified=0"]);
    args.extend(hashes);
    args.push("--");
    let output = workspace.git(&args, PATCH_LIMIT).await?;
    Ok(output.text().into_owned())
}

/// Parse `git show --raw --numstat -z`: first a `:modes hashes status` entry per file, then
/// an `added removed` entry per file, each followed by its path, or two for a rename.
fn parse_file_list(text: &str) -> Vec<ChangedFile> {
    let mut entries = text.split('\0');
    let mut files: Vec<ChangedFile> = Vec::new();
    let mut by_path: HashMap<String, usize> = HashMap::new();
    while let Some(entry) = entries.next() {
        let entry = entry.trim_start_matches('\n');
        if let Some(raw) = entry.strip_prefix(':') {
            let fields: Vec<&str> = raw.split(' ').collect();
            let [old_mode, new_mode, _, _, letter] = fields[..] else {
                continue;
            };
            let Some(first) = entries.next() else { break };
            let status = match letter.as_bytes().first() {
                Some(b'A') => FileStatus::Added,
                Some(b'D') => FileStatus::Deleted,
                Some(b'R') => FileStatus::Renamed,
                Some(b'C') => FileStatus::Copied,
                Some(b'T') => FileStatus::TypeChanged,
                _ => FileStatus::Modified,
            };
            let moved = matches!(status, FileStatus::Renamed | FileStatus::Copied);
            let (path, old_path) = if moved {
                let Some(second) = entries.next() else { break };
                (second.to_owned(), Some(first.to_owned()))
            } else {
                (first.to_owned(), None)
            };
            let exists_twice = !matches!(status, FileStatus::Added | FileStatus::Deleted);
            by_path.insert(path.clone(), files.len());
            files.push(ChangedFile {
                path,
                old_path,
                status,
                is_binary: false,
                additions: 0,
                deletions: 0,
                mode_change: (exists_twice && old_mode != new_mode)
                    .then(|| format!("{old_mode} → {new_mode}")),
            });
        } else {
            let mut fields = entry.splitn(3, '\t');
            let (Some(added), Some(removed), Some(path)) =
                (fields.next(), fields.next(), fields.next())
            else {
                continue;
            };
            let path = if path.is_empty() {
                entries.next();
                match entries.next() {
                    Some(path) => path,
                    None => break,
                }
            } else {
                path
            };
            if let Some(file) = by_path.get(path).map(|index| &mut files[*index]) {
                file.is_binary = added == "-";
                file.additions = added.parse().unwrap_or(0);
                file.deletions = removed.parse().unwrap_or(0);
            }
        }
    }
    files
}

/// Undo the quoting git uses for paths with quotes, backslashes or control characters.
fn unquote(path: &str) -> String {
    let Some(inner) = path
        .strip_prefix('"')
        .and_then(|path| path.strip_suffix('"'))
    else {
        return path.to_owned();
    };
    let mut bytes = Vec::with_capacity(inner.len());
    let mut rest = inner.bytes();
    while let Some(byte) = rest.next() {
        if byte != b'\\' {
            bytes.push(byte);
            continue;
        }
        match rest.next() {
            Some(b'n') => bytes.push(b'\n'),
            Some(b't') => bytes.push(b'\t'),
            Some(b'r') => bytes.push(b'\r'),
            Some(b'a') => bytes.push(7),
            Some(b'b') => bytes.push(8),
            Some(b'v') => bytes.push(11),
            Some(b'f') => bytes.push(12),
            Some(first @ b'0'..=b'7') => {
                let digits = [Some(first), rest.next(), rest.next()];
                let value = digits.into_iter().flatten().fold(0u32, |value, digit| {
                    value * 8 + u32::from(digit.wrapping_sub(b'0'))
                });
                bytes.push(value as u8);
            }
            Some(other) => bytes.push(other),
            None => {}
        }
    }
    readable(&bytes)
}

/// The path of a `---` or `+++` line. Git ends it with a tab if it has spaces.
fn header_path(text: &str, prefix: &str) -> Option<String> {
    let path = unquote(text.strip_suffix('\t').unwrap_or(text));
    path.strip_prefix(prefix).map(str::to_owned)
}

/// The path in `diff --git a/x b/x`, for files without content changes. Both halves are the
/// same then, because renames have lines of their own.
fn same_path(text: &str) -> Option<String> {
    let half = text.len().checked_sub(1)? / 2;
    let (first, second) = (text.get(..half)?, text.get(half + 1..)?);
    let path = header_path(first, "a/")?;
    (header_path(second, "b/")? == path).then_some(path)
}

/// `-12,3 +14 @@ heading` without the leading `@@ `.
fn hunk_header(text: &str) -> Option<([u32; 4], &str)> {
    let (ranges, heading) = text.split_once(" @@")?;
    let (old, new) = ranges.strip_prefix('-')?.split_once(" +")?;
    let range = |text: &str| -> Option<(u32, u32)> {
        match text.split_once(',') {
            Some((start, count)) => Some((start.parse().ok()?, count.parse().ok()?)),
            None => Some((text.parse().ok()?, 1)),
        }
    };
    let ((old_start, old_count), (new_start, new_count)) = (range(old)?, range(new)?);
    Some(([old_start, old_count, new_start, new_count], heading.trim()))
}

fn shortened(text: &str) -> (String, u32) {
    match text.char_indices().nth(MAX_LINE_CHARS) {
        Some((end, _)) => (
            text[..end].to_owned(),
            u32::try_from(text[end..].chars().count()).unwrap_or(u32::MAX),
        ),
        None => (text.to_owned(), 0),
    }
}

/// Parse a patch into files. At most `MAX_FILE_LINES` lines per file and `budget` lines in
/// all are kept; the others are only counted.
pub(super) fn parse_patch(text: &str, mut budget: u32) -> Vec<(ChangedFile, FilePatch)> {
    let mut files: Vec<(ChangedFile, FilePatch)> = Vec::new();
    // Lines still expected in the current hunk. Until both are 0 every line is content, even
    // one that looks like a header.
    let (mut old_left, mut new_left) = (0u32, 0u32);
    let (mut old_line, mut new_line) = (0u32, 0u32);
    let mut old_mode = String::new();
    let mut last_kept = false;

    for line in text.split_terminator('\n') {
        if old_left > 0 || new_left > 0 {
            let Some((file, patch)) = files.last_mut() else {
                break;
            };
            let (kind, content) = match line.as_bytes().first() {
                Some(b'+') => (LineKind::Added, &line[1..]),
                Some(b'-') => (LineKind::Removed, &line[1..]),
                Some(b' ') => (LineKind::Context, &line[1..]),
                Some(b'\\') => {
                    mark_no_newline(patch, last_kept);
                    continue;
                }
                _ => (LineKind::Context, line),
            };
            let mut numbers = (None, None);
            if kind != LineKind::Added {
                numbers.0 = Some(old_line);
                old_line += 1;
                old_left = old_left.saturating_sub(1);
            }
            if kind != LineKind::Removed {
                numbers.1 = Some(new_line);
                new_line += 1;
                new_left = new_left.saturating_sub(1);
            }
            match kind {
                LineKind::Added => file.additions += 1,
                LineKind::Removed => file.deletions += 1,
                LineKind::Context => {}
            }
            patch.total_lines += 1;
            last_kept = patch.shown_lines < MAX_FILE_LINES && budget > 0;
            if last_kept {
                patch.shown_lines += 1;
                budget -= 1;
                let (text, cut_chars) = shortened(content);
                if let Some(hunk) = patch.hunks.last_mut() {
                    hunk.lines.push(DiffLine {
                        kind,
                        old_line: numbers.0,
                        new_line: numbers.1,
                        text,
                        cut_chars,
                        no_newline: false,
                    });
                }
            }
            continue;
        }

        if let Some(paths) = line.strip_prefix("diff --git ") {
            old_mode.clear();
            files.push((
                ChangedFile {
                    path: same_path(paths).unwrap_or_else(|| paths.to_owned()),
                    old_path: None,
                    status: FileStatus::Modified,
                    is_binary: false,
                    additions: 0,
                    deletions: 0,
                    mode_change: None,
                },
                FilePatch::default(),
            ));
            continue;
        }
        let Some((file, patch)) = files.last_mut() else {
            continue;
        };
        if let Some(header) = line.strip_prefix("@@ ") {
            let Some(([old_start, old_count, new_start, new_count], heading)) = hunk_header(header)
            else {
                continue;
            };
            (old_line, old_left) = (old_start, old_count);
            (new_line, new_left) = (new_start, new_count);
            if patch.shown_lines < MAX_FILE_LINES && budget > 0 {
                patch.hunks.push(DiffHunk {
                    old_start,
                    new_start,
                    heading: shortened(heading).0,
                    lines: Vec::new(),
                });
            }
        } else if line.starts_with('\\') {
            mark_no_newline(patch, last_kept);
        } else if let Some(path) = line.strip_prefix("--- ") {
            // Of a deleted file only this line has the path.
            if let Some(path) = header_path(path, "a/") {
                file.path = path;
            }
        } else if let Some(path) = line.strip_prefix("+++ ") {
            if let Some(path) = header_path(path, "b/") {
                file.path = path;
            }
        } else if line.starts_with("new file mode ") {
            file.status = FileStatus::Added;
        } else if line.starts_with("deleted file mode ") {
            file.status = FileStatus::Deleted;
        } else if let Some(mode) = line.strip_prefix("old mode ") {
            old_mode = mode.to_owned();
        } else if let Some(mode) = line.strip_prefix("new mode ") {
            file.mode_change = Some(format!("{old_mode} → {mode}"));
        } else if let Some(path) = line.strip_prefix("rename from ") {
            file.status = FileStatus::Renamed;
            file.old_path = Some(unquote(path));
        } else if let Some(path) = line.strip_prefix("copy from ") {
            file.status = FileStatus::Copied;
            file.old_path = Some(unquote(path));
        } else if let Some(path) = line
            .strip_prefix("rename to ")
            .or_else(|| line.strip_prefix("copy to "))
        {
            file.path = unquote(path);
        } else if line == "GIT binary patch"
            || (line.starts_with("Binary files ") && line.ends_with(" differ"))
        {
            file.is_binary = true;
        }
    }
    join_type_changes(files)
}

/// When a file becomes a link, or the other way round, git writes two patches for its path:
/// one that deletes it and one that adds it.
fn join_type_changes(files: Vec<(ChangedFile, FilePatch)>) -> Vec<(ChangedFile, FilePatch)> {
    let mut joined: Vec<(ChangedFile, FilePatch)> = Vec::with_capacity(files.len());
    for (file, patch) in files {
        match joined.last_mut() {
            Some((last, all))
                if last.path == file.path
                    && last.status == FileStatus::Deleted
                    && file.status == FileStatus::Added =>
            {
                last.status = FileStatus::TypeChanged;
                last.is_binary |= file.is_binary;
                last.additions += file.additions;
                last.deletions += file.deletions;
                all.hunks.extend(patch.hunks);
                all.shown_lines += patch.shown_lines;
                all.total_lines += patch.total_lines;
            }
            _ => joined.push((file, patch)),
        }
    }
    joined
}

fn mark_no_newline(patch: &mut FilePatch, last_kept: bool) {
    let last = patch
        .hunks
        .last_mut()
        .and_then(|hunk| hunk.lines.last_mut());
    if let (true, Some(line)) = (last_kept, last) {
        line.no_newline = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(text: &str) -> (ChangedFile, FilePatch) {
        let mut files = parse_patch(text, u32::MAX);
        assert_eq!(files.len(), 1, "{files:?}");
        files.remove(0)
    }

    #[test]
    fn numbers_lines_and_keeps_content_that_looks_like_headers() {
        let (file, patch) = one("diff --git a/a.sql b/a.sql\nindex 1..2 100644\n\
             --- a/a.sql\n+++ b/a.sql\n@@ -3,3 +3,3 @@ CREATE TABLE x\n one\n--- old comment\n\
             +++ b/new\n two\n@@ -20 +20,2 @@\n-x\n\\ No newline at end of file\n+x\n+y\n\
             \\ No newline at end of file\n");
        assert_eq!((file.additions, file.deletions), (3, 2));
        assert_eq!(patch.hunks.len(), 2);
        assert_eq!(patch.hunks[0].heading, "CREATE TABLE x");
        let lines: Vec<_> = patch.hunks[0]
            .lines
            .iter()
            .map(|line| (line.old_line, line.new_line, line.text.as_str()))
            .collect();
        assert_eq!(
            lines,
            [
                (Some(3), Some(3), "one"),
                (Some(4), None, "-- old comment"),
                (None, Some(4), "++ b/new"),
                (Some(5), Some(5), "two"),
            ]
        );
        let ends: Vec<_> = patch.hunks[1].lines.iter().map(|l| l.no_newline).collect();
        assert_eq!(ends, [true, false, true]);
    }

    #[test]
    fn reads_renames_modes_binary_files_and_odd_names() {
        let files = parse_patch(
            "diff --git a/old name b/new name\nsimilarity index 100%\nrename from old name\n\
             rename to new name\n\
             diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n\
             diff --git a/a b.png b/a b.png\nnew file mode 100644\nindex 0..1\n\
             Binary files /dev/null and b/a b.png differ\n\
             diff --git \"a/q\\\"\\303\\274\" \"b/q\\\"\\303\\274\"\ndeleted file mode 100644\n\
             --- \"a/q\\\"\\303\\274\"\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n",
            u32::MAX,
        );
        let seen: Vec<_> = files
            .iter()
            .map(|(file, _)| (file.path.as_str(), file.status, file.is_binary))
            .collect();
        assert_eq!(
            seen,
            [
                ("new name", FileStatus::Renamed, false),
                ("run.sh", FileStatus::Modified, false),
                ("a b.png", FileStatus::Added, true),
                ("q\"ü", FileStatus::Deleted, false),
            ]
        );
        assert_eq!(files[0].0.old_path.as_deref(), Some("old name"));
        assert_eq!(files[1].0.mode_change.as_deref(), Some("100644 → 100755"));
    }

    #[test]
    fn long_files_and_lines_are_cut_and_counted() {
        let count = MAX_FILE_LINES + 5;
        let mut text =
            format!("diff --git a/x b/x\n--- /dev/null\n+++ b/x\n@@ -0,0 +1,{count} @@\n");
        for _ in 0..count {
            text.push_str("+line\n");
        }
        text.push_str("diff --git a/y b/y\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-a\n+");
        text.push_str(&"é".repeat(MAX_LINE_CHARS + 3));
        text.push('\n');
        let files = parse_patch(&text, u32::MAX);
        let long = &files[0].1;
        assert_eq!(
            (long.shown_lines, long.total_lines),
            (MAX_FILE_LINES, count)
        );
        assert_eq!(files[0].0.additions, count);
        assert_eq!(files[1].1.hunks[0].lines[1].cut_chars, 3);

        let budgeted = parse_patch(&text, MAX_FILE_LINES);
        assert_eq!(
            (budgeted[1].1.shown_lines, budgeted[1].1.total_lines),
            (0, 2)
        );
        assert!(budgeted[1].1.hunks.is_empty());
    }

    #[test]
    fn survives_text_that_is_not_a_patch() {
        for text in [
            "",
            "\n\n",
            "@@ -1 +1 @@\n+x",
            "diff --git ",
            "diff --git é\n@@ x @@\n",
        ] {
            parse_patch(text, 10);
            parse_file_list(text);
        }
    }
}
