//! What the window learns about chat in a city. Tokens are never part of it.
use serde::{Deserialize, Serialize};
use specta::Type;

/// Why chat cannot be set up in this city from here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ChatBlocker {
    /// Gas City runs on Linux, macOS and in WSL.
    Windows,
    NoCity,
    NoGasCity,
    /// The city's configuration could not be read by `gc`.
    BadConfig,
    /// Neither systemd nor launchd runs for this user.
    NoServiceManager,
    /// `gc start` has not created the background service yet.
    NoService,
    /// Messages reach only agents with a named session.
    NoAgents,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ChatState {
    NotSetUp,
    /// Some steps are done.
    Unfinished,
    /// Set up, but the city is not running.
    CityStopped,
    Starting,
    Running,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ChatProblem {
    NoGo,
    OldGo,
    BuildFailed,
    ValuesMissing,
    /// The app-level token field holds another kind of token.
    WrongAppToken,
    /// Slack refused the app-level token.
    AppTokenRefused,
    NoConnection,
    WrongWorkspace,
    CityNotReady,
    DeliveryFailed,
    ServiceStopped,
    /// No agent receives messages from Slack.
    NoRoute,
    /// The pack was added under another name, so the command that agents use to answer is missing.
    WrongName,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum ChatPackKind {
    SlackChannel,
    SlackMini,
    SlackFull,
    Discord,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ChatPack {
    pub kind: ChatPackKind,
    /// The name of the import, which is also the first word of its commands.
    pub name: String,
    pub source: String,
    /// `ready`, `starting`, `degraded` or `stopped`; none when Gas City lists no service.
    pub service_state: Option<String>,
    pub service_reason: Option<String>,
}

/// What is stored for Slack, without the values that are secret.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct SlackValues {
    /// The file on the computer of the city.
    pub file: String,
    pub bot_token: bool,
    pub app_token: bool,
    pub workspace: Option<String>,
    /// The city that uses Slack on this computer, when it is another one. A computer has one file
    /// and one background service, so it can connect one city.
    pub other_city: Option<String>,
    /// The background service of Gas City has the same values.
    pub applied: bool,
    pub private: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ChatMessage {
    /// RFC 3339
    pub time: Option<String>,
    pub channel: String,
    pub agent: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ChatChannel {
    pub id: String,
    pub direct: bool,
    pub agents: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct SlackChat {
    pub state: ChatState,
    pub pack: Option<ChatPack>,
    pub values: SlackValues,
    /// Receives messages from channels that have no agent of their own.
    pub default_agent: Option<String>,
    pub connected: bool,
    pub problem: Option<ChatProblem>,
    /// The part of the log line that names the cause.
    pub detail: Option<String>,
    pub last_message: Option<ChatMessage>,
    pub channels: Vec<ChatChannel>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct CityChat {
    pub city_path: String,
    pub city_name: String,
    pub environment_label: String,
    pub blocker: Option<ChatBlocker>,
    /// Programs that the Slack pack needs and that are missing: `go`, `jq`, `curl`, `git`.
    pub missing_tools: Vec<String>,
    pub city_running: bool,
    /// Agents that can receive messages.
    pub agents: Vec<String>,
    pub slack: SlackChat,
    pub discord: Option<ChatPack>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChatAction {
    /// Adds the pack, the default agent and the stored values, as far as they are missing.
    SetUp {
        agent: String,
    },
    Restart,
    Connect {
        channel: String,
        agent: String,
    },
    Disconnect {
        channel: String,
    },
    SendTest {
        channel: String,
    },
    Remove,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct ChatPlan {
    pub command: String,
    /// What else changes, one sentence each.
    pub changes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct ChatResult {
    pub succeeded: bool,
    pub message: String,
    pub output: String,
    /// The state afterwards, when it could be read.
    pub chat: Option<CityChat>,
}
