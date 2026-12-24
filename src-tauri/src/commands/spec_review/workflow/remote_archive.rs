//! Archiving on the computer of a WSL or SSH project. The preview archives a copy there, because
//! that is where OpenSpec, its settings and its stores are.
use std::collections::BTreeMap;
use std::path::Path;

use super::{
    archived_preview, run_archive, with_absolute_presets, ArchivePreview, OpenSpec, SpecMerge,
};
use crate::commands::spec_review::files::read_remote_specs;
use crate::commands::spec_review::remote::RemoteFolder;
use crate::commands::spec_review::{check_change_name, hex_hash};

/// Copies what archiving reads into a new folder and prints it, a checksum of each file, and the
/// name and text of the configuration.
/// Other changes stay behind. Copies that an interrupted preview left are removed after an hour.
const COPY: &str = r#"
fail() { printf '%s\n' "$1" >&2; exit 1; }
[ ! -L openspec ] && [ ! -L openspec/changes ] || fail "openspec is a link. Archive this change with “openspec archive” instead."
[ -d "openspec/changes/$1" ] || fail "“$1” is not an active change"
link=$(find openspec -path openspec/changes -prune -o -type l -print; find "openspec/changes/$1" -type l -print)
[ -z "$link" ] || fail "$(printf '%s\n' "$link" | head -n 1) is a link. Archive this change with “openspec archive” instead."
umask 077
temporary=${TMPDIR:-/tmp}
find "$temporary" -maxdepth 1 -type d -name 'beadspec-archive.*' -user "$(id -u)" -mmin +60 -exec rm -rf {} + 2>/dev/null
copy=$(mktemp -d "$temporary/beadspec-archive.XXXXXX") && copy=$(cd "$copy" && pwd -P) || exit 1
trap 'rm -rf -- "$copy"' EXIT
mkdir -p "$copy/openspec/changes/archive" || exit 1
for entry in openspec/* openspec/.[!.]*; do
    [ -e "$entry" ] && [ "$entry" != openspec/changes ] || continue
    cp -R "$entry" "$copy/openspec/" || exit 1
done
cp -R "openspec/changes/$1" "$copy/openspec/changes/" || exit 1
for dir in openspec/changes/archive/*; do
    [ ! -d "$dir" ] || mkdir -p "$copy/$dir" || exit 1
done
sums=$(cd "$copy" && find openspec -type f -exec cksum {} + | LC_ALL=C sort) || exit 1
config=openspec/config.yaml
[ -f "$copy/$config" ] || config=openspec/config.yml
trap - EXIT
printf '%s\000%s\000%s\000' "$copy" "$sums" "$config"
[ ! -f "$copy/$config" ] || cat "$copy/$config"
"#;

const WRITE: &str = r#"printf '%s' "$2" > "$1""#;

const REMOVE: &str = r#"case $1 in */beadspec-archive.*) rm -rf -- "$1" ;; esac"#;

struct Copy {
    folder: RemoteFolder,
    fingerprint: String,
}

async fn copy(remote: &RemoteFolder, change: &str) -> Result<Copy, String> {
    check_change_name(change)?;
    let output = remote.script(COPY, &[change]).await?;
    let mut parts = output.splitn(4, '\0');
    let mut next = || parts.next().ok_or("The copy for the preview is incomplete");
    let (path, sums, config, text) = (next()?, next()?, next()?, next()?);
    let copy = Copy {
        folder: remote.with_path(path)?,
        fingerprint: hex_hash(sums.as_bytes()),
    };
    let written = link_presets(remote, &copy.folder, config, text).await;
    if written.is_err() {
        remove(&copy.folder).await;
    }
    written.map(|()| copy)
}

/// The copy names linked preset folders by their full path, as on this computer.
async fn link_presets(
    remote: &RemoteFolder,
    copy: &RemoteFolder,
    config: &str,
    text: &str,
) -> Result<(), String> {
    let folder = format!("{}/openspec/", remote.path());
    let linked = with_absolute_presets(text.into(), Path::new(&folder))?;
    let linked = String::from_utf8(linked).map_err(|error| error.to_string())?;
    if linked != text {
        copy.script(WRITE, &[config, &linked]).await?;
    }
    Ok(())
}

