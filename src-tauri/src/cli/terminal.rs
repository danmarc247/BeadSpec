//! Opens a command in the user's own terminal, in the folder where it belongs.
use crate::ssh::SshWorkspace;
use crate::tools::plan::TargetOs;
use crate::tools::probe::TargetEnvironment;
use crate::wsl::{quote_posix, wsl_exec_argv};
use base64::Engine;
use std::path::PathBuf;

/// What to start on this computer.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Opening {
    /// A program that opens a window by itself.
    Program { program: String, args: Vec<String> },
    /// Windows gives this console program a window of its own.
    Console { program: String, args: Vec<String> },
    /// macOS runs a script file in Terminal.
    ScriptFile { text: String },
}

/// Terminals on Linux with what comes before the command. The first one is the user's choice.
const LINUX: [(&str, &[&str]); 14] = [
    ("xdg-terminal-exec", &[]),
    ("ghostty", &["-e"]),
    ("kitty", &[]),
    ("wezterm", &["start", "--"]),
    ("alacritty", &["-e"]),
    ("foot", &[]),
    ("ptyxis", &["--"]),
    ("kgx", &["--"]),
    ("gnome-terminal", &["--"]),
    ("konsole", &["-e"]),
    ("xfce4-terminal", &["-x"]),
    ("mate-terminal", &["-x"]),
    ("x-terminal-emulator", &["-e"]),
    ("xterm", &["-e"]),
];

/// Runs the command and keeps the window open, so that the result can be read.
fn posix_script(folder: &str, path: &str, line: &str, program: &str, args: &[String]) -> String {
    let command = std::iter::once(program)
        .chain(args.iter().map(String::as_str))
        .map(quote_posix)
        .collect::<Vec<_>>()
        .join(" ");
    format!(
        "cd {} || exit 1\n{path}printf '%s\\n\\n' {}\n{command}\ncode=$?\n\
         printf '\\nEnded with code %s. Press Enter to close. ' \"$code\"\nread -r _\n",
        quote_posix(folder),
        quote_posix(&format!("$ {line}")),
    )
}

/// For the login shells of other computers, whose `PATH` misses folders of installers.
const MORE_PATH: &str = "PATH=\"$PATH:$HOME/.local/bin:$HOME/go/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.bun/bin\"\nexport PATH\n";

/// PowerShell reads curly quotes as quotes too.
fn quote_powershell(value: &str) -> String {
    let mut quoted = String::from("'");
    for c in value.chars() {
        if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201a}' | '\u{201b}') {
            quoted.push(c);
        }
        quoted.push(c);
    }
    quoted + "'"
}

/// Windows PowerShell puts a value with a space in double quotes, and a backslash before the last
/// one would keep it open.
fn closed(value: &str) -> String {
    let end = value.len() - value.trim_end_matches('\\').len();
    if value.contains(char::is_whitespace) {
        format!("{value}{}", "\\".repeat(end))
    } else {
        value.to_owned()
    }
}

fn powershell(folder: &str, line: &str, program: &str, args: &[String]) -> Result<Opening, String> {
    // Windows PowerShell drops double quotes inside the arguments of a program.
    if args.iter().any(|arg| arg.contains('"')) {
        return Err(
            "A value has a double quote. Copy the command and run it in a terminal.".into(),
        );
    }
    // An npm program is a batch file, and `cmd` reads these again in its arguments.
    let is_batch = [".cmd", ".bat"]
        .iter()
        .any(|end| program.to_ascii_lowercase().ends_with(end));
    let is_special = |c: char| "&|<>^%!".contains(c) || c.is_control();
    if is_batch && args.iter().any(|arg| arg.contains(is_special)) {
        return Err("A value has a character that Windows reads as a command. Copy the command and run it in a terminal.".into());
    }
    let command = std::iter::once(quote_powershell(program))
        .chain(args.iter().map(|arg| quote_powershell(&closed(arg))))
        .collect::<Vec<_>>()
        .join(" ");
    let script = format!(
        "Set-Location -LiteralPath {}\nWrite-Host {}\n& {command}\n",
        quote_powershell(folder),
        quote_powershell(&format!("> {line}")),
    );
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(Opening::Console {
        program: "powershell.exe".into(),
        args: ["-NoLogo", "-NoExit", "-EncodedCommand", &encoded]
            .map(str::to_owned)
            .to_vec(),
    })
}

