//! Keep long issue text out of the argument list. Only the CLI has this limit.
use super::WorkspaceTarget;

/// Even after quoting an SSH command on Windows, leave room for the rest of the arguments.
const PIPE_AT: usize = 4096;

/// Prepare the arguments only after recording which fields this write changes.
pub(super) fn prepare<'a>(
    target: &WorkspaceTarget,
    actor: &'a str,
    args: &[&'a str],
    mut input: Option<&'a str>,
) -> Result<(Vec<&'a str>, Option<&'a str>), String> {
    let mut command = vec!["--actor", actor];
    match args {
        ["comment", id, "--", text] if text.len() >= PIPE_AT && input.is_none() => {
            command.extend(["comment", id, "--stdin"]);
            input = Some(text);
        }
        ["create" | "update", ..] => {
            for &arg in args {
                let (file, text) = match arg.split_once('=') {
                    Some(("--description", text)) if text.len() >= PIPE_AT => {
                        ("--body-file=-", text)
                    }
                    Some(("--design", text)) if text.len() >= PIPE_AT => ("--design-file=-", text),
                    _ => {
                        command.push(arg);
                        continue;
                    }
                };
                if input.replace(text).is_some() {
                    return Err("Save the description and design separately. bd can read only one long text at a time.".into());
                }
                command.push(file);
            }
        }
        _ => command.extend_from_slice(args),
    }

    if matches!(
        args.first().copied(),
        Some("create" | "update" | "comment" | "human" | "close" | "reopen" | "tag" | "label")
    ) {
        check_length(target, &command)?;
    }
    Ok((command, input))
}

fn check_length(target: &WorkspaceTarget, command: &[&str]) -> Result<(), String> {
    // Linux limits each argument to 128 KiB including its final zero. SSH packs the whole
    // remote command into one argument. Windows limits the entire command line to 32767
    // UTF-16 units. Leave room for the program, project path and SSH options.
    let windows = cfg!(windows) && !target.is_wsl();
    let mut remaining = if windows { 30_000 } else { 128 * 1024 - 2048 };
    for &arg in command {
        let mut size = if windows {
            arg.encode_utf16().count() + arg.matches(['"', '\\']).count()
        } else {
            arg.len()
        };
        if target.is_ssh() {
            size += 3 * arg.matches('\'').count();
        }
        if size + 3 > remaining {
            return Err("This text is too long for the bd command line. Shorten it or move it to the description or design.".into());
        }
        remaining -= size + 3;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use crate::bd::api::{run_bd, SHORT};

    #[test]
    fn short_arguments_stay_intact_and_other_large_fields_fail_before_starting_bd() {
        let local = WorkspaceTarget::Local;
        let args = ["update", "B-1", "--design=--force"];
        let (command, input) = prepare(&local, "me", &args, None).unwrap();
        assert_eq!(&command[2..], args);
        assert!(input.is_none());
        for flag in ["notes", "acceptance", "append-notes"] {
            let text = format!("--{flag}={}", "a".repeat(200_000));
            let message = prepare(&local, "me", &["update", "B-1", &text], None).unwrap_err();
            assert!(message.contains("too long"));
        }
    }

    #[test]
    fn wsl_keeps_long_comments_out_of_the_linux_argument_list() {
        let wsl = WorkspaceTarget::parse("wsl://Ubuntu/home/test").unwrap();
        let text = "🌱ü".repeat(100_000);
        let (command, input) = prepare(&wsl, "me", &["comment", "B-1", "--", &text], None).unwrap();
        assert_eq!(&command[2..], ["comment", "B-1", "--stdin"]);
        assert_eq!(input, Some(text.as_str()));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn local_and_ssh_writes_deliver_long_unicode_without_changing_other_flags() {
        let dir = tempfile::tempdir().unwrap();
        let binary = dir.path().join("bd");
        crate::test_programs::write_program(&binary, "#!/bin/sh\necho \"$*\"\ncat\n");
        let project = dir.path().to_str().unwrap();
        let address = crate::ssh::test_host::address(dir.path(), dir.path());
        let ssh = WorkspaceTarget::parse(&address).unwrap();
        let text = "🌱ü".repeat(100_000);
        let description = format!("--description={text}");
        let design = format!("--design={text}");
        for target in [WorkspaceTarget::Local, ssh] {
            for (args, expected) in [
                (
                    vec!["create", "--title=Test", &description],
                    "create --title=Test --body-file=-",
                ),
                (
                    vec!["update", "B-1", &design, "--if-revision=7"],
                    "update B-1 --design-file=- --if-revision=7",
                ),
                (vec!["comment", "B-1", "--", &text], "comment B-1 --stdin"),
            ] {
                let (command, input) = prepare(&target, "me", &args, None).unwrap();
                let output = run_bd(&target, &binary, project, &command, false, input, SHORT)
                    .await
                    .unwrap();
                assert!(output.ends_with(&format!("--actor me {expected}\n{text}")));
            }
        }
    }
}