async fn remove(folder: &RemoteFolder) {
    // What is left in the temporary folder is removed by a later preview.
    if let Ok(root) = folder.with_path("/") {
        let _ = root.script(REMOVE, &[folder.path()]).await;
    }
}

async fn main_specs(folder: &RemoteFolder) -> Result<BTreeMap<String, String>, String> {
    let specs = read_remote_specs(folder).await?;
    Ok(specs
        .into_iter()
        .filter_map(|spec| Some((spec.id, spec.file?.text)))
        .collect())
}

pub(super) async fn preview(remote: &RemoteFolder, change: &str) -> Result<ArchivePreview, String> {
    let copy = copy(remote, change).await?;
    let result = try_archive(remote, change, &copy).await;
    remove(&copy.folder).await;
    result
}

async fn try_archive(
    remote: &RemoteFolder,
    change: &str,
    copy: &Copy,
) -> Result<ArchivePreview, String> {
    let before = main_specs(&copy.folder).await?;
    let in_copy = OpenSpec::Remote(copy.folder.clone());
    let (unfinished, result) = run_archive(&in_copy, change, true).await?;
    let merges = match &result {
        Err(_) => vec![],
        Ok(_) => SpecMerge::between(before, main_specs(&copy.folder).await?),
    };
    Ok(archived_preview(
        result,
        unfinished,
        merges,
        copy.fingerprint.clone(),
        (copy.folder.path(), remote.path()),
    ))
}