/// `find` returns the path of a program on this computer.
fn window(
    os: TargetOs,
    program: &str,
    args: Vec<String>,
    find: &dyn Fn(&str) -> Option<PathBuf>,
) -> Result<Opening, String> {
    match os {
        TargetOs::Windows => Ok(Opening::Console {
            program: program.into(),
            args,
        }),
        TargetOs::MacOs => {
            let command = std::iter::once(program)
                .chain(args.iter().map(String::as_str))
                .map(quote_posix)
                .collect::<Vec<_>>()
                .join(" ");
            Ok(Opening::ScriptFile {
                text: format!("#!/bin/sh\nrm -f -- \"$0\"\nexec {command}\n"),
            })
        }
        TargetOs::Linux => {
            let (terminal, before) = LINUX
                .iter()
                .find_map(|(name, before)| Some((find(name)?, *before)))
                .ok_or("BeadSpec+ found no terminal. Copy the command and run it yourself.")?;
            let mut all: Vec<String> = before.iter().map(|arg| (*arg).to_owned()).collect();
            all.push(program.into());
            all.extend(args);
            Ok(Opening::Program {
                program: terminal.to_string_lossy().into_owned(),
                args: all,
            })
        }
    }
}

pub(super) struct Wanted<'a> {
    pub target: &'a TargetEnvironment,
    pub folder: &'a str,
    /// As it is shown to the user.
    pub line: &'a str,
    pub program: &'a str,
    pub args: &'a [String],
}

pub(super) fn opening(
    os: TargetOs,
    wanted: &Wanted<'_>,
    find: &dyn Fn(&str) -> Option<PathBuf>,
) -> Result<Opening, String> {
    let Wanted {
        target,
        folder,
        line,
        program,
        args,
    } = *wanted;
    match target {
        TargetEnvironment::Local if os == TargetOs::Windows => {
            powershell(folder, line, program, args)
        }
        TargetEnvironment::Local => {
            let script = posix_script(folder, "", line, program, args);
            window(os, "/bin/sh", vec!["-c".into(), script], find)
        }
        TargetEnvironment::Ssh(ssh) => {
            let script = posix_script(folder, MORE_PATH, line, program, args);
            window(os, "ssh", ssh_args(ssh, &script)?, find)
        }
        TargetEnvironment::Wsl(wsl) => {
            let script = posix_script(folder, MORE_PATH, line, program, args);
            // The text has quotes and line breaks, which not every Windows program passes on.
            let encoded = base64::engine::general_purpose::STANDARD.encode(script);
            let run = format!("eval \"$(printf %s {encoded} | base64 -d)\"");
            let args = wsl_exec_argv(&wsl.distro, "/bin/sh", &["-c", &run])?;
            window(os, "wsl.exe", args, find)
        }
    }
}

fn ssh_args(ssh: &SshWorkspace, script: &str) -> Result<Vec<String>, String> {
    ssh.with_path("/")?.terminal_args(script)
}

