//! Looks for editors on this computer. None of them is started.
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{Editor, Family, EDITORS};
use crate::agent_env::find::{is_program, programs_in, LocalPlaces};
use crate::tools::plan::TargetOs;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, specta::Type)]
pub struct FoundEditor {
    pub id: String,
    pub name: String,
    pub path: String,
}

pub(crate) fn find_all(places: &LocalPlaces) -> Vec<FoundEditor> {
    EDITORS
        .iter()
        .filter_map(|editor| {
            Some(FoundEditor {
                id: editor.id.into(),
                name: editor.name.into(),
                path: program_of(editor, places)?.to_string_lossy().into_owned(),
            })
        })
        .collect()
}

pub(super) fn program_of(editor: &Editor, places: &LocalPlaces) -> Option<PathBuf> {
    let candidates = match places.os {
        TargetOs::Windows => windows_programs(editor, places),
        TargetOs::MacOs => {
            let apps = std::iter::once(&places.root)
                .chain(&places.home)
                .map(|base| base.join("Applications").join(editor.mac));
            commands(editor, places).chain(apps).collect()
        }
        TargetOs::Linux => commands(editor, places).collect(),
    };
    candidates.into_iter().find(|path| is_program(path))
}

fn commands<'a>(editor: &'a Editor, places: &'a LocalPlaces) -> impl Iterator<Item = PathBuf> + 'a {
    let in_home = |path: &str| places.home.as_ref().map(|home| home.join(path));
    let own = in_home(".local/bin");
    let zed = (editor.id == "zed")
        .then(|| own.as_ref().map(|dir| dir.join("zed")))
        .flatten();
    let toolbox = match (editor.family, places.os) {
        (Family::Jetbrains, TargetOs::MacOs) => {
            in_home("Library/Application Support/JetBrains/Toolbox/scripts")
        }
        (Family::Jetbrains, _) => in_home(".local/share/JetBrains/Toolbox/scripts"),
        _ => None,
    };
    let mut dirs = places.path.clone();
    dirs.extend(own);
    dirs.extend(toolbox);
    let names: Vec<String> = editor.commands.iter().map(ToString::to_string).collect();
    zed.into_iter()
        .chain(programs_in(&dirs, &names).collect::<Vec<_>>())
}

/// Always the program itself. The commands that these editors add to `PATH` on Windows are
/// batch files, which only a shell can run.
fn windows_programs(editor: &Editor, places: &LocalPlaces) -> Vec<PathBuf> {
    let programs = places.local_app_data.iter().map(|dir| dir.join("Programs"));
    let bases: Vec<PathBuf> = programs.chain(places.program_files.clone()).collect();
    if editor.family == Family::Jetbrains {
        return bases
            .iter()
            .flat_map(|base| [base.join("JetBrains"), base.clone()])
            .flat_map(|dir| folders_in(&dir))
            .map(|folder| folder.join("bin").join(editor.windows))
            .collect();
    }
    let relative = Path::new(editor.windows);
    let name: Vec<String> = relative
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .into_iter()
        .collect();
    // An editor in another place: its folder `bin` is on `PATH`, and the program next to it.
    let elsewhere = editor.commands.iter().flat_map(|command| {
        places
            .path
            .iter()
            .filter(move |dir| dir.join(format!("{command}.cmd")).is_file())
            .filter_map(|bin| Some(bin.parent()?.join(relative.file_name()?)))
    });
    bases
        .iter()
        .map(|base| base.join(relative))
        .chain(elsewhere)
        .chain(programs_in(&places.path, &name))
        .collect()
}

/// The newest version first, because JetBrains writes it at the end of the name.
fn folders_in(dir: &Path) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .collect();
    folders.sort_by(|a, b| b.cmp(a));
    folders
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::agent_env::find::tests::Computer;

    fn found(computer: &Computer) -> Vec<(String, String)> {
        let base = computer.dir.path().to_string_lossy().into_owned();
        find_all(&computer.places)
            .into_iter()
            .map(|editor| (editor.id, editor.path.replace(&format!("{base}/"), "")))
            .collect()
    }

    fn pairs(expected: &[(&str, &str)]) -> Vec<(String, String)> {
        expected
            .iter()
            .map(|(id, path)| ((*id).to_owned(), (*path).to_owned()))
            .collect()
    }

    #[test]
    fn finds_nothing_on_an_empty_computer() {
        for os in [TargetOs::Linux, TargetOs::MacOs, TargetOs::Windows] {
            assert_eq!(find_all(&Computer::new(os).places), vec![]);
        }
    }

    #[test]
    fn finds_editors_on_linux_without_starting_them() {
        let computer = Computer::new(TargetOs::Linux);
        for name in [
            "bin/code",
            "bin/subl",
            // The event daemon of ZFS.
            "bin/zed",
            "home/.local/share/JetBrains/Toolbox/scripts/rustrover",
        ] {
            computer.program(name, "");
        }
        computer.file("bin/cursor", "not a program");
        let editors = [
            ("vscode", "bin/code"),
            ("sublime", "bin/subl"),
            (
                "rustrover",
                "home/.local/share/JetBrains/Toolbox/scripts/rustrover",
            ),
        ];
        assert_eq!(found(&computer), pairs(&editors));
        assert_eq!(computer.calls(), "");

        computer.program("home/.local/bin/zed", "");
        assert!(found(&computer).contains(&("zed".into(), "home/.local/bin/zed".into())));
    }

    #[test]
    fn finds_the_command_inside_an_app_on_a_mac() {
        let computer = Computer::new(TargetOs::MacOs);
        let zed = "root/Applications/Zed.app/Contents/MacOS/cli";
        let code = "home/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code";
        computer.program(zed, "");
        computer.program(code, "");
        assert_eq!(found(&computer), pairs(&[("vscode", code), ("zed", zed)]));
    }

    #[test]
    fn takes_programs_and_no_batch_files_on_windows() {
        let mut computer = Computer::new(TargetOs::Windows);
        let bin = computer.dir.path().join("tools/VSCodium/bin");
        computer.places.path.push(bin);
        computer.program("bin/cursor.cmd", "");
        computer.program("tools/VSCodium/bin/codium.cmd", "");
        for path in [
            "local-app-data/Programs/Microsoft VS Code/Code.exe",
            "tools/VSCodium/VSCodium.exe",
            "program-files/JetBrains/RustRover 2026.1/bin/rustrover64.exe",
            "program-files/JetBrains/RustRover 2026.2/bin/rustrover64.exe",
        ] {
            computer.program(path, "");
        }
        let editors = [
            (
                "vscode",
                "local-app-data/Programs/Microsoft VS Code/Code.exe",
            ),
            ("vscodium", "tools/VSCodium/VSCodium.exe"),
            (
                "rustrover",
                "program-files/JetBrains/RustRover 2026.2/bin/rustrover64.exe",
            ),
        ];
        assert_eq!(found(&computer), pairs(&editors));
    }

    #[test]
    fn every_editor_has_its_own_id() {
        let mut ids: Vec<_> = EDITORS.iter().map(|editor| editor.id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), EDITORS.len());
    }
}