/// Whether the files are still those of the preview.
pub(super) async fn is_current(
    remote: &RemoteFolder,
    change: &str,
    fingerprint: &str,
) -> Result<bool, String> {
    let copy = copy(remote, change).await?;
    remove(&copy.folder).await;
    Ok(copy.fingerprint == fingerprint)
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::commands::spec_review::remote::test_host;
    use crate::commands::spec_review::workflow::{self, find_openspec};
    use crate::test_programs::write_program;

    const TASKS: &str = "openspec/changes/add-keys/tasks.md";

    fn project() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let path = dir.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        };
        write("openspec/config.yaml", "schema: spec-driven\n");
        write("openspec/specs/auth/spec.md", "# auth\n\n## Purpose\n\nSigning in to the harbor office, for clerks and skippers alike.\n\n## Requirements\n\n### Requirement: Login\nThe system SHALL ask for a password.\n\n#### Scenario: Wrong\n- **WHEN** it is wrong\n- **THEN** access is denied\n");
        write(TASKS, "- [x] 1.1 One\n");
        write("openspec/changes/add-keys/proposal.md", "## Why\n\nPasswords get shared between clerks, and nobody knows who changed a booking.\n\n## What Changes\n\n- Keys\n");
        write("openspec/changes/add-keys/specs/auth/spec.md", "## ADDED Requirements\n\n### Requirement: Keys\nThe system SHALL accept a key.\n\n#### Scenario: Known key\n- **WHEN** a key is known\n- **THEN** access is granted\n");
        write("openspec/changes/other/proposal.md", "other");
        write("openspec/changes/archive/2026-01-02-old/proposal.md", "old");
        dir
    }

    fn openspec_on_host(bin: &Path, folder: &Path) -> OpenSpec {
        OpenSpec::at(&test_host::address(bin, folder), "").unwrap()
    }

    /// Adds a line to the main spec and moves the change, like the real one.
    const FAKE: &str = "#!/bin/sh\necho \"$PWD $*\" >> \"${0%/*}/calls\"\nls openspec/changes openspec/changes/archive >> \"${0%/*}/calls\"\necho added >> openspec/specs/auth/spec.md\nmv openspec/changes/add-keys openspec/changes/archive/2026-12-24-add-keys\nprintf '{\"archive\":{\"archivedAs\":\"2026-12-24-add-keys\",\"warnings\":[\"see %s/openspec\"]}}' \"$PWD\"\n";

    #[tokio::test]
    async fn a_preview_archives_a_copy_on_the_host() {
        let (project, bin) = (project(), tempfile::tempdir().unwrap());
        write_program(&bin.path().join("openspec"), FAKE);
        let openspec = openspec_on_host(bin.path(), project.path());
        let unused = Path::new("/not/used");

        let seen = workflow::preview(&openspec, "add-keys", unused)
            .await
            .unwrap();
        assert_eq!(seen.archived_as.as_deref(), Some("2026-12-24-add-keys"));
        assert_eq!(seen.merges.len(), 1);
        assert!(seen.merges[0].after.as_ref().unwrap().ends_with("added\n"));
        let own = project.path().display().to_string();
        assert_eq!(seen.warnings, [format!("see {own}/openspec")]);
        assert!(project.path().join(TASKS).is_file());
        let calls = std::fs::read_to_string(bin.path().join("calls")).unwrap();
        assert!(
            !calls.contains("other") && calls.contains("2026-01-02-old"),
            "{calls}"
        );
        let copy = calls.split(' ').next().unwrap();
        assert!(
            copy.contains("/beadspec-archive.") && !Path::new(copy).exists(),
            "{copy}"
        );

        std::fs::write(project.path().join(TASKS), "- [ ] 1.1 One\n").unwrap();
        let old = &seen.fingerprint;
        let refused = workflow::archive(&openspec, "add-keys", old, true, unused).await;
        assert!(refused.unwrap_err().contains("Nothing was archived"));
        std::fs::write(project.path().join(TASKS), "- [x] 1.1 One\n").unwrap();
        let archived = workflow::archive(&openspec, "add-keys", old, true, unused).await;
        assert_eq!(archived.unwrap(), "2026-12-24-add-keys");
        assert!(!project.path().join(TASKS).exists());
    }

    #[tokio::test]
    async fn the_copy_finds_linked_preset_folders() {
        let (project, bin) = (project(), tempfile::tempdir().unwrap());
        let config = "presets:\n  - path: ../shared\n    use: [quality]\n";
        std::fs::write(project.path().join("openspec/config.yaml"), config).unwrap();
        let fake = FAKE.replace(
            "#!/bin/sh\n",
            "#!/bin/sh\ncat openspec/config.yaml > \"${0%/*}/config\"\n",
        );
        write_program(&bin.path().join("openspec"), &fake);
        let openspec = openspec_on_host(bin.path(), project.path());
        workflow::preview(&openspec, "add-keys", Path::new("/not/used"))
            .await
            .unwrap();
        let seen = std::fs::read_to_string(bin.path().join("config")).unwrap();
        let folder = format!("{}/openspec/../shared", project.path().display());
        assert!(seen.contains(&folder), "{seen}");
    }

    #[tokio::test]
    async fn links_and_missing_changes_are_refused() {
        let (project, bin) = (project(), tempfile::tempdir().unwrap());
        let openspec = openspec_on_host(bin.path(), project.path());
        let unused = Path::new("/not/used");
        let missing = workflow::preview(&openspec, "nope", unused).await;
        assert!(missing
            .unwrap_err()
            .contains("“nope” is not an active change"));
        std::os::unix::fs::symlink("/etc", project.path().join("openspec/schemas")).unwrap();
        let linked = workflow::preview(&openspec, "add-keys", unused).await;
        assert!(linked.unwrap_err().contains("openspec/schemas is a link"));
    }

    #[tokio::test]
    #[ignore = "requires the OpenSpec CLI on PATH"]
    async fn real_cli_archives_on_a_host() {
        let project = project();
        let program = find_openspec("").unwrap();
        let openspec = openspec_on_host(program.parent().unwrap(), project.path());
        let unused = Path::new("/not/used");
        let seen = workflow::preview(&openspec, "add-keys", unused)
            .await
            .unwrap();
        assert_eq!(seen.refusal, None);
        let after = seen.merges[0].after.clone().unwrap();
        assert!(after.contains("Requirement: Keys") && after.contains("Requirement: Login"));
        let name = workflow::archive(&openspec, "add-keys", &seen.fingerprint, false, unused)
            .await
            .unwrap();
        assert_eq!(Some(name), seen.archived_as);
        let main = project.path().join("openspec/specs/auth/spec.md");
        assert_eq!(std::fs::read_to_string(main).unwrap(), after);
    }
}
