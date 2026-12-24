//! Opens a file of a project in an editor of the user, only on a click.

pub mod find;
pub mod open;

pub(crate) use catalog::{Editor, Family, EDITORS};

/// The editors that BeadSpec+ looks for, and how each takes a file and a line.
mod catalog {
    /// How an editor is told which file to open. From the documentation of each editor.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub(crate) enum Family {
        /// `--goto file:line`. `wsl` and `ssh`: opens files there with `--remote`.
        Code { wsl: bool, ssh: bool },
        /// `file:line`
        Colon,
        /// `--line line file`
        Jetbrains,
    }

    #[derive(Debug)]
    pub(crate) struct Editor {
        pub id: &'static str,
        pub name: &'static str,
        pub family: Family,
        /// Names of the command on Linux and macOS.
        pub commands: &'static [&'static str],
        /// The command inside the app on macOS, from the folder with the apps.
        pub mac: &'static str,
        /// The program on Windows, from the folder with the programs.
        pub windows: &'static str,
    }

    const fn code(
        id: &'static str,
        name: &'static str,
        (wsl, ssh): (bool, bool),
        commands: &'static [&'static str],
        mac: &'static str,
        windows: &'static str,
    ) -> Editor {
        Editor {
            id,
            name,
            family: Family::Code { wsl, ssh },
            commands,
            mac,
            windows,
        }
    }

    /// JetBrains puts the version into the name of the folder on Windows, so `windows` is the
    /// name of the program alone.
    const fn jetbrains(
        id: &'static str,
        name: &'static str,
        commands: &'static [&'static str],
        mac: &'static str,
        windows: &'static str,
    ) -> Editor {
        Editor {
            id,
            name,
            family: Family::Jetbrains,
            commands,
            mac,
            windows,
        }
    }

    pub(crate) const EDITORS: &[Editor] = &[
        code(
            "vscode",
            "VS Code",
            (true, true),
            &["code"],
            "Visual Studio Code.app/Contents/Resources/app/bin/code",
            "Microsoft VS Code/Code.exe",
        ),
        code(
            "vscode-insiders",
            "VS Code Insiders",
            (true, true),
            &["code-insiders"],
            "Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code",
            "Microsoft VS Code Insiders/Code - Insiders.exe",
        ),
        // Its makers name the form for SSH, but none for WSL.
        code(
            "cursor",
            "Cursor",
            (false, true),
            &["cursor"],
            "Cursor.app/Contents/Resources/app/bin/cursor",
            "cursor/Cursor.exe",
        ),
        code(
            "windsurf",
            "Windsurf",
            (false, false),
            &["windsurf"],
            "Windsurf.app/Contents/Resources/app/bin/windsurf",
            "Windsurf/Windsurf.exe",
        ),
        code(
            "vscodium",
            "VSCodium",
            (false, false),
            &["codium"],
            "VSCodium.app/Contents/Resources/app/bin/codium",
            "VSCodium/VSCodium.exe",
        ),
        Editor {
            id: "zed",
            name: "Zed",
            family: Family::Colon,
            // `zed` is also the event daemon of ZFS, so that name counts only in the folder
            // that Zed's own installer uses; see find.rs.
            commands: &["zeditor", "zedit"],
            mac: "Zed.app/Contents/MacOS/cli",
            windows: "Zed/bin/zed.exe",
        },
        Editor {
            id: "sublime",
            name: "Sublime Text",
            family: Family::Colon,
            commands: &["subl"],
            mac: "Sublime Text.app/Contents/SharedSupport/bin/subl",
            windows: "Sublime Text/subl.exe",
        },
        jetbrains(
            "idea",
            "IntelliJ IDEA",
            &["idea", "idea.sh"],
            "IntelliJ IDEA.app/Contents/MacOS/idea",
            "idea64.exe",
        ),
        jetbrains(
            "webstorm",
            "WebStorm",
            &["webstorm", "webstorm.sh"],
            "WebStorm.app/Contents/MacOS/webstorm",
            "webstorm64.exe",
        ),
        jetbrains(
            "pycharm",
            "PyCharm",
            &["pycharm", "pycharm.sh"],
            "PyCharm.app/Contents/MacOS/pycharm",
            "pycharm64.exe",
        ),
        jetbrains(
            "rustrover",
            "RustRover",
            &["rustrover", "rustrover.sh"],
            "RustRover.app/Contents/MacOS/rustrover",
            "rustrover64.exe",
        ),
        jetbrains(
            "goland",
            "GoLand",
            &["goland", "goland.sh"],
            "GoLand.app/Contents/MacOS/goland",
            "goland64.exe",
        ),
        jetbrains(
            "phpstorm",
            "PhpStorm",
            &["phpstorm", "phpstorm.sh"],
            "PhpStorm.app/Contents/MacOS/phpstorm",
            "phpstorm64.exe",
        ),
        jetbrains(
            "rubymine",
            "RubyMine",
            &["rubymine", "rubymine.sh"],
            "RubyMine.app/Contents/MacOS/rubymine",
            "rubymine64.exe",
        ),
        jetbrains(
            "clion",
            "CLion",
            &["clion", "clion.sh"],
            "CLion.app/Contents/MacOS/clion",
            "clion64.exe",
        ),
        jetbrains(
            "rider",
            "Rider",
            &["rider", "rider.sh"],
            "Rider.app/Contents/MacOS/rider",
            "rider64.exe",
        ),
    ];
}