pub(super) async fn open(opening: Opening, folder: &std::path::Path) -> Result<(), String> {
    use crate::launch::{launch, LaunchError};
    let start = |program: PathBuf, args: Vec<String>| async move {
        let args = args.into_iter().map(Into::into).collect();
        let limit = std::time::Duration::from_secs(3);
        match launch(&program, args, folder, &[], limit).await {
            Ok(_) => Ok(()),
            Err(LaunchError::NotStarted(error)) => {
                Err(format!("The terminal could not start: {error}"))
            }
            Err(LaunchError::Failed(said)) => Err(format!("The terminal did not open. {said}")),
        }
    };
    match opening {
        Opening::Program { program, args } => start(program.into(), args).await,
        Opening::ScriptFile { text } => {
            let file = tempfile::Builder::new()
                .prefix("beadspec-")
                .suffix(".command")
                .tempfile()
                .map_err(|error| error.to_string())?;
            std::fs::write(file.path(), text).map_err(|error| error.to_string())?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let only_owner = std::fs::Permissions::from_mode(0o700);
                std::fs::set_permissions(file.path(), only_owner)
                    .map_err(|error| error.to_string())?;
            }
            // The script removes itself when it starts.
            let path = file.into_temp_path().keep().map_err(|e| e.to_string())?;
            let args = [
                "-a".into(),
                "Terminal".into(),
                path.to_string_lossy().into_owned(),
            ];
            start("/usr/bin/open".into(), args.to_vec()).await
        }
        Opening::Console { program, args } => {
            let mut command = std::process::Command::new(&program);
            command.args(args).current_dir(folder);
            #[cfg(windows)]
            {
                /// `CREATE_NEW_CONSOLE`
                const NEW_CONSOLE: u32 = 0x0000_0010;
                std::os::windows::process::CommandExt::creation_flags(&mut command, NEW_CONSOLE);
            }
            command
                .spawn()
                .map(drop)
                .map_err(|error| format!("The terminal could not start: {error}"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NASTY: &str = "it's $(id) `id` “a” ; &\n%PATH%";

    fn wanted<'a>(target: &'a TargetEnvironment, args: &'a [String]) -> Wanted<'a> {
        Wanted {
            target,
            folder: "/a 'city'",
            line: "gc login",
            program: "gc",
            args,
        }
    }

    #[test]
    fn linux_uses_the_first_terminal_it_finds() {
        let args = [NASTY.to_owned()];
        let want = wanted(&TargetEnvironment::Local, &args);
        let only = |name: &'static str| {
            move |asked: &str| (asked == name).then(|| PathBuf::from("/usr/bin").join(name))
        };
        let Opening::Program { program, args } =
            opening(TargetOs::Linux, &want, &only("konsole")).unwrap()
        else {
            panic!()
        };
        assert_eq!(
            PathBuf::from(program),
            PathBuf::from("/usr/bin").join("konsole")
        );
        assert_eq!(args[..3], ["-e", "/bin/sh", "-c"]);
        assert!(opening(TargetOs::Linux, &want, &|_| None)
            .unwrap_err()
            .contains("no terminal"));
    }

    #[cfg(unix)]
    #[test]
    fn a_strange_value_reaches_the_program_unchanged() {
        let folder = tempfile::tempdir().unwrap();
        let place = folder.path().join("it's a city");
        std::fs::create_dir(&place).unwrap();
        let args = ["%s|".to_owned(), NASTY.into()];
        let script = posix_script(&place.to_string_lossy(), MORE_PATH, "x", "printf", &args);
        let said = std::process::Command::new("sh")
            .args(["-c", &script])
            .output()
            .unwrap();
        let said = String::from_utf8(said.stdout).unwrap();
        assert!(said.contains(&format!("{NASTY}|")), "{said}");
        assert!(said.contains("Ended with code 0"));
    }

    #[test]
    fn mac_runs_a_file_that_removes_itself() {
        let want = wanted(&TargetEnvironment::Local, &[]);
        let Opening::ScriptFile { text } = opening(TargetOs::MacOs, &want, &|_| None).unwrap()
        else {
            panic!()
        };
        assert!(text.starts_with("#!/bin/sh\nrm -f -- \"$0\"\nexec '/bin/sh' '-c' "));
    }

    #[test]
    fn windows_gets_an_encoded_script() {
        let args = [NASTY.to_owned()];
        let want = wanted(&TargetEnvironment::Local, &args);
        let Opening::Console { program, args } =
            opening(TargetOs::Windows, &want, &|_| None).unwrap()
        else {
            panic!()
        };
        assert_eq!(program, "powershell.exe");
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&args[3])
            .unwrap();
        let units: Vec<u16> = bytes
            .chunks(2)
            .map(|b| u16::from_le_bytes([b[0], b[1]]))
            .collect();
        let script = String::from_utf16(&units).unwrap();
        assert!(script.contains("Set-Location -LiteralPath '/a ''city'''"));
        assert!(
            script.contains("& 'gc' 'it''s $(id) `id` “a” ; &\n%PATH%'"),
            "{script}"
        );
        assert_eq!(quote_powershell("a’b"), "'a’’b'");
        let quote = ["say \"x\"".to_owned()];
        assert!(opening(
            TargetOs::Windows,
            &wanted(&TargetEnvironment::Local, &quote),
            &|_| None
        )
        .is_err());
    }

    #[test]
    fn windows_values_stay_one_value() {
        assert_eq!(closed(r"C:\my city\"), r"C:\my city\\");
        assert_eq!(closed(r"C:\city\"), r"C:\city\");
        assert_eq!(closed(r"C:\my city"), r"C:\my city");
        for (program, value, works) in [
            (r"C:\npm\openspec.CMD", "a&calc", false),
            (r"C:\npm\openspec.cmd", "%PATH%", false),
            (r"C:\npm\openspec.cmd", "add login", true),
            (r"C:\gc.exe", "a&b", true),
        ] {
            let opened = powershell(r"C:\", "x", program, &[value.to_owned()]);
            assert_eq!(opened.is_ok(), works, "{program} {value}");
        }
    }

    #[test]
    fn other_computers_get_a_terminal_and_the_script() {
        let ssh = TargetEnvironment::resolve(Some("ssh://dev@box:2222/srv/app")).unwrap();
        let Opening::Console { program, args } =
            opening(TargetOs::Windows, &wanted(&ssh, &[]), &|_| None).unwrap()
        else {
            panic!()
        };
        assert_eq!((program.as_str(), args[0].as_str()), ("ssh", "-t"));
        assert!(args.windows(2).any(|pair| pair == ["-p", "2222"]));
        assert!(!args.iter().any(|arg| arg.contains("BatchMode")));
        let wsl = TargetEnvironment::resolve(Some(r"\\wsl.localhost\Ubuntu\srv\app")).unwrap();
        let Opening::Console { program, args } =
            opening(TargetOs::Windows, &wanted(&wsl, &[]), &|_| None).unwrap()
        else {
            panic!()
        };
        assert_eq!(program, "wsl.exe");
        assert_eq!(args[..4], ["-d", "Ubuntu", "--exec", "/usr/bin/env"]);
        assert_eq!(&args[args.len() - 3..args.len() - 1], ["/bin/sh", "-c"]);
    }
}
