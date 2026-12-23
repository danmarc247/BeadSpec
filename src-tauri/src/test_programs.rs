//! Stand-ins for `bd`, `gc` and other programs. Every test that writes a program and runs it
//! uses this; tests/mcp includes the file as well.
use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

/// Writes an executable script and its folder, or replaces the script.
///
/// Another process writes the file. A program cannot start while it is open for writing
/// ("Text file busy"), and closing it here is not enough: a process that a test on another
/// thread is starting holds a copy of every open file of this one until it runs its program.
pub fn write_program(path: &Path, text: impl AsRef<[u8]>) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut writer = Command::new("/bin/sh")
        .args(["-c", "cat >\"$1\" && chmod 755 \"$1\"", "sh"])
        .arg(path)
        .stdin(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = writer.stdin.take().unwrap();
    input.write_all(text.as_ref()).unwrap();
    drop(input);
    assert!(writer.wait().unwrap().success(), "{}", path.display());
}

/// With `std::fs::write` in place of `write_program`, this fails with "Text file busy".
#[test]
fn a_new_program_runs_while_other_threads_start_programs() {
    let folder = tempfile::tempdir().unwrap();
    std::thread::scope(|scope| {
        for thread in 0..8 {
            let program = folder.path().join(format!("program-{thread}"));
            scope.spawn(move || {
                for round in 0..50 {
                    write_program(&program, format!("#!/bin/sh\necho {round}\n"));
                    let output = Command::new(&program).output().unwrap();
                    assert_eq!(output.stdout, format!("{round}\n").as_bytes());
                }
            });
        }
    });
}
