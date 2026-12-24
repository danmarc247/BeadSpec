//! Starts a program that the user asked for, and leaves it alone once it runs.
use std::ffi::OsString;
use std::io;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::AsyncReadExt;

use crate::process::HideConsole;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Ended {
    Well,
    /// Left alone after `limit`.
    StillRunning,
}

#[derive(Debug)]
pub(crate) enum LaunchError {
    NotStarted(io::Error),
    /// What the program wrote before it ended with an error. Can be empty.
    Failed(String),
}

/// Runs one command and waits for it at most `limit`. No shell is involved.
pub(crate) async fn launch(
    program: &Path,
    args: Vec<OsString>,
    folder: &Path,
    without_env: &[&str],
    limit: Duration,
) -> Result<Ended, LaunchError> {
    let mut command = tokio::process::Command::new(program);
    for name in without_env {
        command.env_remove(name);
    }
    command
        .args(args)
        .current_dir(folder)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .hide_console();
    // Closing BeadSpec+ must not close what the user opened.
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command.spawn().map_err(LaunchError::NotStarted)?;

    // An app that keeps the pipe open may still write to it, so it is read to the end.
    let said = Arc::new(Mutex::new(Vec::new()));
    let reader = child.stderr.take().map(|mut pipe| {
        let said = said.clone();
        tokio::spawn(async move {
            let mut part = [0; 4096];
            while let Ok(count @ 1..) = pipe.read(&mut part).await {
                let mut said = said.lock().unwrap_or_else(|err| err.into_inner());
                if said.len() < 16 * 1024 {
                    said.extend_from_slice(&part[..count]);
                }
            }
        })
    });
    let Ok(ended) = tokio::time::timeout(limit, child.wait()).await else {
        return Ok(Ended::StillRunning);
    };
    if ended.is_ok_and(|status| status.success()) {
        return Ok(Ended::Well);
    }
    if let Some(reader) = reader {
        let _ = tokio::time::timeout(Duration::from_millis(500), reader).await;
    }
    let said = said.lock().unwrap_or_else(|err| err.into_inner());
    Err(LaunchError::Failed(
        String::from_utf8_lossy(&said).trim().to_owned(),
    ))
}
