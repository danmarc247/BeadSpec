//! Follow mode: a program of the same user asks the running window to show something.
//!
//! The channel is a Unix socket or a Windows named pipe that only this user can open. Nothing
//! listens on a network port, so neither other users nor web pages can reach it. It exists
//! only while "Follow MCP context" is on, and it can do nothing except choose what is shown.
#[cfg(unix)]
#[path = "unix.rs"]
mod channel;
#[cfg(windows)]
#[path = "windows.rs"]
mod channel;
pub mod window;

use serde::{Deserialize, Serialize};
use std::future::Future;
use std::io;
use std::path::Path;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};

/// Longest message in bytes. A project path and a name fit easily.
const LONGEST: u64 = 16 * 1024;
/// For the other side to send its message, or to take the answer.
const PATIENCE: Duration = Duration::from_secs(3);
/// For the app to decide. Looking for a project can take a while with WSL.
const THINKING: Duration = Duration::from_secs(12);

/// Views a client can name. The window maps them to its own.
#[derive(
    Debug,
    Clone,
    Copy,
    PartialEq,
    Eq,
    Serialize,
    Deserialize,
    specta::Type,
    rmcp::schemars::JsonSchema,
)]
#[serde(rename_all = "snake_case")]
#[schemars(crate = "rmcp::schemars")]
pub enum FocusView {
    /// All issues.
    Issues,
    /// Issues assigned to the person.
    Focus,
    /// Issues that can be started.
    Ready,
    /// How far changes and issues are.
    Progress,
    Openspec,
    GasCity,
    /// What GitNexus knows about the code.
    CodeFlows,
    Activity,
    Health,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum FocusTarget {
    Issue { id: String },
    Change { name: String },
    View { view: FocusView },
}

/// What the window should show. Also the payload of [`FOCUS_EVENT`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct FocusRequest {
    pub project_path: String,
    pub target: FocusTarget,
}

/// Tells the main window what to show.
pub const FOCUS_EVENT: &str = "mcp_focus";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// The window got the request. The person can still decide to stay where they are.
    Sent,
    /// The switch was turned off a moment ago.
    Off,
    UnknownProject,
    NoWindow,
}

/// The app's end of the channel. Dropping it closes the channel.
pub struct Listener {
    task: tokio::task::JoinHandle<()>,
    _place: channel::Place,
}

impl Listener {
    /// Fails if another BeadSpec+ of this user already listens.
    pub async fn start<F, A>(data_dir: &Path, answer: F) -> io::Result<Self>
    where
        F: Fn(FocusRequest) -> A + Send + Sync + 'static,
        A: Future<Output = Outcome> + Send,
    {
        let (mut server, place) = channel::Server::bind(data_dir).await?;
        let task = tokio::spawn(async move {
            loop {
                match server.accept().await {
                    // One at a time: a request takes a moment, and their order matters.
                    Ok(stream) => {
                        serve(stream, &answer).await.ok();
                    }
                    Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
                }
            }
        });
        Ok(Self {
            task,
            _place: place,
        })
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.task.abort();
    }
}

async fn serve<S, F, A>(stream: S, answer: &F) -> io::Result<()>
where
    S: AsyncRead + AsyncWrite + Unpin,
    F: Fn(FocusRequest) -> A,
    A: Future<Output = Outcome>,
{
    let mut stream = BufReader::new(stream);
    let request: FocusRequest = within(PATIENCE, read_message(&mut stream)).await?;
    let outcome = within(THINKING, async { Ok(answer(request).await) }).await?;
    within(PATIENCE, write_message(stream.get_mut(), &outcome)).await
}

async fn within<T>(limit: Duration, work: impl Future<Output = io::Result<T>>) -> io::Result<T> {
    tokio::time::timeout(limit, work)
        .await
        .map_err(|_| io::Error::from(io::ErrorKind::TimedOut))?
}

async fn read_message<T: serde::de::DeserializeOwned>(
    stream: &mut (impl AsyncBufReadExt + Unpin),
) -> io::Result<T> {
    let mut line = String::new();
    stream.take(LONGEST).read_line(&mut line).await?;
    Ok(serde_json::from_str(&line)?)
}

async fn write_message(
    stream: &mut (impl AsyncWrite + Unpin),
    message: &impl Serialize,
) -> io::Result<()> {
    let mut line = serde_json::to_vec(message)?;
    line.push(b'\n');
    stream.write_all(&line).await?;
    stream.flush().await
}

/// Ask the running app. `Ok(None)` means that no app is listening.
pub async fn send(data_dir: &Path, request: &FocusRequest) -> io::Result<Option<Outcome>> {
    let exchange = async {
        let Some(stream) = channel::connect(data_dir).await? else {
            return Ok(None);
        };
        let mut stream = BufReader::new(stream);
        write_message(stream.get_mut(), request).await?;
        read_message(&mut stream).await.map(Some)
    };
    within(THINKING + PATIENCE, exchange).await
}
