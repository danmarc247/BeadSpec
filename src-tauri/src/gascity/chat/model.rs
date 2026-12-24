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
    pub discord: DiscordChat,
}

/// Why the services of the Discord pack do not find Gas City, so that no message arrives.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DiscordAddress {
    /// Slack is set up on this computer. Both packs read GC_API_BASE_URL, each in its own way.
    Slack,
    /// Gas City has another address than the usual one, and the services do not get it.
    Moved,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct DiscordChat {
    pub pack: Option<ChatPack>,
    /// Python 3.11 or newer is there, which the pack needs.
    pub python: bool,
    pub address: Option<DiscordAddress>,
    /// None without the pack, or when it did not answer.
    pub setup: Option<DiscordSetup>,
    /// Rigs with the agent that carries out `/gc fix`.
    pub rigs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiscordSetup {
    pub bots: Vec<DiscordBot>,
    pub rooms: Vec<DiscordRoom>,
    pub fixes: Vec<DiscordFix>,
    /// The public address for slash commands, as Discord needs it.
    pub address: Option<String>,
    pub last_message: Option<DiscordMessage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiscordBot {
    /// Empty for the first bot.
    pub name: String,
    pub application_id: String,
    pub public_key: String,
    pub token: bool,
    /// The allowed servers, channels and roles. An empty list allows all.
    pub servers: Vec<String>,
    pub channels: Vec<String>,
    pub roles: Vec<String>,
    /// The connection, for example `ready` or `reconnecting`.
    pub state: Option<String>,
    pub delivered: u32,
    pub failed: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DiscordRoomKind {
    Room,
    Direct,
    /// A message starts an agent, which answers in a thread.
    Launch,
}

/// The messages that agents get from a channel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum DiscordReads {
    /// Those that mention the bot.
    Mentions,
    /// Those that name an agent.
    Named,
    Everything,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiscordRoom {
    pub id: String,
    pub kind: DiscordRoomKind,
    pub bot: String,
    pub server: String,
    pub channel: String,
    /// Names of sessions, such as `harbor--lead`.
    pub agents: Vec<String>,
    /// Starts for messages that name no agent.
    pub default_agent: Option<String>,
    pub reads: DiscordReads,
    pub between_agents: bool,
}

/// Where `/gc fix` starts work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiscordFix {
    pub id: String,
    pub server: String,
    /// None when the command names the rig.
    pub channel: Option<String>,
    pub rig: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct DiscordMessage {
    /// RFC 3339
    pub time: Option<String>,
    pub channel: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DiscordChange {
    Install,
    /// Adds a bot or changes it. The token is no part of this.
    SaveBot {
        name: String,
        application_id: String,
        public_key: String,
        servers: Vec<String>,
        channels: Vec<String>,
        roles: Vec<String>,
        with_token: bool,
    },
    ForgetBot {
        name: String,
    },
    Connect {
        bot: String,
        server: String,
        channel: String,
        agents: Vec<String>,
        reads: DiscordReads,
        between_agents: bool,
    },
    ConnectDirect {
        bot: String,
        channel: String,
        agent: String,
    },
    Launch {
        server: String,
        channel: String,
    },
    Disconnect {
        id: String,
    },
    Test {
        id: String,
    },
    Fix {
        server: String,
        channel: Option<String>,
        rig: String,
    },
    ForgetFix {
        id: String,
    },
    /// Shows `/gc` on a server.
    OfferCommand {
        server: String,
    },
    Restart,
    Remove,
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
    Discord {
        change: DiscordChange,
    },
    Github {
        change: GitHubChange,
    },
}

/// A service of the GitHub pack.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct GitHubService {
    pub name: String,
    pub ready: bool,
    pub reason: Option<String>,
    /// The public address.
    pub address: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct GitHubAddress {
    /// Such as `@mayor`.
    pub address: String,
    pub agent: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
pub struct GitHubRepository {
    /// `owner/name`
    pub name: String,
    pub rig: String,
    /// The people who may write to its agents.
    pub users: Vec<String>,
    pub installation: String,
    pub agents: Vec<GitHubAddress>,
}

/// What the GitHub pack of a city can do at the moment.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Type)]
pub struct GitHubSetup {
    pub running: bool,
    pub webhook: Option<GitHubService>,
    pub admin: Option<GitHubService>,
    /// The page of the pack that creates the GitHub App, on the computer of the city.
    pub page: Option<String>,
    /// Programs that the pack needs: `python3`, `openssl`.
    pub missing: Vec<String>,
    /// Agents of rigs, as `rig/agent`.
    pub agents: Vec<String>,
    pub repositories: Vec<GitHubRepository>,
    /// Why the rules could not be read.
    pub problem: Option<String>,
    /// What `gc github status` says.
    pub status: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GitHubChange {
    /// Sends comments with an address such as `@mayor` in a repository to an agent.
    Save {
        repository: String,
        users: Vec<String>,
        installation: String,
        address: String,
        agent: String,
    },
    Forget {
        repository: String,
    },
    Restart,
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
