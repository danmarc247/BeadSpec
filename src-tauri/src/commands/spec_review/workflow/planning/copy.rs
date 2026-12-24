//! A copy of the settings of a project, in which OpenSpec judges a file before it is saved.
use std::path::Path;

use super::Kind;
use crate::commands::spec_review::blocking;
use crate::commands::spec_review::files::SpecFile;
use crate::commands::spec_review::remote::RemoteFolder;
use crate::commands::spec_review::workflow::{with_absolute_presets, OpenSpec, TemporaryFolder};

/// A settings file with its new text.
pub(super) struct Draft<'a> {
    pub kind: Kind,
    pub path: &'a str,
    pub text: &'a str,
    /// The project configuration, unless that is the file itself.
    pub config: Option<SpecFile>,
}

impl Draft<'_> {
    /// The change whose folder the check needs.
    fn change(&self) -> &str {
        match &self.kind {
            Kind::Details(change) => change,
            _ => "",
        }
    }

    /// The files to write into the copy. Folders of presets are relative to the configuration,
    /// which is somewhere else in the copy, so they are written in full. `folder` is `openspec`.
    fn files(&self, folder: &Path) -> Vec<(String, String)> {
        let linked = |text: &str| {
            with_absolute_presets(text.into(), folder)
                .ok()
                .and_then(|bytes| String::from_utf8(bytes).ok())
                // OpenSpec explains what is wrong with it.
                .unwrap_or_else(|| text.into())
        };
        let text = if self.kind == Kind::Configuration {
            linked(self.text)
        } else {
            self.text.into()
        };
        let config = self.config.iter();
        config
            .map(|file| (file.path.clone(), linked(&file.text)))
            .chain([(self.path.to_owned(), text)])
            .collect()
    }
}

pub(super) struct Copy {
    pub cli: OpenSpec,
    /// The copy as messages name it, and the project.
    names: Vec<String>,
    project: String,
    folder: Folder,
}

enum Folder {
    Here(TemporaryFolder),
    There(RemoteFolder),
}

/// Copies files and folders. Links to files are followed, links to folders are left out.
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_file() {
        return std::fs::copy(from, to).map(drop);
    }
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() || entry.path().is_file() {
            copy_tree(&entry.path(), &to.join(entry.file_name()))?;
        }
    }
    Ok(())
}

fn fill(
    project: &Path,
    change: &str,
    files: &[(String, String)],
    copy: &Path,
) -> std::io::Result<()> {
    std::fs::create_dir_all(copy.join("openspec/changes"))?;
    let mut wanted = vec!["openspec/schemas".to_owned()];
    if !change.is_empty() {
        wanted.push(format!("openspec/changes/{change}"));
    }
    for part in wanted.iter().filter(|part| project.join(part).is_dir()) {
        copy_tree(&project.join(part), &copy.join(part))?;
    }
    for (path, text) in files {
        let path = copy.join(path);
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        std::fs::write(path, text)?;
    }
    Ok(())
}

/// Does the same as `fill` on another computer and prints the new folder. `$1` is the change, then
/// follow paths and texts.
const FILL: &str = r#"
umask 077
copy=$(mktemp -d "${TMPDIR:-/tmp}/beadspec-check.XXXXXX") && copy=$(cd "$copy" && pwd -P) || exit 1
trap 'rm -rf -- "$copy"' EXIT
mkdir -p "$copy/openspec/changes" || exit 1
[ ! -d openspec/schemas ] || cp -R openspec/schemas "$copy/openspec/" || exit 1
[ -z "$1" ] || [ ! -d "openspec/changes/$1" ] || cp -R "openspec/changes/$1" "$copy/openspec/changes/" || exit 1
shift
while [ $# -gt 1 ]; do
    mkdir -p "$copy/${1%/*}" && printf '%s' "$2" > "$copy/$1" || exit 1
    shift 2
done
trap - EXIT
printf '%s' "$copy"
"#;

const REMOVE: &str = r#"case $1 in */beadspec-check.*) rm -rf -- "$1" ;; esac"#;

impl Copy {
    pub(super) async fn new(
        cli: &OpenSpec,
        draft: &Draft<'_>,
        scratch: &Path,
    ) -> Result<Self, String> {
        match cli {
            OpenSpec::Local { program, dir } => {
                let copy = TemporaryFolder::new(scratch)?;
                let files = draft.files(&dir.join("openspec"));
                let (project, change) = (dir.clone(), draft.change().to_owned());
                let target = copy.0.clone();
                blocking(move || {
                    fill(&project, &change, &files, &target)
                        .map_err(|error| format!("Cannot prepare the check: {error}"))
                })
                .await?;
                let real = copy.0.canonicalize().unwrap_or_else(|_| copy.0.clone());
                Ok(Self {
                    cli: OpenSpec::Local {
                        program: program.clone(),
                        dir: copy.0.clone(),
                    },
                    names: [&real, &copy.0]
                        .map(|path| path.display().to_string())
                        .into(),
                    project: dir.display().to_string(),
                    folder: Folder::Here(copy),
                })
            }
            OpenSpec::Remote(remote) => {
                // The slash at the end keeps Windows from adding its own.
                let root = format!("{}/openspec/", remote.path().trim_end_matches('/'));
                let files = draft.files(Path::new(&root));
                let mut args = vec![draft.change()];
                args.extend(files.iter().flat_map(|(path, text)| [path.as_str(), text]));
                let copy = remote.with_path(&remote.script(FILL, &args).await?)?;
                Ok(Self {
                    cli: OpenSpec::Remote(copy.clone()),
                    names: vec![copy.path().into()],
                    project: remote.path().into(),
                    folder: Folder::There(copy),
                })
            }
        }
    }

    /// OpenSpec names files in the copy. The message points at the project instead.
    pub(super) fn in_project(&self, message: &str) -> String {
        self.names.iter().fold(message.to_owned(), |message, name| {
            message.replace(name, &self.project)
        })
    }

    pub(super) async fn remove(self) {
        match self.folder {
            Folder::Here(folder) => drop(folder),
            Folder::There(folder) => {
                if let Ok(root) = folder.with_path("/") {
                    let _ = root.script(REMOVE, &[folder.path()]).await;
                }
            }
        }
    }
}
