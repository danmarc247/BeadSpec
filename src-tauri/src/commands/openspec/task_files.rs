//! Reads the task files of a project on another computer with one command.
use crate::commands::spec_review::remote::RemoteFolder;
use std::collections::HashMap;
use std::time::Duration;

/// Prints the given files, and with `all` as the first argument every active `tasks.md` too, as
/// `OK\0<change>/<file>\0<content>\0` or `ERR\0<change>/<file>\0\0`. Skips links and strips any
/// NUL bytes inside file contents so a single malformed file cannot desynchronize the others.
pub(crate) const READ_TASK_FILES: &str = r#"
[ ! -L openspec ] && [ ! -L openspec/changes ] || exit 1
scope=$1
shift
[ "$scope" != all ] || for dir in openspec/changes/*; do
    [ "$dir" != openspec/changes/archive ] || continue
    [ ! -f "$dir/tasks.md" ] || set -- "$@" "${dir#openspec/changes/}/tasks.md"
done
for name do
    file=openspec/changes/$name
    part=$file
    while [ "$part" != openspec/changes ] && [ ! -L "$part" ]; do part=${part%/*}; done
    [ "$part" = openspec/changes ] && [ -f "$file" ] || continue
    if [ -r "$file" ]; then
        printf 'OK\000%s\000' "$name"
        LC_ALL=C tr -d '\000' < "$file"
        printf '\000'
    else
        printf 'ERR\000%s\000\000' "$name"
    fi
done
exit 0
"#;

/// The texts of the files that can be read, by `<change>/<file>`. `every_plan` adds the
/// `tasks.md` of each change, so that a long list of names is not needed.
pub(crate) async fn read(
    remote: &RemoteFolder,
    every_plan: bool,
    files: &[String],
) -> Result<HashMap<String, String>, String> {
    let scope = if every_plan { "all" } else { "named" };
    let mut args = vec!["sh", "-c", READ_TASK_FILES, "openspec-tasks", scope];
    args.extend(files.iter().map(String::as_str));
    let output = remote.run(&args, Duration::from_secs(30)).await?;
    if output.exit_code != Some(0) {
        return Err(format!(
            "The task files could not be read: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(parse(&output.stdout))
}

pub(crate) fn parse(bundle: &[u8]) -> HashMap<String, String> {
    let mut texts = HashMap::new();
    let trimmed = bundle.strip_suffix(&[0]).unwrap_or(bundle);
    let mut parts = trimmed.split(|&byte| byte == 0);
    while let (Some(status), Some(path), Some(text)) = (parts.next(), parts.next(), parts.next()) {
        let (path, text) = (std::str::from_utf8(path), std::str::from_utf8(text));
        if let (b"OK", Ok(path), Ok(text)) = (status, path, text) {
            texts.insert(path.to_owned(), text.to_owned());
        }
    }
    texts
}
